'use server';

import { randomUUID } from 'node:crypto';
import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { pool, q } from './db';
import { requireEquipo } from './auth';
import { alcanceDe, puedeVer, sqlUsuarioVe, sqlVe, veEmbudo } from './acceso';
import { esEtapa, estadoCharla, PAUSA_HORAS } from './leads';
import { enviarTexto } from './mensajeria';
import { autorDe, enTransaccion, leadDeCharla, ponerPausa } from './charlas';

// El CRM lo usan la agencia y el equipo de Ingeref. Cada acción revisa que el usuario pueda ver
// ese contacto (acceso.js): no alcanza con que la pantalla no se lo muestre.

const NO_ESTA = 'Ese contacto no existe o es de un embudo al que no tenés acceso.';

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const corto = (v, max) => str(v).slice(0, max) || null;

// Mueve un lead de etapa y deja constancia en el historial. Devuelve { ok } o { error }.
// Se usa desde el tablero (arrastrar) y desde la ficha.
export async function moverEtapa(leadId, etapa, motivo = '') {
  const user = await requireEquipo();
  const id = Number(leadId);
  if (!Number.isInteger(id) || id <= 0 || !esEtapa(etapa)) return { error: 'Datos no válidos.' };
  if (!(await puedeVer(user, id))) return { error: NO_ESTA };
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
  revalidatePath('/ventas/contactos', 'layout');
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
  if (!(await puedeVer(user, id))) return { error: NO_ESTA };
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
  revalidatePath('/ventas/contactos', 'layout');
  return { ok: 'Nota guardada.', n: Date.now() };
}

// Lee los campos del formulario (d_<clave>) que cambiaron respecto de cuando se abrio
// (o_<clave>). Asi, guardar no pisa un dato que la IA completo mientras alguien editaba otro.
async function cambiosDelForm(formData) {
  const campos = await q('SELECT clave, nombre FROM hestia.campos ORDER BY (clave = $1) DESC, orden', ['empresa']);
  const cambios = [];
  for (const c of campos) {
    if (!formData.has(`d_${c.clave}`)) continue;
    const valor = str(formData.get(`d_${c.clave}`)).slice(0, 500);
    if (valor === str(formData.get(`o_${c.clave}`))) continue;
    if (valor && (await q('SELECT hestia.dato_valido($1, $2) AS v', [c.clave, valor]))[0].v === null) {
      return { error: `Revisá «${c.nombre}»: el valor no es válido.` };
    }
    cambios.push({ clave: c.clave, valor });
  }
  return { cambios };
}

const lineaDelForm = async (formData) =>
  (await q('SELECT id FROM hestia.embudos WHERE id = $1', [str(formData.get('linea'))]))[0]?.id ?? null;
const OTRA_LINEA = 'No tenés acceso a esa línea de negocio.';

async function ponerDatos(cx, leadId, cambios, user) {
  for (const { clave, valor } of cambios) {
    await cx.query("SELECT hestia.dato_poner($1, $2, $3, 'equipo', $4)", [leadId, clave, valor, autorDe(user)]);
  }
}

function refrescarLead(id) {
  revalidatePath('/ventas');
  revalidatePath(`/ventas/${id}`);
  revalidatePath('/ventas/bandeja');
  revalidatePath('/ventas/contactos', 'layout');
}

export async function guardarDatosLead(prev, formData) {
  const user = await requireEquipo();
  const id = Number(formData.get('lead_id'));
  if (!Number.isInteger(id) || id <= 0) return { error: 'Lead no válido.' };
  if (!(await puedeVer(user, id))) return { error: NO_ESTA };
  try {
    const { error, cambios } = await cambiosDelForm(formData);
    if (error) return { error };
    const linea = await lineaDelForm(formData);
    if (!veEmbudo(user, linea)) return { error: OTRA_LINEA };
    const ok = await enTransaccion(async (cx) => {
      const r = await cx.query('SELECT linea FROM hestia.leads WHERE id = $1 FOR UPDATE', [id]);
      if (!r.rows[0]) return false;
      if (linea !== r.rows[0].linea && linea !== (str(formData.get('o_linea')) || null)) {
        await cx.query('UPDATE hestia.leads SET linea = $2 WHERE id = $1', [id, linea]);
        await cx.query(
          `INSERT INTO hestia.lead_eventos (lead_id, tipo, de, a, autor, usuario_id) VALUES ($1, 'linea', $2, $3, $4, $5)`,
          [id, r.rows[0].linea, linea, autorDe(user), user.id]
        );
        // Quien lo atendía puede no entrar al embudo nuevo: queda sin asignar, no con alguien que no lo ve.
        const suelto = await cx.query(
          `UPDATE hestia.leads SET asignado_a = NULL
            WHERE id = $1 AND asignado_a IN (SELECT id FROM hestia.usuarios WHERE NOT ${sqlUsuarioVe(2)}) RETURNING id`,
          [id, linea]
        );
        if (suelto.rowCount) {
          await cx.query(
            `INSERT INTO hestia.lead_eventos (lead_id, tipo, detalle, autor, usuario_id)
             VALUES ($1, 'asignado', 'Sin asignar: quien lo atendía no entra a esta línea de negocio', $2, $3)`,
            [id, autorDe(user), user.id]
          );
        }
      }
      await ponerDatos(cx, id, cambios, user);
      await cx.query('UPDATE hestia.leads SET actualizado_en = now() WHERE id = $1', [id]);
      return true;
    });
    if (!ok) return { error: 'Ese lead ya no existe.' };
  } catch (err) {
    console.error('[panel] datos de lead:', err.message);
    return { error: 'No se pudieron guardar los datos.' };
  }
  refrescarLead(id);
  return { ok: 'Datos guardados.' };
}

