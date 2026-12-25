// Alertas por mail al equipo de Ingeref y medicion del tiempo de respuesta.
//
// - Aviso cuando un lead CALIFICA (uno por lead), con un link /r/<token> que lleva al
//   WhatsApp del cliente. Tocar "Abrir WhatsApp" en esa pagina registra el primer contacto.
// - Destinatarios por linea: cada usuario activo marca en Usuarios de que lineas recibe
//   avisos. Un lead sin linea todavia va a todos los que reciben de alguna. Si nadie tiene
//   lineas marcadas, va a VENTAS_ALERTAS_MAIL.
// - Recordatorio "sin respuesta" si pasan 15 min de horario laboral y nadie contesto desde el
//   panel ni abrio el link. Tambien cuando el agente esta pausado y el cliente vuelve a escribir.
// - Resumen diario a las 19:00.
// Solo se avisa en horario laboral (lunes a viernes, 9:30 a 19:00, Argentina); lo que pasa
// fuera de horario se avisa a las 9:30 del dia habil siguiente.
//
// Variables: VENTAS_ALERTAS_MAIL (respaldo si nadie tiene lineas marcadas), APP_URL.

import { randomBytes } from 'node:crypto';
import { q } from './db';
import { alcanceDe, sqlUsuarioVe, sqlVe } from './acceso';
import { enviarMail } from './mail';
import { semaforo, dur } from './semaforo';
export { dur };

export const SIN_RESPUESTA_MIN = 15;
const DIAS_HABILES = [1, 2, 3, 4, 5]; // lunes a viernes
const DESDE_MIN = 9 * 60 + 30;
const HASTA_MIN = 19 * 60;
const AR_MS = -3 * 3600e3; // Argentina, UTC-3 sin horario de verano

const respaldo = () => (process.env.VENTAS_ALERTAS_MAIL || '').trim();
const base = () => (process.env.APP_URL || '').replace(/\/+$/, '');

// Mails a los que va un aviso de esta linea (null = sin definir: a todos los que reciben de
// alguna). Solo a quien puede ver ese embudo. Lista separada por comas.
async function destinosDe(linea) {
  const filas = await q(
    `SELECT DISTINCT email FROM hestia.usuarios
      WHERE activo AND cardinality(avisos_lineas) > 0
        AND ($1::text IS NULL OR $1::text = ANY (avisos_lineas))
        AND ${sqlUsuarioVe(1)}
      ORDER BY email`,
    [linea || null]
  );
  const mails = filas.map((f) => f.email);
  if (mails.length === 0 && respaldo()) mails.push(respaldo());
  return mails.join(', ');
}
const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

// ---- Horario laboral ----
const ar = (d) => new Date(new Date(d).getTime() + AR_MS); // campos UTC = hora argentina
export function enHorario(d = new Date()) {
  const a = ar(d);
  const min = a.getUTCHours() * 60 + a.getUTCMinutes();
  return DIAS_HABILES.includes(a.getUTCDay()) && min >= DESDE_MIN && min < HASTA_MIN;
}
// Primer momento habil desde d (d mismo si ya es habil).
export function inicioHabil(d) {
  if (enHorario(d)) return new Date(d);
  const a = ar(d);
  const min = a.getUTCHours() * 60 + a.getUTCMinutes();
  const dia = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), a.getUTCDate()));
  if (!(DIAS_HABILES.includes(a.getUTCDay()) && min < DESDE_MIN)) dia.setUTCDate(dia.getUTCDate() + 1);
  while (!DIAS_HABILES.includes(dia.getUTCDay())) dia.setUTCDate(dia.getUTCDate() + 1);
  return new Date(dia.getTime() + DESDE_MIN * 60e3 - AR_MS);
}

