import { q } from './db';
import { sqlVe } from './acceso';
import { ETAPA_LABEL, LEADS_DE_PERSONA, paramsPersona, textoEvento } from './leads';

// Lo que necesita la ficha completa de un contacto: el historial de todas sus charlas y
// oportunidades en una sola lista, sus archivos y los contactos que podrían ser la misma persona.

const CONTACTO_CANAL = `CASE WHEN l.origen = 'manual' THEN 'manual' WHEN l.origen = 'instagram' THEN 'instagram' ELSE 'whatsapp' END`;

// ---- Contactos repetidos ----

const palabras = (nombre) =>
  String(nombre || '').normalize('NFD').replace(/\p{M}/gu, '').toLowerCase().split(/[^a-z]+/).filter(Boolean);
// "mdz" en "mendez": empieza igual y las letras aparecen en el mismo orden.
function abrevia(corta, larga) {
  if (corta.length < 2 || corta[0] !== larga[0]) return false;
  let i = 0;
  for (const c of larga) if (c === corta[i]) i++;
  return i === corta.length;
}

// Nombre y apellido parecidos. Un nombre suelto no alcanza: hay muchas Lauras.
export function nombresParecidos(a, b) {
  const [x, y] = [palabras(a), palabras(b)];
  if (!x.length || !y.length) return false;
  const [jx, jy] = [x.join(''), y.join('')];
  if (jx === jy) return jx.length >= 8 || x.length > 1;
  if (x.length < 2 || y.length < 2 || x[0] !== y[0] || x[0].length < 3) return false;
  const [ax, ay] = [x.at(-1), y.at(-1)];
  return abrevia(ax, ay) || abrevia(ay, ax);
}

// Otros contactos que podrían ser esta persona: mismo correo o nombre parecido. Si los dos
// tienen teléfono y es distinto, no se sugiere: al unirlos se dejaría de ver uno.
export async function parecidosA(lead) {
  const filas = await q(
    `SELECT DISTINCT ON (c.id) c.id AS contacto_id, l.id AS lead_id, ${CONTACTO_CANAL} AS canal,
            c.datos->>'nombre' AS nombre, lower(c.datos->>'email') AS email, lower(yo.datos->>'email') AS mi_email
       FROM hestia.contactos yo, hestia.contactos c JOIN hestia.leads l ON l.contacto_id = c.id
      WHERE yo.id = $1 AND c.id <> yo.id AND ${sqlVe(2)}
        AND (hestia.tel_clave(c.datos->>'telefono') IS NULL OR hestia.tel_clave(yo.datos->>'telefono') IS NULL)
        AND NOT EXISTS (SELECT 1 FROM hestia.contactos_repetidos r
                         WHERE r.decision = 'distintos' AND r.deshecho_en IS NULL
                           AND ((r.contacto_id = yo.id AND r.otro_id = c.id) OR (r.contacto_id = c.id AND r.otro_id = yo.id)))
      ORDER BY c.id, l.id DESC`,
    [lead.contacto_id, lead.alcance]
  );
  return filas
    .filter((f) => (f.email && f.email === f.mi_email) || nombresParecidos(f.nombre, lead.nombre))
    .slice(0, 3)
    .map(({ contacto_id, lead_id, canal, nombre }) => ({ contacto_id, lead_id, canal, nombre: nombre || 'Sin nombre' }));
}

// Los que ya se unieron a este contacto y se pueden volver a separar.
export async function unidosA(lead) {
  return q(
    `SELECT r.id, coalesce(o.datos->>'nombre', 'Sin nombre') AS nombre,
            (SELECT ${CONTACTO_CANAL} FROM hestia.leads l WHERE l.id = ANY(r.leads) ORDER BY l.id DESC LIMIT 1) AS canal
       FROM hestia.contactos_repetidos r JOIN hestia.contactos o ON o.id = r.otro_id
      WHERE r.contacto_id = $1 AND r.decision = 'unidos' AND r.deshecho_en IS NULL
        AND EXISTS (SELECT 1 FROM hestia.leads l WHERE l.id = ANY(r.leads) AND ${sqlVe(2)}) ORDER BY r.id`,
    [lead.contacto_id, lead.alcance]
  );
}

// ---- Archivos ----

export async function archivosDePersona(lead) {
  return q(
    `SELECT m.id, m.ts, m.direccion, m.media_tipo, m.media_nombre, m.envio_tipo, m.envio_detalle
       FROM hestia.mensajes m
      WHERE (m.account_id, m.conversation_id) IN (SELECT account_id, conversation_id FROM hestia.leads WHERE id IN (${LEADS_DE_PERSONA}))
        AND m.media_id <> '' AND m.media_tipo IN ('image', 'video', 'document')
      ORDER BY m.ts DESC, m.id DESC LIMIT 200`,
    paramsPersona(lead)
  );
}

// ---- Historial ----

const MAX_HISTORIAL = 200;
const quien = (autor) => (autor === 'agente' ? 'El agente' : autor || 'El equipo');
const ICONO_EVENTO = { asignado: 'responsable', linea: 'etiqueta', union: 'contactos', archivo: 'presupuesto' };

