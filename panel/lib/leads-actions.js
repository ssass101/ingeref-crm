'use server';

import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { pool } from './db';
import { requireEquipo } from './auth';
import { esLinea } from './lineas';
import { esEtapa, estadoCharla, PAUSA_HORAS } from './leads';
import { enviarTexto } from './mensajeria';

// El CRM lo usan la agencia y el equipo de Ingeref (cualquier usuario activo).

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const corto = (v, max) => str(v).slice(0, max) || null;
const autorDe = (user) => user.nombre || user.email;

async function enTransaccion(fn) {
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

// Mueve un lead de etapa y deja constancia en el historial. Devuelve { ok } o { error }.
// Se usa desde el tablero (arrastrar) y desde la ficha.
export async function moverEtapa(leadId, etapa, motivo = '') {
  const user = await requireEquipo();
  const id = Number(leadId);
  if (!Number.isInteger(id) || id <= 0 || !esEtapa(etapa)) return { error: 'Datos no válidos.' };
  const motivoLimpio = etapa === 'perdido' ? corto(motivo, 200) : null;
  try {
    const cambio = await enTransaccion(async (cx) => {
      const r = await cx.query('SELECT etapa FROM hestia.leads WHERE id = $1 FOR UPDATE', [id]);
      if (!r.rows[0]) return null;
      const de = r.rows[0].etapa;
      if (de === etapa && !(etapa === 'perdido' && motivoLimpio)) return { de, a: etapa, igual: true };
      await cx.query(
        `UPDATE hestia.leads
            SET etapa = $2,
                etapa_desde = CASE WHEN etapa = $2 THEN etapa_desde ELSE now() END,
                motivo_perdida = $3,
                actualizado_en = now()
          WHERE id = $1`,
        [id, etapa, motivoLimpio]
      );
      await cx.query(
        `INSERT INTO hestia.lead_eventos (lead_id, tipo, de, a, detalle, autor, usuario_id)
         VALUES ($1, 'etapa', $2, $3, $4, $5, $6)`,
        [id, de, etapa, motivoLimpio, autorDe(user), user.id]
      );
      return { de, a: etapa };
    });
    if (!cambio) return { error: 'Ese lead ya no existe.' };
  } catch (err) {
    console.error('[panel] mover etapa:', err.message);
    return { error: 'No se pudo mover. Probá de nuevo.' };
  }
  revalidatePath('/ventas');
  revalidatePath(`/ventas/${id}`);
  revalidatePath('/ventas/bandeja');
  return { ok: true };
}

// Formulario de la ficha: etapa (+ motivo si es Perdido).
export async function moverEtapaForm(prev, formData) {
  const r = await moverEtapa(formData.get('lead_id'), str(formData.get('etapa')), formData.get('motivo'));
  return r.error ? r : { ok: 'Etapa actualizada.' };
}

export async function agregarNota(prev, formData) {
  const user = await requireEquipo();
  const id = Number(formData.get('lead_id'));
  const texto = str(formData.get('texto')).slice(0, 4000);
  if (!Number.isInteger(id) || id <= 0) return { error: 'Lead no válido.' };
  if (!texto) return { error: 'Escribí la nota.' };
  try {
    const ok = await enTransaccion(async (cx) => {
      const r = await cx.query(
        `INSERT INTO hestia.lead_notas (lead_id, usuario_id, autor, texto)
         SELECT id, $2, $3, $4 FROM hestia.leads WHERE id = $1
         RETURNING id`,
        [id, user.id, autorDe(user), texto]
      );
      if (!r.rows[0]) return false;
      await cx.query(
        `INSERT INTO hestia.lead_eventos (lead_id, tipo, detalle, autor, usuario_id)
         VALUES ($1, 'nota', $2, $3, $4)`,
        [id, texto.slice(0, 120), autorDe(user), user.id]
      );
      await cx.query('UPDATE hestia.leads SET actualizado_en = now() WHERE id = $1', [id]);
      return true;
    });
    if (!ok) return { error: 'Ese lead ya no existe.' };
  } catch (err) {
    console.error('[panel] nota de lead:', err.message);
    return { error: 'No se pudo guardar la nota.' };
  }
  revalidatePath(`/ventas/${id}`);
  revalidatePath('/ventas/bandeja');
  return { ok: 'Nota guardada.', n: Date.now() };
}

function datosDelForm(formData) {
  const monto = Number(str(formData.get('monto')).replace(/\./g, '').replace(',', '.'));
  const linea = str(formData.get('linea'));
  return {
    nombre: corto(formData.get('nombre'), 120),
    telefono: corto(formData.get('telefono'), 40),
    email: corto(formData.get('email'), 160),
    empresa: corto(formData.get('empresa'), 120),
    cargo: corto(formData.get('cargo'), 120),
    ciudad: corto(formData.get('ciudad'), 120),
    direccion: corto(formData.get('direccion'), 200),
    segmento: corto(formData.get('segmento'), 80),
    linea: esLinea(linea) ? linea : null,
    monto: Number.isFinite(monto) && monto > 0 && monto < 1e12 ? monto : null,
  };
}
const COLS_DATOS = ['nombre', 'telefono', 'email', 'empresa', 'cargo', 'ciudad', 'direccion', 'segmento', 'linea', 'monto'];

export async function guardarDatosLead(prev, formData) {
  await requireEquipo();
  const id = Number(formData.get('lead_id'));
  if (!Number.isInteger(id) || id <= 0) return { error: 'Lead no válido.' };
  const d = datosDelForm(formData);
  try {
    const r = await pool.query(
      `UPDATE hestia.leads
          SET ${COLS_DATOS.map((c, i) => `${c} = $${i + 2}`).join(', ')}, actualizado_en = now()
        WHERE id = $1`,
      [id, ...COLS_DATOS.map((c) => d[c])]
    );
    if (!r.rowCount) return { error: 'Ese lead ya no existe.' };
  } catch (err) {
    console.error('[panel] datos de lead:', err.message);
    return { error: 'No se pudieron guardar los datos.' };
  }
  revalidatePath('/ventas');
  revalidatePath(`/ventas/${id}`);
  revalidatePath('/ventas/bandeja');
  return { ok: 'Datos guardados.' };
}

// Alta a mano, para un lead que llega por otro lado (mail, llamada, recomendación).
export async function crearLeadManual(prev, formData) {
  const user = await requireEquipo();
  const d = datosDelForm(formData);
  if (!d.nombre && !d.telefono && !d.empresa) return { error: 'Cargá al menos nombre, teléfono o empresa.' };
  const etapa = esEtapa(str(formData.get('etapa'))) ? str(formData.get('etapa')) : 'nuevo';
  let id;
  try {
    id = await enTransaccion(async (cx) => {
      const r = await cx.query(
        `INSERT INTO hestia.leads
           (account_id, conversation_id, ${COLS_DATOS.join(', ')}, etapa, origen, asignado_a)
         VALUES ('manual', $1, ${COLS_DATOS.map((c, i) => `$${i + 2}`).join(', ')}, $${COLS_DATOS.length + 2}, 'manual', $${COLS_DATOS.length + 3})
         RETURNING id`,
        ['manual-' + randomUUID(), ...COLS_DATOS.map((c) => d[c]), etapa, user.id]
      );
      const nuevo = r.rows[0].id;
      await cx.query(
        `INSERT INTO hestia.lead_eventos (lead_id, tipo, a, detalle, autor, usuario_id)
         VALUES ($1, 'alta', $2, 'Cargado a mano', $3, $4)`,
        [nuevo, etapa, autorDe(user), user.id]
      );
      return nuevo;
    });
  } catch (err) {
    console.error('[panel] alta de lead:', err.message);
    return { error: 'No se pudo crear el lead.' };
  }
  revalidatePath('/ventas');
  redirect(`/ventas/${id}`);
}

// Asigna el lead a un usuario (0 o vacio = sin asignar) y deja constancia.
export async function asignarLead(prev, formData) {
  const user = await requireEquipo();
  const id = Number(formData.get('lead_id'));
  const a = Number(formData.get('asignado_a')) || null;
  if (!Number.isInteger(id) || id <= 0) return { error: 'Lead no válido.' };
  try {
    const r = await enTransaccion(async (cx) => {
      if (a) {
        const u = await cx.query('SELECT coalesce(nombre, email) AS n FROM hestia.usuarios WHERE id = $1 AND activo', [a]);
        if (!u.rows[0]) return { error: 'Ese usuario no está activo.' };
      }
      const prevRow = await cx.query('SELECT asignado_a FROM hestia.leads WHERE id = $1 FOR UPDATE', [id]);
      if (!prevRow.rows[0]) return { error: 'Ese lead ya no existe.' };
      if ((prevRow.rows[0].asignado_a || null) === a) return { ok: true };
      await cx.query('UPDATE hestia.leads SET asignado_a = $2, actualizado_en = now() WHERE id = $1', [id, a]);
      const nombre = a
        ? (await cx.query('SELECT coalesce(nombre, email) AS n FROM hestia.usuarios WHERE id = $1', [a])).rows[0].n
        : 'nadie';
      await cx.query(
        `INSERT INTO hestia.lead_eventos (lead_id, tipo, a, detalle, autor, usuario_id)
         VALUES ($1, 'asignado', $2, $3, $4, $5)`,
        [id, a ? String(a) : null, `Asignado a ${nombre}`, autorDe(user), user.id]
      );
      return { ok: true };
    });
    if (r.error) return r;
  } catch (err) {
    console.error('[panel] asignar lead:', err.message);
    return { error: 'No se pudo asignar.' };
  }
  revalidatePath('/ventas');
  revalidatePath('/ventas/bandeja');
  return { ok: 'Asignado.' };
}

// ---- Bandeja ----

async function leadDeCharla(leadId) {
  const id = Number(leadId);
  if (!Number.isInteger(id) || id <= 0) return null;
  const r = await pool.query('SELECT id, account_id, conversation_id, origen FROM hestia.leads WHERE id = $1', [id]);
  const lead = r.rows[0];
  return lead && lead.origen !== 'manual' ? lead : null;
}

async function ponerPausa(lead, horas, motivo, user) {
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

// Contesta desde el panel: manda por WhatsApp, guarda el mensaje con el usuario y calla
// al agente PAUSA_HORAS en esa charla (si ya estaba pausado por mas tiempo, lo respeta).
export async function enviarMensaje(leadId, texto) {
  const user = await requireEquipo();
  const lead = await leadDeCharla(leadId);
  if (!lead) return { error: 'Esta charla no existe o fue cargada a mano.' };
  const limpio = str(texto).slice(0, lead.origen === 'instagram' ? 1000 : 4096);
  if (!limpio) return { error: 'Escribí un mensaje.' };

  const est = await estadoCharla(lead);
  if (!est.ventanaAbierta) {
    return { error: 'Pasaron más de 24 h desde el último mensaje del cliente: Meta no deja escribir libre.', fueraDeVentana: true };
  }

  const r = await enviarTexto({ accountId: lead.account_id, conversationId: lead.conversation_id, texto: limpio });
  if (!r.ok) return r;

  try {
    await pool.query(
      `INSERT INTO hestia.mensajes
         (ts, account_id, conversation_id, canal, direccion, texto, event_id, respuesta_automatica, usuario_id)
       VALUES (now(), $1, $2, $6, 'saliente', $3, $4, false, $5)`,
      [lead.account_id, lead.conversation_id, limpio, r.messageId, user.id, lead.origen]
    );
    await ponerPausa(lead, PAUSA_HORAS, 'respuesta manual', user);
    // Quien contesta primero se queda con el lead, si nadie lo tenia.
    await pool.query(
      `UPDATE hestia.leads SET actualizado_en = now(), leido_hasta = now(),
              asignado_a = coalesce(asignado_a, $2) WHERE id = $1`,
      [lead.id, user.id]
    );
  } catch (err) {
    // El mensaje ya salio: no hay que reintentar (se duplicaria). Solo se avisa.
    console.error('[panel] guardar mensaje enviado:', err.message);
    return { ok: true, aviso: 'Se mandó, pero no se pudo guardar en el panel.' };
  }
  return { ok: true };
}

// Pausa manual: horas = numero, o null para "hasta que la retome".
export async function pausarAgente(leadId, horas) {
  const user = await requireEquipo();
  const lead = await leadDeCharla(leadId);
  if (!lead) return { error: 'Esta charla no existe o fue cargada a mano.' };
  const h = horas == null ? null : Math.min(Math.max(parseInt(horas, 10) || PAUSA_HORAS, 1), 24 * 30);
  await ponerPausa(lead, h, 'manual', user);
  return { ok: true };
}

export async function retomarAgente(leadId) {
  await requireEquipo();
  const lead = await leadDeCharla(leadId);
  if (!lead) return { error: 'Esta charla no existe o fue cargada a mano.' };
  await pool.query('DELETE FROM hestia.conversacion_pausa WHERE account_id = $1 AND conversation_id = $2', [lead.account_id, lead.conversation_id]);
  return { ok: true };
}

// ---- Tareas ----
const FECHA = /^\d{4}-\d{2}-\d{2}$/;

export async function crearTarea(prev, formData) {
  const user = await requireEquipo();
  const leadId = Number(formData.get('lead_id'));
  const texto = corto(formData.get('texto'), 300);
  const vence = str(formData.get('vence'));
  if (!Number.isInteger(leadId) || leadId <= 0) return { error: 'Lead no válido.' };
  if (!texto) return { error: 'Escribí qué hay que hacer.' };
  if (!FECHA.test(vence) || Number.isNaN(Date.parse(vence))) return { error: 'Elegí una fecha.' };
  try {
    const r = await pool.query(
      `INSERT INTO hestia.lead_tareas (lead_id, texto, vence, usuario_id, autor)
       SELECT id, $2, $3::date, $4, $5 FROM hestia.leads WHERE id = $1`,
      [leadId, texto, vence, user.id, autorDe(user)]
    );
    if (!r.rowCount) return { error: 'Ese lead ya no existe.' };
    await pool.query(
      `INSERT INTO hestia.lead_eventos (lead_id, tipo, detalle, autor, usuario_id) VALUES ($1, 'tarea', $2, $3, $4)`,
      [leadId, `Tarea para el ${vence.split('-').reverse().join('/')}: ${texto}`, autorDe(user), user.id]
    );
  } catch (err) {
    console.error('[panel] crear tarea:', err.message);
    return { error: 'No se pudo guardar la tarea.' };
  }
  revalidatePath('/ventas/bandeja');
  revalidatePath('/ventas/tareas');
  revalidatePath('/', 'layout');
  return { ok: 'Tarea agendada.', n: Date.now() };
}

// Marca una tarea como hecha (o la vuelve a abrir).
export async function completarTarea(tareaId, hecha = true) {
  await requireEquipo();
  const id = Number(tareaId);
  if (!Number.isInteger(id) || id <= 0) return { error: 'Tarea no válida.' };
  await pool.query('UPDATE hestia.lead_tareas SET hecha_en = CASE WHEN $2 THEN now() ELSE NULL END WHERE id = $1', [id, Boolean(hecha)]);
  revalidatePath('/ventas/bandeja');
  revalidatePath('/ventas/tareas');
  revalidatePath('/', 'layout');
  return { ok: true };
}