// ---- Estado de respuesta de cada lead (el semaforo) ----
// desde: desde cuando espera que alguien lo contacte (cuando califico, o cuando volvio a
// escribir con el agente pausado). Contacto: respuesta desde el panel o click en el link.
export async function estadosRespuesta(leadIds = null) {
  const filas = await q(
    `WITH base AS (
       SELECT l.id, l.account_id, l.conversation_id,
              -- Si después volvió a Nuevo o pasó a Perdido, ya no espera contacto por haber calificado.
              (SELECT max(e.ts) FROM hestia.lead_eventos e
                WHERE e.lead_id = l.id AND e.tipo = 'etapa' AND e.a = 'calificado'
                  AND NOT EXISTS (SELECT 1 FROM hestia.lead_eventos e2
                                   WHERE e2.lead_id = l.id AND e2.tipo = 'etapa' AND e2.a IN ('nuevo', 'perdido')
                                     AND e2.ts > e.ts)) AS calif_ts,
              (SELECT max(m.ts) FROM hestia.mensajes m
                WHERE m.account_id = l.account_id AND m.conversation_id = l.conversation_id
                  AND m.direccion = 'saliente' AND m.usuario_id IS NOT NULL) AS humano_ts,
              (SELECT max(e.ts) FROM hestia.lead_eventos e
                WHERE e.lead_id = l.id AND e.tipo = 'contacto_link') AS click_ts,
              EXISTS (SELECT 1 FROM hestia.conversacion_pausa p
                       WHERE p.account_id = l.account_id AND p.conversation_id = l.conversation_id
                         AND p.hasta > now()) AS pausada
         FROM hestia.leads l
        WHERE l.origen <> 'manual' AND l.vigente AND ($1::int[] IS NULL OR l.id = ANY ($1::int[]))
          -- Charlas que el agente corto (insulto / no es cliente): no esperan contacto.
          AND NOT EXISTS (SELECT 1 FROM hestia.conversacion_pausa pc
                           WHERE pc.account_id = l.account_id AND pc.conversation_id = l.conversation_id
                             AND pc.hasta > now() AND pc.motivo LIKE 'corte:%')
     ), con_espera AS (
       SELECT b.*,
              CASE WHEN b.pausada THEN
                (SELECT min(m.ts) FROM hestia.mensajes m
                  WHERE m.account_id = b.account_id AND m.conversation_id = b.conversation_id
                    AND m.direccion = 'entrante'
                    AND m.ts > greatest(coalesce(b.humano_ts, '-infinity'), coalesce(b.click_ts, '-infinity')))
              END AS pend_ts
         FROM base b
     ), con_desde AS (
       SELECT c.*,
              date_trunc('milliseconds', nullif(greatest(coalesce(c.calif_ts, '-infinity'), coalesce(c.pend_ts, '-infinity')), '-infinity')) AS desde
         FROM con_espera c
     )
     SELECT d.id, d.desde,
            (SELECT min(m.ts) FROM hestia.mensajes m
              WHERE m.account_id = d.account_id AND m.conversation_id = d.conversation_id
                AND m.direccion = 'saliente' AND m.usuario_id IS NOT NULL AND m.ts > d.desde) AS resp_panel,
            (SELECT min(e.ts) FROM hestia.lead_eventos e
              WHERE e.lead_id = d.id AND e.tipo = 'contacto_link' AND e.ts > d.desde) AS resp_link,
            (SELECT max(a.enviada_en) FROM hestia.lead_alertas a
              WHERE a.lead_id = d.id AND a.enviada_en IS NOT NULL AND a.desde >= d.desde) AS avisado,
            (SELECT a.enviada_en FROM hestia.lead_alertas a
              WHERE a.lead_id = d.id AND a.tipo = 'calificado' AND a.enviada_en IS NOT NULL
                AND a.desde >= d.desde ORDER BY a.enviada_en LIMIT 1) AS avisado_calif,
            EXISTS (SELECT 1 FROM hestia.lead_alertas a
                     WHERE a.lead_id = d.id AND a.tipo = 'sin_respuesta' AND a.desde = d.desde) AS ya_recordado,
            least(
              (SELECT min(m.ts) FROM hestia.mensajes m
                WHERE m.account_id = d.account_id AND m.conversation_id = d.conversation_id
                  AND m.direccion = 'saliente' AND m.usuario_id IS NOT NULL),
              (SELECT min(e.ts) FROM hestia.lead_eventos e WHERE e.lead_id = d.id AND e.tipo = 'contacto_link')
            ) AS primer_contacto
       FROM con_desde d
      WHERE d.desde IS NOT NULL OR $1::int[] IS NOT NULL`,
    [leadIds && leadIds.length ? leadIds.map(Number) : null]
  );
  const mapa = {};
  for (const f of filas) mapa[f.id] = semaforo(f);
  return mapa;
}

