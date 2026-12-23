import { createHash } from 'node:crypto';
import { q } from './db';
import { graph, metaConfigurado } from './meta';

// Conversiones de Meta (CAPI para mensajeria) por etapa del lead, directo a la Graph API.
//
// Calificado (lo marque el agente o una persona) -> QualifiedLead; Visita o reunion ->
// Schedule; Ganado -> Purchase con el monto del lead (si se cargo). Asi cada campaña aprende
// que contactos terminan en visita y en obra.
//
// - Un trigger en hestia.leads anota el evento en hestia.lead_capi (la cola) en la misma
//   transaccion del cambio de etapa. El event_id es <conversacion>-<evento>: cada evento sale
//   una sola vez aunque el lead vaya y vuelva de etapa.
// - enviarPendientes() corre cada minuto y lo manda a POST /{dataset}/events con
//   action_source business_messaging. El dataset sale de hestia.cuentas (uno por WABA en
//   WhatsApp, uno por cuenta en Instagram).
// - WhatsApp: user_data = waba_id + ctwa_clid (del anuncio). Sin ctwa_clid va con page_id y
//   el telefono hasheado; Meta intenta unirlo (7 dias, no en todos los paises).
// - Instagram: user_data = id de la cuenta de IG + IGSID (el id de la conversacion).
//
// Variables (opcionales):
//   CAPI_VENTAS=off         apaga el envio (la cola se sigue llenando).
//   CAPI_VENTAS_TEST_CODE   manda todo a "Eventos de prueba" del dataset.

const MAX_INTENTOS = 6;
const POR_VUELTA = 20;

export const EVENTO_LABEL = { QualifiedLead: 'Calificado', Schedule: 'Visita o reunión', Purchase: 'Ganado' };

export const capiVentasActivo = () =>
  metaConfigurado() && String(process.env.CAPI_VENTAS || '').toLowerCase() !== 'off';

export async function migrarCapiVentas(qq = q) {
  await qq(`CREATE TABLE IF NOT EXISTS hestia.lead_capi (
    id serial PRIMARY KEY,
    lead_id integer NOT NULL REFERENCES hestia.leads(id) ON DELETE CASCADE,
    evento text NOT NULL,
    event_id text NOT NULL UNIQUE,
    estado text NOT NULL DEFAULT 'pendiente'
      CHECK (estado IN ('pendiente', 'enviado', 'error', 'previo', 'omitido')),
    intentos smallint NOT NULL DEFAULT 0,
    proximo_en timestamptz NOT NULL DEFAULT now(),
    error text,
    trace_id text,
    creado_en timestamptz NOT NULL DEFAULT now(),
    enviado_en timestamptz
  )`);
  await qq(`CREATE INDEX IF NOT EXISTS lead_capi_pend_idx ON hestia.lead_capi (proximo_en) WHERE estado = 'pendiente'`);
  await qq('CREATE INDEX IF NOT EXISTS lead_capi_lead_idx ON hestia.lead_capi (lead_id)');

  // Calificado o cualquier etapa posterior implica QualifiedLead (si alguien lo pasa directo
  // de Nuevo a Ganado, Meta igual se entera de que calificó). Visita o posterior suma
  // Schedule; Ganado suma Purchase. Los leads cargados a mano no tienen charla: no van a Meta.
  await qq(`CREATE OR REPLACE FUNCTION hestia.leads_capi_cola() RETURNS trigger
    LANGUAGE plpgsql AS $fn$
    DECLARE
      -- La segunda oportunidad de una misma charla es otra conversion: lleva su propio id.
      v_ref text := NEW.conversation_id || CASE WHEN EXISTS (
        SELECT 1 FROM hestia.leads o WHERE o.account_id = NEW.account_id AND o.conversation_id = NEW.conversation_id
                                       AND o.id < NEW.id) THEN '-' || NEW.id ELSE '' END;
    BEGIN
      IF NEW.origen = 'manual' THEN
        RETURN NEW;
      END IF;
      IF TG_OP = 'UPDATE' AND NEW.etapa IS NOT DISTINCT FROM OLD.etapa THEN
        RETURN NEW;
      END IF;
      IF NEW.etapa IN ('calificado', 'visita', 'presupuesto', 'ganado') THEN
        INSERT INTO hestia.lead_capi (lead_id, evento, event_id)
        VALUES (NEW.id, 'QualifiedLead', v_ref || '-QualifiedLead')
        ON CONFLICT (event_id) DO NOTHING;
      END IF;
      IF NEW.etapa IN ('visita', 'presupuesto', 'ganado') THEN
        INSERT INTO hestia.lead_capi (lead_id, evento, event_id)
        VALUES (NEW.id, 'Schedule', v_ref || '-Schedule')
        ON CONFLICT (event_id) DO NOTHING;
      END IF;
      IF NEW.etapa = 'ganado' THEN
        INSERT INTO hestia.lead_capi (lead_id, evento, event_id)
        VALUES (NEW.id, 'Purchase', v_ref || '-Purchase')
        ON CONFLICT (event_id) DO NOTHING;
      END IF;
      RETURN NEW;
    END
    $fn$`);
  await qq('DROP TRIGGER IF EXISTS leads_capi_cola ON hestia.leads');
  await qq(`CREATE TRIGGER leads_capi_cola AFTER INSERT OR UPDATE OF etapa ON hestia.leads
            FOR EACH ROW EXECUTE FUNCTION hestia.leads_capi_cola()`);
}

