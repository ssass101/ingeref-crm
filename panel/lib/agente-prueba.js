// Chat de prueba de Administración > Agente. Para que conteste igual que en vivo, usa las
// mismas funciones de la base que n8n (agente_entrada, agente_contexto, agente_salida): repite
// la charla en una cuenta inventada, dentro de una transacción que SIEMPRE se deshace. No
// queda ningún contacto, no corre ningún aviso y no se le manda nada a Meta.

import { randomUUID } from 'node:crypto';
import Anthropic from '@anthropic-ai/sdk';
import { pool } from './db';
import { datosDeLead } from './embudos';

export const pruebaActiva = () => Boolean(process.env.ANTHROPIC_API_KEY);

const TELEFONO = '5490000000000';

// Igual que "Procesar respuesta" en n8n/generar.py: si cambia uno, cambiar el otro.
export function leerRespuesta(crudo) {
  let marca = '';
  const linea = (crudo.match(/\[\[LINEA:\s*([a-z0-9_]+)\s*\]\]/i)?.[1] || '').toLowerCase();
  const datos = {};
  for (const d of crudo.matchAll(/\[\[DATOS:\s*(\{[\s\S]*?\})\s*\]\]/g)) {
    try { Object.assign(datos, JSON.parse(d[1])); } catch { /* JSON roto: se ignora */ }
  }
  if (/\[\[BOT\]\]/i.test(crudo)) marca = 'bot';
  else if (/\[\[CORTE_INSULTO\]\]/i.test(crudo)) marca = 'corte_insulto';
  else if (/\[\[CORTE_NO_CLIENTE\]\]/i.test(crudo)) marca = 'corte_no_cliente';
  else if (/\[\[PERDIDO\]\]/i.test(crudo)) marca = 'perdido';
  else if (/\[\[CALIFICADO\]\]/i.test(crudo)) marca = 'calificado';
  let texto = crudo.replace(/\[\[[\s\S]*?\]\]/g, '').replace(/\[\[[A-Z_]*(\]|:[\s\S]*)?$|\[$/, '').replace(/\n{3,}/g, '\n\n').trim();
  if (marca === 'bot') texto = '';
  else if (!texto) texto = 'Gracias por escribirnos. En breve te respondemos por acá.';
  return { texto, marca, linea, datos };
}

// Repite la charla con los ajustes de la pantalla y devuelve lo que lea `leer`.
async function simular(perfil, ajustes, mensajes, leer) {
  const cx = await pool.connect();
  let roto;
  try {
    await cx.query('BEGIN');
    await cx.query("SET LOCAL statement_timeout = '10s'");
    await cx.query("SET LOCAL lock_timeout = '3s'");
    const r = await cx.query(
      `UPDATE hestia.perfiles SET estilo = $2::jsonb, informacion = $3, respuestas_fijas = $4, temas_no_tratar = $5, system_prompt = $6
        WHERE perfil = $1`,
      [perfil, JSON.stringify(ajustes.estilo), ajustes.informacion, ajustes.respuestas_fijas, ajustes.temas_no_tratar, ajustes.system_prompt]
    );
    if (!r.rowCount) return null;
    const cuenta = `prueba-${randomUUID()}`;
    await cx.query("INSERT INTO hestia.cuentas (account_id, canal, perfil, nombre) VALUES ($1, 'whatsapp', $2, 'Prueba')", [cuenta, perfil]);
    for (const m of mensajes) {
      if (m.rol === 'cliente') {
        await cx.query("SELECT hestia.agente_entrada($1, $2, $3, '', $2, '', 'whatsapp', NULL, NULL, NULL)", [cuenta, TELEFONO, m.texto]);
      } else {
        await cx.query("SELECT hestia.agente_salida($1, $2, $3, '', 'whatsapp', $4, $5, $6::jsonb)",
          [cuenta, TELEFONO, m.texto, m.marca, m.linea, JSON.stringify(m.datos)]);
      }
    }
    return await leer(cx, cuenta);
  } finally {
    // Nunca COMMIT. Si ni el ROLLBACK anda, se cierra la conexión y Postgres deshace todo.
    await cx.query('ROLLBACK').catch((err) => { roto = err; });
    cx.release(roto);
  }
}

async function contexto(cx, cuenta) {
  const { rows } = await cx.query('SELECT hestia.agente_contexto($1, $2) AS c', [cuenta, TELEFONO]);
  return rows[0].c;
}

async function ficha(cx, cuenta) {
  const { rows: [lead] } = await cx.query(
    `SELECT l.id, l.etapa, l.ficha, e.nombre AS linea FROM hestia.leads l LEFT JOIN hestia.embudos e ON e.id = l.linea
      WHERE l.account_id = $1 AND l.vigente`,
    [cuenta]
  );
  const datos = await datosDeLead(lead.id, async (sql, params) => (await cx.query(sql, params)).rows);
  return {
    etapa: lead.etapa,
    linea: lead.linea,
    datos: [
      ...datos.filter((d) => (d.valor || d.rechazado) && d.fuente?.por !== 'canal')
        .map((d) => ({ nombre: d.nombre, valor: d.valor || 'No lo quiso dar' })),
      ...Object.entries(lead.ficha || {}).map(([k, v]) => ({ nombre: k.replace(/_/g, ' '), valor: String(v) })),
    ],
  };
}

let cliente;

// mensajes: la charla entera; el último es del cliente. Devuelve la respuesta (con sus marcas,
// para repetirla en el próximo mensaje) y lo que el CRM habría anotado.
export async function probarAgente(perfil, ajustes, mensajes) {
  const c = await simular(perfil, ajustes, mensajes, contexto);
  if (!c) return null;
  cliente ??= new Anthropic();
  // Mismo pedido que el nodo "Claude" de n8n.
  const r = await cliente.messages.create({
    model: process.env.ANTHROPIC_MODEL || 'claude-sonnet-5-5',
    max_tokens: 4000,
    system: [{ type: 'text', text: c.system, cache_control: { type: 'ephemeral' } }, { type: 'text', text: c.estado }],
    messages: c.mensajes,
  }, { timeout: 60000, maxRetries: 1 });
  const crudo = r.content.filter((b) => b.type === 'text').map((b) => b.text).join('\n').trim();
  const respuesta = { rol: 'agente', ...leerRespuesta(crudo) };
  // Con [[BOT]] el CRM no anota nada: la ficha queda como estaba.
  const anotado = await simular(perfil, ajustes, respuesta.marca === 'bot' ? mensajes : [...mensajes, respuesta], ficha);
  return { respuesta, ficha: anotado };
}