// ---- Revision periodica ----
async function config(clave) {
  const r = await q('SELECT valor FROM hestia.config WHERE clave = $1', [clave]);
  return r[0]?.valor ?? null;
}
async function guardarConfig(clave, valor) {
  await q(
    `INSERT INTO hestia.config (clave, valor, actualizado_por, actualizado_en) VALUES ($1, $2, 'sistema', now())
     ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor, actualizado_por = 'sistema', actualizado_en = now()`,
    [clave, valor]
  );
}

// Arranque: solo se avisa de lo que pasa desde que se activo esto (no de los leads viejos).
async function activoDesde() {
  let v = await config('ventas_alertas_desde');
  if (!v) { v = new Date().toISOString(); await guardarConfig('ventas_alertas_desde', v); }
  return v;
}

async function datosLead(leadId) {
  const [l] = await q(
    `SELECT l.id, l.nombre, l.telefono, l.empresa, l.etapa, l.linea, l.origen, l.account_id, l.conversation_id,
            e.nombre AS linea_nombre
       FROM hestia.leads l LEFT JOIN hestia.embudos e ON e.id = l.linea WHERE l.id = $1`, [leadId]);
  if (!l) return null;
  const msgs = await q(
    `SELECT ts, direccion, texto, usuario_id FROM hestia.mensajes
      WHERE account_id = $1 AND conversation_id = $2 ORDER BY ts DESC, id DESC LIMIT 6`,
    [l.account_id, l.conversation_id]
  );
  return { ...l, mensajes: msgs.reverse() };
}

// Crea la fila (que evita duplicados aunque haya dos procesos) y manda el mail.
async function avisar(leadId, tipo, desde) {
  const token = randomBytes(18).toString('base64url');
  const [l] = await q('SELECT linea FROM hestia.leads WHERE id = $1', [leadId]);
  const para = await destinosDe(l?.linea);
  if (!para) return false;
  const r = await q(
    `INSERT INTO hestia.lead_alertas (lead_id, tipo, desde, token, destino)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (lead_id, tipo, desde) DO NOTHING RETURNING id`,
    [leadId, tipo, desde, token, para]
  );
  if (!r[0]) return false;
  await mandarAlerta(r[0].id);
  return true;
}

async function mandarAlerta(alertaId) {
  const [a] = await q('SELECT * FROM hestia.lead_alertas WHERE id = $1', [alertaId]);
  if (!a || a.enviada_en) return;
  const lead = await datosLead(a.lead_id);
  if (!lead) return;
  try {
    const m = mailAlerta({ lead, alerta: a });
    await enviarMail({ to: a.destino.split(',').map((x) => x.trim()).filter(Boolean), ...m });
    await q('UPDATE hestia.lead_alertas SET enviada_en = now(), intentos = intentos + 1, error = NULL WHERE id = $1', [a.id]);
    await q(
      `INSERT INTO hestia.lead_eventos (lead_id, tipo, detalle, autor) VALUES ($1, 'alerta', $2, 'sistema')`,
      [a.lead_id, a.tipo === 'calificado' ? `Aviso por mail: calificó (a ${a.destino})` : `Recordatorio por mail: sin respuesta (a ${a.destino})`]
    );
  } catch (err) {
    console.error('[panel] alerta de ventas:', err.message);
    await q('UPDATE hestia.lead_alertas SET intentos = intentos + 1, error = $2 WHERE id = $1', [a.id, String(err.message).slice(0, 300)]);
  }
}