const sha = (v) => createHash('sha256').update(v).digest('hex');

// Arma el evento segun el canal de la cuenta. Devuelve { dataset, evento } o { omitir: motivo }.
function armar(fila) {
  if (!fila.capi_dataset_id) return { omitir: 'La cuenta no tiene dataset de Meta configurado' };
  const ev = {
    event_name: fila.evento,
    event_time: Math.floor(Date.now() / 1000),
    event_id: fila.event_id,
    action_source: 'business_messaging',
    messaging_channel: fila.canal,
  };
  if (fila.canal === 'whatsapp') {
    if (fila.ctwa_clid) {
      ev.user_data = { whatsapp_business_account_id: fila.waba_id, ctwa_clid: fila.ctwa_clid };
    } else {
      const tel = String(fila.telefono || fila.conversation_id || '').replace(/\D/g, '');
      if (!fila.page_id || !tel) return { omitir: 'Sin ctwa_clid ni página para unir por teléfono' };
      ev.user_data = { whatsapp_business_account_id: fila.waba_id, page_id: fila.page_id, ph: [sha(tel)] };
    }
  } else {
    ev.user_data = { instagram_business_account_id: fila.account_id, ig_sid: fila.conversation_id };
  }
  if (fila.evento === 'Purchase') {
    ev.custom_data = { currency: 'ARS', value: fila.monto_confirmado ? Number(fila.monto) || 0 : 0 };
  }
  return { dataset: fila.capi_dataset_id, evento: ev };
}

async function mandar(fila) {
  const a = armar(fila);
  if (a.omitir) return { ok: false, omitir: true, msg: a.omitir };
  const body = { data: [a.evento], partner_agent: 'canvas-ingeref' };
  if (process.env.CAPI_VENTAS_TEST_CODE) body.test_event_code = process.env.CAPI_VENTAS_TEST_CODE;
  try {
    const { res, json, error } = await graph(`/${encodeURIComponent(a.dataset)}/events`, { method: 'POST', body });
    if (res.ok && !error) return { ok: true, trace: json.fbtrace_id || null };
    const msg = `Meta ${res.status}: ${String(error?.message || JSON.stringify(json)).slice(0, 250)}`;
    // 4xx (dato malo, sin permiso, dataset inexistente) no se arregla reintentando.
    return { ok: false, reintentar: res.status >= 500 || res.status === 429, msg };
  } catch (err) {
    return { ok: false, reintentar: true, msg: `Sin respuesta de Meta: ${err.message}`.slice(0, 250) };
  }
}