// Todo lo que pasó, de lo más nuevo a lo más viejo: charlas, archivos, notas, tareas hechas y
// cambios. La tarea pendiente no va: ya es el próximo paso. Cada renglón: { id, ts, icono, texto, detalle?, enlace? }. Los avisos del sistema y lo que
// anota la IA no van.
export async function historialDe(lead, nombres) {
  const p = paramsPersona(lead);
  const [eventos, notas, tareas, recibidos, leads] = await Promise.all([
    q(
      `SELECT id, lead_id, tipo, de, a, detalle, autor, ts FROM hestia.lead_eventos
        WHERE tipo NOT IN ('alerta', 'capi', 'dato', 'nota', 'alta', 'tarea', 'contacto_link') AND NOT (tipo = 'linea' AND autor = 'sistema')
          AND lead_id IN (${LEADS_DE_PERSONA}) ORDER BY ts DESC, id DESC LIMIT ${MAX_HISTORIAL}`, p),
    q(`SELECT id, autor, texto, ts FROM hestia.lead_notas WHERE lead_id IN (${LEADS_DE_PERSONA}) ORDER BY ts DESC LIMIT ${MAX_HISTORIAL}`, p),
    q(`SELECT id, texto, hecha_en AS ts FROM hestia.lead_tareas WHERE hecha_en IS NOT NULL AND lead_id IN (${LEADS_DE_PERSONA}) ORDER BY hecha_en DESC LIMIT ${MAX_HISTORIAL}`, p),
    // Lo que mandó por el chat, junto por día: diez fotos seguidas son un solo renglón.
    q(
      `SELECT max(m.id)::text AS id, max(m.ts) AS ts, count(*)::int AS n,
              (array_agg(m.media_nombre ORDER BY m.id DESC))[1] AS nombre, (array_agg(m.media_tipo ORDER BY m.id DESC))[1] AS tipo
         FROM hestia.mensajes m
        WHERE (m.account_id, m.conversation_id) IN (SELECT account_id, conversation_id FROM hestia.leads WHERE id IN (${LEADS_DE_PERSONA}))
          AND m.direccion = 'entrante' AND m.media_id <> '' AND m.media_tipo IN ('image', 'video', 'document')
        GROUP BY m.account_id, m.conversation_id, (m.ts AT TIME ZONE 'America/Argentina/Buenos_Aires')::date
        ORDER BY 2 DESC LIMIT ${MAX_HISTORIAL}`, p),
    q(
      `SELECT l.id, l.creado_en AS ts, ${CONTACTO_CANAL} AS canal, l.datos->>'necesidad' AS necesidad,
              (SELECT e.autor FROM hestia.lead_eventos e WHERE e.lead_id = l.id AND e.tipo = 'alta' ORDER BY e.id LIMIT 1) AS autor,
              row_number() OVER (PARTITION BY l.account_id, l.conversation_id ORDER BY l.id) = 1 AS primera
         FROM hestia.leads l WHERE l.id IN (${LEADS_DE_PERSONA})`, p),
  ]);

  const uno = { image: 'una foto', video: 'un video', document: 'un archivo' };
  const filas = [
    ...eventos.map((e) => ({
      id: `e${e.id}`, ts: e.ts, icono: e.tipo === 'etapa' ? e.a : ICONO_EVENTO[e.tipo] || 'historial',
      texto: e.tipo === 'etapa'
        ? `${quien(e.autor)} pasó el contacto a ${ETAPA_LABEL[e.a] || e.a}`
        : e.tipo === 'archivo' ? `${quien(e.autor)} ${textoEvento(e, nombres).replace(/^Mandó/, 'mandó')}` : textoEvento(e, nombres),
      detalle: e.tipo === 'etapa' ? e.detalle : null,
    })),
    ...notas.map((n) => ({ id: `n${n.id}`, ts: n.ts, icono: 'notas', texto: `Nota de ${n.autor || 'el equipo'}`, detalle: n.texto })),
    ...tareas.map((t) => ({ id: `t${t.id}`, ts: t.ts, icono: 'listo', texto: `Tarea hecha: ${t.texto}` })),
    ...recibidos.map((r) => ({
      id: `m${r.id}`, ts: r.ts, icono: 'adjuntar',
      texto: r.n > 1 ? `El contacto mandó ${r.n} archivos` : `El contacto mandó ${uno[r.tipo]}${r.tipo === 'document' && r.nombre ? `: ${r.nombre}` : ''}`,
      enlace: r.n > 1 ? null : { href: `/api/media/${r.id}`, texto: 'Abrir', afuera: true },
    })),
    ...leads.map((l) => (l.canal === 'manual'
      ? { id: `l${l.id}`, ts: l.ts, icono: 'manual', texto: `${quien(l.autor)} cargó el contacto a mano`, detalle: l.necesidad }
      : {
        id: `l${l.id}`, ts: l.ts, icono: l.canal, detalle: l.necesidad,
        texto: l.primera ? `Escribió por ${l.canal === 'instagram' ? 'Instagram' : 'WhatsApp'}` : 'Se abrió otra oportunidad',
        enlace: { href: `/ventas/bandeja?lead=${l.id}`, texto: 'Leer la charla' },
      })),
  ];
  return filas.sort((a, b) => new Date(b.ts) - new Date(a.ts)).slice(0, MAX_HISTORIAL);
}

// Todas sus oportunidades, la más nueva primero.
export async function oportunidadesDe(lead) {
  return q(
    `SELECT l.id, l.etapa, l.linea, l.monto, l.datos->>'necesidad' AS necesidad, l.creado_en, coalesce(u.nombre, u.email) AS responsable
       FROM hestia.leads l LEFT JOIN hestia.usuarios u ON u.id = l.asignado_a
      WHERE l.id IN (${LEADS_DE_PERSONA}) ORDER BY l.creado_en DESC, l.id DESC`,
    paramsPersona(lead)
  );
}