let corriendo = false;
export async function revisarAlertas(ahora = new Date()) {
  if (corriendo) return { saltado: true };
  corriendo = true;
  const hechos = { calificado: 0, sin_respuesta: 0, reintentos: 0, resumen: false };
  try {
    const desdeGlobal = await activoDesde();

    // Resumen diario (todos los dias, a partir de las 19:00).
    const a = ar(ahora);
    const hoy = a.toISOString().slice(0, 10);
    if (a.getUTCHours() * 60 + a.getUTCMinutes() >= HASTA_MIN && (await config('ventas_resumen_ultimo')) !== hoy) {
      await guardarConfig('ventas_resumen_ultimo', hoy);
      try { await mandarResumen(ahora); hechos.resumen = true; } catch (err) { console.error('[panel] resumen de ventas:', err.message); }
    }

    if (!enHorario(ahora)) return hechos;

    // Reintentos de mails que fallaron (hasta 5 veces).
    for (const f of await q('SELECT id FROM hestia.lead_alertas WHERE enviada_en IS NULL AND intentos BETWEEN 1 AND 4')) {
      await mandarAlerta(f.id); hechos.reintentos++;
    }

    // 1) Leads que calificaron y todavia no tienen aviso. Si alguien ya lo contacto, no hace falta.
    const califs = await q(
      `SELECT l.id, ev.ts::text AS ts
         FROM hestia.leads l
         JOIN LATERAL (SELECT date_trunc('milliseconds', e.ts) AS ts FROM hestia.lead_eventos e
                        WHERE e.lead_id = l.id AND e.tipo = 'etapa' AND e.a = 'calificado'
                        ORDER BY e.ts DESC LIMIT 1) ev ON true
        WHERE l.origen <> 'manual' AND l.vigente AND l.etapa = 'calificado' AND ev.ts >= $1::timestamptz
          AND NOT EXISTS (SELECT 1 FROM hestia.lead_alertas a WHERE a.lead_id = l.id AND a.tipo = 'calificado')
        LIMIT 50`,
      [desdeGlobal]
    );
    if (califs.length) {
      const est = await estadosRespuesta(califs.map((c) => c.id));
      for (const c of califs) {
        const s = est[c.id];
        if (s?.estado === 'respondido' || s?.estado === 'abierto') continue;
        if (await avisar(c.id, 'calificado', c.ts)) hechos.calificado++;
      }
    }

    // 2) Esperando contacto hace 15 min de horario laboral: recordatorio (uno por espera).
    const filas = await q(
      `SELECT id FROM hestia.leads WHERE origen <> 'manual' AND vigente AND etapa NOT IN ('ganado', 'perdido')
          AND actualizado_en >= $1::timestamptz - interval '7 days'`,
      [desdeGlobal]
    );
    if (filas.length) {
      const est = await estadosRespuesta(filas.map((f) => f.id));
      const datos = await q(
        `SELECT lead_id, desde, bool_or(tipo = 'sin_respuesta') AS recordado,
                min(enviada_en) FILTER (WHERE tipo = 'calificado') AS calif_env
           FROM hestia.lead_alertas WHERE lead_id = ANY ($1::int[]) GROUP BY lead_id, desde`,
        [filas.map((f) => f.id)]
      );
      for (const f of filas) {
        const s = est[f.id];
        if (!s || !['avisado', 'esperando'].includes(s.estado) || !s.desde) continue;
        if (new Date(s.desde) < new Date(desdeGlobal)) continue;
        const propias = datos.filter((d) => d.lead_id === f.id && +new Date(d.desde) === +new Date(s.desde));
        if (propias.some((d) => d.recordado)) continue;
        // Si califico, se cuenta desde el aviso; si no, desde que espera (en horario habil).
        const calif = propias.find((d) => d.calif_env)?.calif_env;
        const desdeEf = calif ? new Date(calif) : inicioHabil(new Date(s.desde));
        if (s.estado === 'esperando' && !calif && propias.length === 0) {
          // Lead que califico pero cuyo aviso todavia no salio: lo maneja el paso 1.
          const [es] = await q(`SELECT 1 FROM hestia.lead_eventos WHERE lead_id = $1 AND tipo = 'etapa' AND a = 'calificado' AND date_trunc('milliseconds', ts) = $2`, [f.id, s.desde]);
          if (es) continue;
        }
        if (+ahora - +desdeEf < SIN_RESPUESTA_MIN * 60e3) continue;
        if (await avisar(f.id, 'sin_respuesta', s.desde)) hechos.sin_respuesta++;
      }
    }
    return hechos;
  } finally {
    corriendo = false;
  }
}