// Manda lo que este en la cola. Devuelve { enviados, errores }.
export async function enviarPendientes() {
  if (!capiVentasActivo()) return { enviados: 0, errores: 0 };
  const filas = await q(
    `UPDATE hestia.lead_capi c SET proximo_en = now() + interval '5 minutes'
      WHERE c.id IN (SELECT id FROM hestia.lead_capi
                      WHERE estado = 'pendiente' AND proximo_en <= now()
                      ORDER BY proximo_en LIMIT ${POR_VUELTA} FOR UPDATE SKIP LOCKED)
      RETURNING c.id`
  );
  let enviados = 0, errores = 0;
  for (const { id } of filas) {
    const [fila] = await q(
      `SELECT c.*, l.account_id, l.conversation_id, l.telefono, l.monto,
              -- Un monto que solo leyo la IA es una estimacion: no se informa como venta.
              coalesce(l.fuentes->'monto'->>'por', '') = 'equipo' AS monto_confirmado,
              cu.canal, cu.waba_id, cu.page_id, cu.capi_dataset_id, co.ctwa_clid
         FROM hestia.lead_capi c
         JOIN hestia.leads l ON l.id = c.lead_id
         LEFT JOIN hestia.cuentas cu ON cu.account_id = l.account_id
         LEFT JOIN hestia.conversacion_origen co
                ON co.account_id = l.account_id AND co.conversation_id = l.conversation_id
        WHERE c.id = $1 AND c.estado = 'pendiente'`,
      [id]
    );
    if (!fila) continue;
    const r = await mandar(fila);
    if (r.omitir) {
      await q(`UPDATE hestia.lead_capi SET estado = 'omitido', error = $2 WHERE id = $1`, [id, r.msg]);
      continue;
    }
    if (r.ok) {
      enviados++;
      await q(
        `UPDATE hestia.lead_capi SET estado = 'enviado', enviado_en = now(), intentos = intentos + 1,
                error = NULL, trace_id = $2 WHERE id = $1`,
        [id, r.trace]
      );
      await q(
        `INSERT INTO hestia.lead_eventos (lead_id, tipo, detalle, autor) VALUES ($1, 'capi', $2, 'sistema')`,
        [fila.lead_id, `Meta: ${EVENTO_LABEL[fila.evento] || fila.evento} enviado`]
      );
    } else {
      errores++;
      const intentos = fila.intentos + 1;
      const final = !r.reintentar || intentos >= MAX_INTENTOS;
      await q(
        `UPDATE hestia.lead_capi
            SET intentos = $2, error = $3,
                estado = CASE WHEN $4 THEN 'error' ELSE 'pendiente' END,
                proximo_en = now() + make_interval(mins => $5)
          WHERE id = $1`,
        [id, intentos, r.msg, final, Math.min(5 * 2 ** intentos, 360)]
      );
      if (final) {
        await q(
          `INSERT INTO hestia.lead_eventos (lead_id, tipo, detalle, autor) VALUES ($1, 'capi', $2, 'sistema')`,
          [fila.lead_id, `Meta: ${EVENTO_LABEL[fila.evento] || fila.evento} no se pudo enviar (${r.msg.slice(0, 120)})`]
        );
      }
    }
  }
  return { enviados, errores };
}

// Eventos de un lead para la ficha, y si su charla trae el click id del anuncio.
export async function capiDe(lead) {
  const [eventos, clid] = await Promise.all([
    q(
      `SELECT evento, estado, error, intentos, creado_en, enviado_en FROM hestia.lead_capi
        WHERE lead_id = $1 ORDER BY creado_en, id`,
      [lead.id]
    ),
    q(
      `SELECT ctwa_clid IS NOT NULL AND ctwa_clid <> '' AS tiene FROM hestia.conversacion_origen
        WHERE account_id = $1 AND conversation_id = $2`,
      [lead.account_id, lead.conversation_id]
    ),
  ]);
  return { eventos, conClid: Boolean(clid[0]?.tiene) };
}