// "Está bien": un dato que cargo la IA pasa a ser del equipo y ya no cambia solo.
export async function confirmarDato(leadId, clave, valor) {
  const user = await requireEquipo();
  const id = Number(leadId);
  if (!Number.isInteger(id) || id <= 0 || !str(valor)) return { error: 'Datos no válidos.' };
  if (!(await puedeVer(user, id))) return { error: NO_ESTA };
  try {
    await q("SELECT hestia.dato_poner($1, $2, $3, 'equipo', $4)", [id, str(clave), str(valor), autorDe(user)]);
  } catch (err) {
    console.error('[panel] confirmar dato:', err.message);
    return { error: 'No se pudo confirmar.' };
  }
  refrescarLead(id);
  return { ok: true };
}

// Alta a mano, para un lead que llega por otro lado (mail, llamada, recomendación).
export async function crearLeadManual(prev, formData) {
  const user = await requireEquipo();
  const etapa = esEtapa(str(formData.get('etapa'))) ? str(formData.get('etapa')) : 'nuevo';
  let id;
  try {
    const { error, cambios } = await cambiosDelForm(formData);
    if (error) return { error };
    if (!cambios.some((c) => ['nombre', 'telefono', 'empresa'].includes(c.clave))) {
      return { error: 'Cargá al menos nombre, teléfono o empresa.' };
    }
    const linea = await lineaDelForm(formData);
    if (!veEmbudo(user, linea)) return { error: OTRA_LINEA };
    const tel = cambios.find((c) => c.clave === 'telefono')?.valor || null;
    id = await enTransaccion(async (cx) => {
      const r = await cx.query(
        `INSERT INTO hestia.leads (account_id, conversation_id, contacto_id, linea, etapa, origen, asignado_a)
         VALUES ('manual', $1, hestia.contacto_para($2), $3, $4, 'manual', $5) RETURNING id, contacto_id`,
        ['manual-' + randomUUID(), tel, linea, etapa, user.id]
      );
      const nuevo = r.rows[0].id;
      await cx.query('SELECT hestia.leads_reflejar($1)', [r.rows[0].contacto_id]);
      await ponerDatos(cx, nuevo, cambios, user);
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

// Otra oportunidad para el mismo contacto, en el mismo embudo o en otro. En una charla pasa a
// ser la vigente: los mensajes que lleguen desde ahora cuentan para esta, y la anterior queda
// como estaba, en su etapa.
export async function crearOportunidad(prev, formData) {
  const user = await requireEquipo();
  const id = Number(formData.get('lead_id'));
  const necesidad = corto(formData.get('necesidad'), 500);
  if (!Number.isInteger(id) || id <= 0) return { error: 'Lead no válido.' };
  if (!necesidad) return { error: 'Escribí qué necesita esta vez.' };
  if (!(await puedeVer(user, id))) return { error: NO_ESTA };
  let nuevo;
  try {
    const linea = await lineaDelForm(formData);
    if (!linea) return { error: 'Elegí la línea de negocio.' };
    if (!veEmbudo(user, linea)) return { error: OTRA_LINEA };
    nuevo = await enTransaccion(async (cx) => {
      const { rows: [l] } = await cx.query('SELECT account_id, conversation_id, contacto_id, origen, leido_hasta FROM hestia.leads WHERE id = $1 FOR UPDATE', [id]);
      if (!l) return null;
      const conv = l.origen === 'manual' ? 'manual-' + randomUUID() : l.conversation_id;
      await cx.query('SELECT pg_advisory_xact_lock(hashtext($1))', [`${l.account_id}/${conv}`]);
      // La charla puede estar en curso en un embudo que este usuario no ve: no se la saca a ese equipo.
      const ajena = await cx.query(
        `SELECT 1 FROM hestia.leads l WHERE l.account_id = $1 AND l.conversation_id = $2 AND l.vigente AND NOT ${sqlVe(3)}`,
        [l.account_id, conv, alcanceDe(user)]
      );
      if (ajena.rowCount) return 'ajena';
      await cx.query('UPDATE hestia.leads SET vigente = false WHERE account_id = $1 AND conversation_id = $2 AND vigente', [l.account_id, conv]);
      const r = await cx.query(
        `INSERT INTO hestia.leads (account_id, conversation_id, contacto_id, linea, origen, asignado_a, leido_hasta, desde_mensaje)
         VALUES ($1, $2, $3, $4, $5, $6, $7,
                 coalesce((SELECT max(id) FROM hestia.mensajes WHERE account_id = $1 AND conversation_id = $2), 0)) RETURNING id`,
        [l.account_id, conv, l.contacto_id, linea, l.origen, user.id, l.leido_hasta]
      );
      await cx.query('SELECT hestia.leads_reflejar($1)', [l.contacto_id]);
      await ponerDatos(cx, r.rows[0].id, [{ clave: 'necesidad', valor: necesidad }], user);
      await cx.query(
        `INSERT INTO hestia.lead_eventos (lead_id, tipo, a, detalle, autor, usuario_id)
         VALUES ($1, 'alta', 'nuevo', 'Otra oportunidad del mismo contacto', $2, $3)`,
        [r.rows[0].id, autorDe(user), user.id]
      );
      return r.rows[0].id;
    });
    if (!nuevo) return { error: 'Ese lead ya no existe.' };
    if (nuevo === 'ajena') return { error: 'Esta charla está en curso en otro embudo. Pedile a la agencia que cargue la oportunidad.' };
  } catch (err) {
    console.error('[panel] nueva oportunidad:', err.message);
    return { error: 'No se pudo crear la oportunidad.' };
  }
  refrescarLead(id);
  redirect(`/ventas/bandeja?lead=${nuevo}`);
}

// Asigna el lead a un usuario (0 o vacio = sin asignar) y deja constancia.
export async function asignarLead(prev, formData) {
  const user = await requireEquipo();
  const id = Number(formData.get('lead_id'));
  const a = Number(formData.get('asignado_a')) || null;
  if (!Number.isInteger(id) || id <= 0) return { error: 'Lead no válido.' };
  if (!(await puedeVer(user, id))) return { error: NO_ESTA };
  try {
    const r = await enTransaccion(async (cx) => {
      if (a) {
        const u = await cx.query(
          `SELECT 1 FROM hestia.usuarios WHERE id = $1 AND activo AND (rol = 'admin' OR embudos IS NULL
              OR (SELECT coalesce(l.linea = ANY (embudos), true) FROM hestia.leads l WHERE l.id = $2))`,
          [a, id]
        );
        if (!u.rows[0]) return { error: 'Ese usuario no está activo o no entra a este embudo.' };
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
  revalidatePath('/ventas/contactos', 'layout');
  return { ok: 'Asignado.' };
}

// ---- Bandeja ----

// Contesta desde el panel: manda por WhatsApp, guarda el mensaje con el usuario y calla
// al agente PAUSA_HORAS en esa charla (si ya estaba pausado por mas tiempo, lo respeta).
export async function enviarMensaje(leadId, texto) {
  const user = await requireEquipo();
  const lead = await leadDeCharla(user, leadId);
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
  const lead = await leadDeCharla(user, leadId);
  if (!lead) return { error: 'Esta charla no existe o fue cargada a mano.' };
  const h = horas == null ? null : Math.min(Math.max(parseInt(horas, 10) || PAUSA_HORAS, 1), 24 * 30);
  await ponerPausa(lead, h, 'manual', user);
  return { ok: true };
}

export async function retomarAgente(leadId) {
  const user = await requireEquipo();
  const lead = await leadDeCharla(user, leadId);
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
  if (!(await puedeVer(user, leadId))) return { error: NO_ESTA };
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
  revalidatePath('/ventas/contactos', 'layout');
  revalidatePath('/ventas/tareas');
  revalidatePath('/', 'layout');
  return { ok: 'Tarea agendada.', n: Date.now() };
}

// Marca una tarea como hecha (o la vuelve a abrir).
export async function completarTarea(tareaId, hecha = true) {
  const user = await requireEquipo();
  const id = Number(tareaId);
  if (!Number.isInteger(id) || id <= 0) return { error: 'Tarea no válida.' };
  const r = await pool.query(
    `UPDATE hestia.lead_tareas t SET hecha_en = CASE WHEN $2 THEN now() ELSE NULL END
       FROM hestia.leads l WHERE t.id = $1 AND l.id = t.lead_id AND ${sqlVe(3)}`,
    [id, Boolean(hecha), alcanceDe(user)]
  );
  if (!r.rowCount) return { error: 'Esa tarea ya no existe.' };
  revalidatePath('/ventas/bandeja');
  revalidatePath('/ventas/contactos', 'layout');
  revalidatePath('/ventas/tareas');
  revalidatePath('/', 'layout');
  return { ok: true };
}