// ---- Mails ----
function bloqueMensajes(lead) {
  return lead.mensajes.map((m) => {
    const out = m.direccion === 'saliente';
    const quien = out ? (m.usuario_id ? 'Vos' : 'Agente') : esc(lead.nombre || 'Cliente');
    return `<div style="margin:6px 0;${out ? 'text-align:right' : ''}"><div style="display:inline-block;max-width:85%;text-align:left;padding:8px 12px;border-radius:10px;background:${out ? '#e8eefc' : '#f1f3f5'};font-size:14px;line-height:1.4"><div style="font-size:11px;color:#6b7280;margin-bottom:2px">${quien}</div>${esc((m.texto || '').slice(0, 400))}</div></div>`;
  }).join('');
}

export function mailAlerta({ lead, alerta }) {
  const nombre = lead.nombre || lead.telefono || 'Sin nombre';
  const quien = lead.empresa ? `${nombre} (${lead.empresa})` : nombre;
  const link = `${base()}/r/${alerta.token}`;
  const panel = `${base()}/ventas/bandeja?lead=${lead.id}`;
  const calif = alerta.tipo === 'calificado';
  const subject = calif ? `Lead calificado: ${quien}` : `Sin respuesta hace ${SIN_RESPUESTA_MIN} min: ${quien}`;
  const intro = calif
    ? 'El agente lo calificó y está esperando que alguien del equipo lo contacte.'
    : `Pasaron ${SIN_RESPUESTA_MIN} minutos y nadie lo contactó todavía.`;
  const linea = (lead.linea_nombre || 'Sin línea de negocio').toUpperCase();
  const esIg = lead.origen === 'instagram';
  const html =
    `<div style="font-family:Arial,Helvetica,sans-serif;color:#1a1d23;max-width:520px;margin:0 auto">` +
    `<div style="font-size:13px;color:#1f4fd8;font-weight:700;letter-spacing:.3px">INGEREF · ${linea}${esIg ? ' · INSTAGRAM' : ''}</div>` +
    `<h2 style="margin:6px 0 4px;font-size:20px">${esc(quien)}</h2>` +
    `<p style="margin:0 0 14px;color:#4b5563;font-size:14px">${esc(intro)}${lead.telefono ? ` · ${esc(lead.telefono)}` : ''}</p>` +
    `<div style="border:1px solid #e5e7eb;border-radius:12px;padding:10px 12px;margin-bottom:16px">${bloqueMensajes(lead)}</div>` +
    `<a href="${esc(esIg ? panel : link)}" style="display:block;text-align:center;background:#16a34a;color:#fff;font-weight:700;padding:14px 18px;border-radius:10px;text-decoration:none;font-size:16px">${esIg ? 'Responder desde el CRM' : 'Contactar por WhatsApp'}</a>` +
    (esIg ? '' : `<p style="text-align:center;margin:12px 0 0;font-size:13px"><a href="${esc(panel)}" style="color:#1f4fd8">Ver la charla en el CRM</a></p>`) +
    `<p style="margin:18px 0 0;font-size:12px;color:#9ca3af">${esIg ? 'Al responder desde el CRM queda registrado como primer contacto.' : 'Al tocar "Contactar por WhatsApp" queda registrado como primer contacto.'}</p></div>`;
  const text = `${subject}\n\n${intro}\n\n${esIg ? '' : `Contactar por WhatsApp: ${link}\n`}Ver en el CRM: ${panel}\n`;
  return { subject, html, text };
}

// Un resumen por cada grupo de usuarios que ve los mismos embudos, con los números de esos embudos.
async function mandarResumen(ahora) {
  const usuarios = await q('SELECT email, rol, embudos FROM hestia.usuarios WHERE activo AND cardinality(avisos_lineas) > 0 ORDER BY email');
  const grupos = new Map();
  for (const u of usuarios) {
    const alcance = alcanceDe(u);
    const clave = JSON.stringify(alcance && [...alcance].sort());
    if (!grupos.has(clave)) grupos.set(clave, { alcance, para: [] });
    grupos.get(clave).para.push(u.email);
  }
  if (!grupos.size && respaldo()) grupos.set('', { alcance: null, para: [respaldo()] });
  // Si falla uno, los demás salen igual.
  for (const g of grupos.values()) {
    try { await resumenPara(ahora, g); } catch (err) { console.error('[panel] resumen de ventas:', err.message); }
  }
}

