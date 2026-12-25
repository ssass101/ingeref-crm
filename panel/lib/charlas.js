// Piezas que usan leads-actions.js y envio-archivos.js. No van en leads-actions.js porque todo lo
// que exporta un archivo 'use server' se puede llamar desde el navegador.

import { pool } from './db';
import { alcanceDe, sqlVe } from './acceso';

export const autorDe = (user) => user.nombre || user.email;

export async function enTransaccion(fn) {
  const cx = await pool.connect();
  try {
    await cx.query('BEGIN');
    const r = await fn(cx);
    await cx.query('COMMIT');
    return r;
  } catch (err) {
    await cx.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    cx.release();
  }
}

export async function leadDeCharla(user, leadId) {
  const id = Number(leadId);
  if (!Number.isInteger(id) || id <= 0) return null;
  const r = await pool.query(`SELECT l.id, l.account_id, l.conversation_id, l.origen FROM hestia.leads l WHERE l.id = $1 AND ${sqlVe(2)}`, [id, alcanceDe(user)]);
  const lead = r.rows[0];
  return lead && lead.origen !== 'manual' ? lead : null;
}

export async function ponerPausa(lead, horas, motivo, user) {
  await pool.query(
    `INSERT INTO hestia.conversacion_pausa (account_id, conversation_id, hasta, motivo, usuario_id)
     VALUES ($1, $2, CASE WHEN $3::int IS NULL THEN 'infinity'::timestamptz ELSE now() + make_interval(hours => $3::int) END, $4, $5)
     ON CONFLICT (account_id, conversation_id) DO UPDATE
       SET hasta = CASE WHEN $3::int IS NULL THEN 'infinity'::timestamptz
                        ELSE greatest(hestia.conversacion_pausa.hasta, now() + make_interval(hours => $3::int)) END,
           motivo = EXCLUDED.motivo, usuario_id = EXCLUDED.usuario_id, actualizado_en = now()`,
    [lead.account_id, lead.conversation_id, horas, motivo, user.id]
  );
}
