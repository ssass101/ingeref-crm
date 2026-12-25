'use server';

import { revalidatePath } from 'next/cache';
import { requireEquipo } from './auth';
import { alcanceDe, sqlVe } from './acceso';
import { autorDe, enTransaccion } from './charlas';
import { leadDe } from './leads';
import { parecidosA } from './contactos';

const refrescar = () => revalidatePath('/ventas', 'layout');
const entero = (v) => (Number.isInteger(Number(v)) && Number(v) > 0 ? Number(v) : null);

const anotar = (cx, leadId, detalle, user) => cx.query(
  "INSERT INTO hestia.lead_eventos (lead_id, tipo, detalle, autor, usuario_id) VALUES ($1, 'union', $2, $3, $4)",
  [leadId, detalle, autorDe(user), user.id]
);

// El equipo resuelve una sugerencia de contacto repetido. Solo acepta los que el panel sugiere.
// decision: 'unidos' o 'distintos'.
export async function resolverRepetido(leadId, otroId, decision) {
  const user = await requireEquipo();
  if (!['unidos', 'distintos'].includes(decision)) return { error: 'Datos no válidos.' };
  try {
    const lead = await leadDe(user, entero(leadId));
    const otro = lead && (await parecidosA(lead)).find((x) => x.contacto_id === entero(otroId));
    if (!otro) return { error: 'Ese contacto cambió. Recargá la página.' };
    const r = await enTransaccion(async (cx) => {
      const { rows } = await cx.query(
        `SELECT c.id, c.empresa_id, c.datos, hestia.tel_clave(c.datos->>'telefono') AS tel FROM hestia.contactos c
          WHERE c.id = ANY($1) AND EXISTS (SELECT 1 FROM hestia.leads l WHERE l.contacto_id = c.id) ORDER BY c.id FOR UPDATE`,
        [[lead.contacto_id, otro.contacto_id]]
      );
      if (rows.length < 2 || (rows[0].tel && rows[1].tel)) return null;
      // Queda el que tiene teléfono, que es por el que se reconoce a quien vuelve a escribir.
      const conTel = rows.find((c) => c.tel)?.id;
      const queda = rows.find((c) => c.id === (conTel || lead.contacto_id));
      const pasa = rows.find((c) => c !== queda);
      if (decision === 'distintos') {
        const { rows: [f] } = await cx.query(
          `INSERT INTO hestia.contactos_repetidos (contacto_id, otro_id, decision, autor, usuario_id) VALUES ($1, $2, 'distintos', $3, $4) RETURNING id`,
          [queda.id, pasa.id, autorDe(user), user.id]
        );
        return f.id;
      }
      const { rows: movidos } = await cx.query('UPDATE hestia.leads SET contacto_id = $1 WHERE contacto_id = $2 RETURNING id', [queda.id, pasa.id]);
      const { rows: [f] } = await cx.query(
        `INSERT INTO hestia.contactos_repetidos (contacto_id, otro_id, decision, leads, tenia, tenia_empresa, autor, usuario_id)
         VALUES ($1, $2, 'unidos', $3, $4, $5, $6, $7) RETURNING id`,
        [queda.id, pasa.id, movidos.map((x) => x.id), Object.keys(queda.datos), Boolean(queda.empresa_id), autorDe(user), user.id]
      );
      // Lo que ya tenía el que queda no se pisa: el otro solo completa lo que falta.
      await cx.query(
        `UPDATE hestia.contactos a
            SET datos = b.datos || a.datos, fuentes = b.fuentes || a.fuentes, rechazos = b.rechazos || a.rechazos,
                empresa_id = coalesce(a.empresa_id, b.empresa_id), actualizado_en = now()
           FROM hestia.contactos b WHERE a.id = $1 AND b.id = $2`,
        [queda.id, pasa.id]
      );
      await cx.query('SELECT hestia.leads_reflejar($1)', [queda.id]);
      await anotar(cx, lead.id, `Se unió con el contacto ${otro.nombre}`, user);
      return f.id;
    });
    if (!r) return { error: 'Ese contacto cambió. Recargá la página.' };
    refrescar();
    return { ok: true, id: r };
  } catch (err) {
    console.error('[panel] contacto repetido:', err.message);
    return { error: 'No se pudo guardar. Probá de nuevo.' };
  }
}

// Vuelve atrás una unión o un «no es la misma persona».
export async function deshacerRepetido(id) {
  const user = await requireEquipo();
  if (!entero(id)) return { error: 'Datos no válidos.' };
  try {
    const ok = await enTransaccion(async (cx) => {
      const { rows: [r] } = await cx.query('SELECT * FROM hestia.contactos_repetidos WHERE id = $1 AND deshecho_en IS NULL FOR UPDATE', [Number(id)]);
      if (!r) return false;
      // Tiene que ver alguna oportunidad de cada uno de los dos contactos.
      const { rows: [ve] } = await cx.query(
        `SELECT EXISTS (SELECT 1 FROM hestia.leads l WHERE l.contacto_id = $1 AND ${sqlVe(4)})
            AND EXISTS (SELECT 1 FROM hestia.leads l WHERE (l.contacto_id = $2 OR l.id = ANY($3)) AND ${sqlVe(4)}) AS ok`,
        [r.contacto_id, r.otro_id, r.leads, alcanceDe(user)]
      );
      if (!ve.ok) return false;
      await cx.query('UPDATE hestia.contactos_repetidos SET deshecho_en = now() WHERE id = $1', [r.id]);
      if (r.decision === 'distintos') return true;
      // Vuelven sus oportunidades y las que se hayan abierto después en esas mismas charlas.
      const { rows: vuelven } = await cx.query(
        `UPDATE hestia.leads SET contacto_id = $1
          WHERE contacto_id = $2 AND (id = ANY($3) OR (account_id, conversation_id) IN (SELECT account_id, conversation_id FROM hestia.leads WHERE id = ANY($3)))
          RETURNING id`,
        [r.otro_id, r.contacto_id, r.leads]
      );
      // Se va lo que había traído el otro, salvo lo que el equipo o la IA cambiaron desde entonces.
      await cx.query(
        `WITH sobra AS (
           SELECT coalesce(array_agg(k), '{}') AS claves FROM hestia.contactos a, hestia.contactos b, jsonb_object_keys(b.datos) k
            WHERE a.id = $1 AND b.id = $2 AND NOT k = ANY($3) AND a.datos->k = b.datos->k
         )
         UPDATE hestia.contactos a
            SET datos = a.datos - s.claves,
                fuentes = a.fuentes - s.claves - CASE WHEN NOT $4 AND a.empresa_id = b.empresa_id THEN ARRAY['empresa'] ELSE '{}'::text[] END,
                empresa_id = CASE WHEN NOT $4 AND a.empresa_id = b.empresa_id THEN NULL ELSE a.empresa_id END,
                actualizado_en = now()
           FROM hestia.contactos b, sobra s WHERE a.id = $1 AND b.id = $2`,
        [r.contacto_id, r.otro_id, r.tenia, r.tenia_empresa]
      );
      await cx.query('SELECT hestia.leads_reflejar($1), hestia.leads_reflejar($2)', [r.contacto_id, r.otro_id]);
      for (const l of vuelven.slice(0, 1)) await anotar(cx, l.id, 'Se separó de otro contacto', user);
      return true;
    });
    if (!ok) return { error: 'Ya estaba deshecho.' };
    refrescar();
    return { ok: true };
  } catch (err) {
    console.error('[panel] deshacer contacto repetido:', err.message);
    return { error: 'No se pudo deshacer. Probá de nuevo.' };
  }
}