async function resumenPara(ahora, { alcance, para }) {
  const a = ar(ahora);
  const inicio = new Date(Date.UTC(a.getUTCFullYear(), a.getUTCMonth(), a.getUTCDate()) - AR_MS);
  const [r] = await q(
    `SELECT
       (SELECT count(*)::int FROM hestia.leads l WHERE l.creado_en >= $1 AND l.origen <> 'manual' AND ${sqlVe(2)}) AS ingresaron,
       (SELECT count(DISTINCT e.lead_id)::int FROM hestia.lead_eventos e JOIN hestia.leads l ON l.id = e.lead_id
          WHERE e.tipo = 'etapa' AND e.a = 'calificado' AND e.ts >= $1 AND ${sqlVe(2)}
            AND NOT EXISTS (SELECT 1 FROM hestia.lead_eventos c
                             WHERE c.lead_id = e.lead_id AND c.tipo = 'etapa' AND c.a = 'perdido'
                               AND c.detalle IN ('Insulto', 'No es cliente') AND c.autor = 'agente')) AS calificaron,
       (SELECT count(DISTINCT e.lead_id)::int FROM hestia.lead_eventos e JOIN hestia.leads l ON l.id = e.lead_id
          WHERE e.tipo = 'etapa' AND e.a IN ('visita', 'presupuesto', 'ganado') AND e.ts >= $1 AND ${sqlVe(2)}) AS avanzaron,
       (SELECT count(*)::int FROM hestia.lead_tareas t JOIN hestia.leads l ON l.id = t.lead_id WHERE t.hecha_en IS NULL AND ${sqlVe(2)}
           AND t.vence <= ((now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date + 1)) AS tareas`,
    [inicio, alcance]
  );
  const est = await estadosRespuesta(null);
  const suyos = new Set((await q(`SELECT l.id FROM hestia.leads l WHERE ${sqlVe(1)}`, [alcance])).map((l) => String(l.id)));
  const vals = Object.entries(est).filter(([id]) => suyos.has(id)).map(([, s]) => s);
  const pendientes = vals.filter((s) => s.estado === 'avisado' || s.estado === 'esperando').length;
  const demoras = vals.filter((s) => s.demora != null && s.ts && new Date(s.ts) >= inicio).map((s) => s.demora).sort((x, y) => x - y);
  const mediana = demoras.length ? dur(demoras[Math.floor(demoras.length / 2)]) : null;
  const fecha = new Intl.DateTimeFormat('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', weekday: 'long', day: 'numeric', month: 'long' }).format(ahora);
  const filas = [
    ['Ingresaron', r.ingresaron],
    ['Calificaron', r.calificaron],
    ['Avanzaron a visita, presupuesto o ganado', r.avanzaron],
    ['Esperando contacto ahora', pendientes],
    ['Tiempo de primer contacto (mediana de hoy)', mediana || '—'],
    ['Tareas para hoy y mañana', r.tareas],
  ];
  const subject = `Ingeref hoy: ${r.ingresaron} ${r.ingresaron === 1 ? 'lead' : 'leads'}, ${r.calificaron} ${r.calificaron === 1 ? 'calificó' : 'calificaron'}`;
  const html =
    `<div style="font-family:Arial,Helvetica,sans-serif;color:#1a1d23;max-width:520px;margin:0 auto">` +
    `<div style="font-size:13px;color:#1f4fd8;font-weight:700;letter-spacing:.3px">INGEREF · RESUMEN DEL DÍA</div>` +
    `<h2 style="margin:6px 0 14px;font-size:20px;text-transform:capitalize">${esc(fecha)}</h2>` +
    `<table style="width:100%;border-collapse:collapse;font-size:15px">` +
    filas.map(([k, v]) => `<tr><td style="padding:8px 0;border-bottom:1px solid #eee;color:#4b5563">${esc(k)}</td><td style="padding:8px 0;border-bottom:1px solid #eee;text-align:right;font-weight:700">${esc(v)}</td></tr>`).join('') +
    `</table>` +
    `<p style="text-align:center;margin:18px 0 0"><a href="${esc(base())}/ventas" style="color:#1f4fd8;font-size:14px">Abrir el embudo</a></p></div>`;
  const text = `${subject}\n\n${filas.map(([k, v]) => `${k}: ${v}`).join('\n')}\n\n${base()}/ventas\n`;
  await enviarMail({ to: para, subject, html, text });
}
