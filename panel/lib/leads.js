import { q } from './db';
import { alcanceDe, sqlUsuarioVe, sqlVe } from './acceso';

// Etapas del embudo, en orden. `key` es lo que se guarda en la base.
export const ETAPAS = [
  { key: 'nuevo', label: 'Nuevo' },
  { key: 'calificado', label: 'Calificado' },
  { key: 'visita', label: 'Visita o reunión' },
  { key: 'presupuesto', label: 'Presupuesto enviado' },
  { key: 'ganado', label: 'Ganado' },
  { key: 'perdido', label: 'Perdido' },
];

// Filtros comunes de bandeja y tablero: linea ('' = todas) y asignado ('' = todos,
// 'yo' = el usuario actual, 'nadie' = sin asignar, o el id de un usuario).
function filtroAsignado(asignado, userId) {
  if (asignado === 'yo') return Number(userId) || -1;
  if (asignado === 'nadie') return 0;
  const n = Number(asignado);
  return Number.isInteger(n) && n > 0 ? n : null;
}
const SQL_FILTROS = (pl, pa, pv) =>
  `${sqlVe(pv)}
   AND ($${pl}::text = '' OR l.linea = $${pl}::text)
   AND ($${pa}::int IS NULL OR ($${pa}::int = 0 AND l.asignado_a IS NULL) OR l.asignado_a = $${pa}::int)`;

// Usuarios activos. Con un lead, solo los que pueden ver su embudo, más el que ya lo tiene.
export async function usuariosAsignables(lead = null) {
  return q(
    `SELECT id, coalesce(nombre, email) AS nombre FROM hestia.usuarios
      WHERE (activo AND ${sqlUsuarioVe(1)}) OR id = $2 ORDER BY 2`,
    [lead?.linea ?? null, lead?.asignado_a ?? null]
  );
}
export const ETAPA_LABEL = Object.fromEntries(ETAPAS.map((e) => [e.key, e.label]));
export const esEtapa = (v) => ETAPAS.some((e) => e.key === v);

// Un lead se marca "quieto" si no hubo mensajes ni cambios en este tiempo.
export const QUIETO_HORAS = 48;
// Los Nuevos sin movimiento en estos dias se esconden del tablero (siguen en la base).
export const NUEVOS_VISIBLES_DIAS = 7;

// Tablero: todos los leads con su ultimo mensaje. El volumen es chico (decenas o cientos),
// asi que se trae todo en una consulta y se agrupa por etapa en la pagina.
export async function listarLeads({ verNuevosViejos = false, linea = '', asignado = '', user }) {
  return q(
    `SELECT l.id, l.account_id, l.conversation_id, l.telefono, l.nombre, l.empresa,
            l.linea, l.asignado_a, coalesce(ua.nombre, ua.email) AS asignado_nombre,
            l.etapa, l.etapa_desde, l.motivo_perdida, l.creado_en, l.actualizado_en,
            um.ts AS ultimo_ts, um.texto AS ultimo_texto, um.direccion AS ultima_direccion,
            co.source_type AS origen_tipo, ma.campana AS origen_campana,
            greatest(l.actualizado_en, l.etapa_desde, coalesce(um.ts, l.creado_en)) AS actividad
       FROM hestia.leads l
       LEFT JOIN LATERAL (
              SELECT m.ts, ${sqlTexto('m')} AS texto, m.direccion
                FROM hestia.mensajes m
               WHERE m.account_id = l.account_id AND m.conversation_id = l.conversation_id
               ORDER BY m.ts DESC, m.id DESC
               LIMIT 1) um ON true
       LEFT JOIN hestia.conversacion_origen co
              ON co.account_id = l.account_id AND co.conversation_id = l.conversation_id
       LEFT JOIN hestia.meta_anuncios ma ON ma.ad_id = co.source_id
       LEFT JOIN hestia.usuarios ua ON ua.id = l.asignado_a
      WHERE ($1
             OR l.etapa <> 'nuevo'
             OR greatest(l.actualizado_en, coalesce(um.ts, l.creado_en)) > now() - ($2 || ' days')::interval)
        AND ${SQL_FILTROS(3, 4, 5)}
      ORDER BY actividad DESC`,
    [Boolean(verNuevosViejos), String(NUEVOS_VISIBLES_DIAS), String(linea || ''), filtroAsignado(asignado, user.id), alcanceDe(user)]
  );
}

export async function contarNuevosViejos(user) {
  const [r] = await q(
    `SELECT count(*)::int AS n
       FROM hestia.leads l
      WHERE l.etapa = 'nuevo'
        AND greatest(l.actualizado_en,
                     coalesce((SELECT max(m.ts) FROM hestia.mensajes m
                                WHERE m.account_id = l.account_id
                                  AND m.conversation_id = l.conversation_id), l.creado_en))
            <= now() - ($1 || ' days')::interval
        AND ${sqlVe(2)}`,
    [String(NUEVOS_VISIBLES_DIAS), alcanceDe(user)]
  );
  return r?.n ?? 0;
}

// null si no existe o si ese usuario no puede verlo. El lead lleva el alcance de quien lo pidió:
// lo usan las consultas que juntan otras oportunidades de la misma persona.
export async function leadDe(user, id) {
  const alcance = alcanceDe(user);
  const n = Number(id);
  if (!Number.isInteger(n) || n <= 0) return null;
  const rows = await q(
    `SELECT l.*, coalesce(ua.nombre, ua.email) AS asignado_nombre, cu.canal, cu.perfil,
            co.source_type AS origen_tipo, co.headline AS origen_headline,
            co.source_url AS origen_url, co.created_at AS origen_ts, co.source_id AS origen_ad_id,
            co.body AS origen_texto, co.media_type AS origen_media,
            ma.campana AS origen_campana, ma.conjunto AS origen_conjunto, ma.anuncio AS origen_anuncio,
            ma.error AS origen_error
       FROM hestia.leads l
       LEFT JOIN hestia.conversacion_origen co
              ON co.account_id = l.account_id AND co.conversation_id = l.conversation_id
       LEFT JOIN hestia.meta_anuncios ma ON ma.ad_id = co.source_id
       LEFT JOIN hestia.usuarios ua ON ua.id = l.asignado_a
       LEFT JOIN hestia.cuentas cu ON cu.account_id = l.account_id
      WHERE l.id = $1 AND ${sqlVe(2)}`,
    [n, alcance]
  );
  return rows[0] ? { ...rows[0], alcance } : null;
}

export async function mensajesDeLead(lead) {
  return q(
    `SELECT id, ts, direccion, texto
       FROM hestia.mensajes
      WHERE account_id = $1 AND conversation_id = $2
      ORDER BY ts ASC, id ASC`,
    [lead.account_id, lead.conversation_id]
  );
}

export async function notasDe(leadId) {
  return q('SELECT id, autor, texto, ts FROM hestia.lead_notas WHERE lead_id = $1 ORDER BY ts DESC, id DESC', [leadId]);
}

export async function eventosDe(leadId) {
  return q(
    'SELECT id, tipo, de, a, detalle, autor, ts FROM hestia.lead_eventos WHERE lead_id = $1 ORDER BY ts DESC, id DESC LIMIT 100',
    [leadId]
  );
}

// ---- Bandeja ----
// Lo que se lee de un mensaje en las listas: su texto o, si es un archivo solo, qué es.
const sqlTexto = (m) => `coalesce(${m}.texto, CASE ${m}.media_tipo WHEN 'image' THEN 'Foto' WHEN 'video' THEN 'Video'
  WHEN 'audio' THEN 'Audio' WHEN 'sticker' THEN 'Sticker' WHEN 'document' THEN coalesce(${m}.media_nombre, 'Documento') END)`;

// WhatsApp deja escribir libre solo dentro de las 24 h desde el ultimo mensaje del cliente.
export const VENTANA_HORAS = 24;
// Al contestar a mano desde el panel, el agente se calla este tiempo en esa charla.
export const PAUSA_HORAS = 12;

// Charlas de WhatsApp e Instagram (los leads cargados a mano no tienen), con su ultimo
// mensaje y cuantos mensajes del cliente hay sin leer.
// canal: 'whatsapp' o 'instagram' (todas las cuentas de ese canal) o el id de una cuenta.
export async function listarBandeja({ linea = '', asignado = '', canal = '', user }) {
  return q(
    `SELECT l.id, l.account_id, l.nombre, l.telefono, l.empresa, l.etapa, l.linea, l.origen AS canal,
            coalesce(ua.nombre, ua.email) AS asignado_nombre,
            um.ts AS ultimo_ts, um.texto AS ultimo_texto, um.direccion AS ultima_direccion,
            (SELECT count(*)::int FROM hestia.mensajes m
              WHERE m.account_id = l.account_id AND m.conversation_id = l.conversation_id
                AND m.direccion = 'entrante'
                AND m.ts > coalesce(l.leido_hasta, '-infinity'::timestamptz)) AS sin_leer
       FROM hestia.leads l
       JOIN LATERAL (
              SELECT m.ts, ${sqlTexto('m')} AS texto, m.direccion
                FROM hestia.mensajes m
               WHERE m.account_id = l.account_id AND m.conversation_id = l.conversation_id
               ORDER BY m.ts DESC, m.id DESC
               LIMIT 1) um ON true
       LEFT JOIN hestia.usuarios ua ON ua.id = l.asignado_a
      WHERE l.origen <> 'manual' AND l.vigente
        AND ${SQL_FILTROS(1, 2, 4)}
        AND ($3::text = '' OR l.origen = $3::text OR l.account_id::text = $3::text)
      ORDER BY um.ts DESC
      LIMIT 300`,
    [String(linea || ''), filtroAsignado(asignado, user.id), String(canal || '').slice(0, 40), alcanceDe(user)]
  );
}

// Mensajes de la charla, con quien los mando. despuesDe: solo los mas nuevos (polling).
export async function chatDe(lead, despuesDe = 0) {
  return q(
    `SELECT m.id, m.ts, m.direccion, m.texto, m.media_tipo, m.media_id, m.media_mime, m.media_nombre,
            m.envio_tipo, m.envio_detalle, coalesce(u.nombre, u.email) AS usuario
       FROM hestia.mensajes m
       LEFT JOIN hestia.usuarios u ON u.id = m.usuario_id
      WHERE m.account_id = $1 AND m.conversation_id = $2 AND m.id > $3
      ORDER BY m.ts ASC, m.id ASC`,
    [lead.account_id, lead.conversation_id, Number(despuesDe) || 0]
  );
}

// Archivos de la charla, recibidos y mandados (sin audios ni stickers), del mas nuevo al mas viejo.
export async function archivosDe(lead) {
  return q(
    `SELECT m.id, m.ts, m.direccion, m.media_tipo, m.media_nombre, m.envio_tipo, m.envio_detalle, coalesce(u.nombre, u.email) AS usuario
       FROM hestia.mensajes m
       LEFT JOIN hestia.usuarios u ON u.id = m.usuario_id
      WHERE m.account_id = $1 AND m.conversation_id = $2 AND m.media_id <> ''
        AND m.media_tipo IN ('image', 'video', 'document')
      ORDER BY m.ts DESC, m.id DESC LIMIT 100`,
    [lead.account_id, lead.conversation_id]
  );
}

// Pausa del agente y ventana de 24 h de esta charla.
export async function estadoCharla(lead) {
  const [r] = await q(
    `SELECT (SELECT hasta FROM hestia.conversacion_pausa
              WHERE account_id = $1 AND conversation_id = $2 AND hasta > now()) AS pausa_hasta,
            (SELECT motivo FROM hestia.conversacion_pausa
              WHERE account_id = $1 AND conversation_id = $2 AND hasta > now()) AS pausa_motivo,
            (SELECT max(ts) FROM hestia.mensajes
              WHERE account_id = $1 AND conversation_id = $2 AND direccion = 'entrante') AS ultimo_entrante`,
    [lead.account_id, lead.conversation_id]
  );
  const ultimo = r?.ultimo_entrante ? new Date(r.ultimo_entrante) : null;
  const cierra = ultimo ? new Date(ultimo.getTime() + VENTANA_HORAS * 3600e3) : null;
  const hasta = r?.pausa_hasta ? new Date(r.pausa_hasta) : null;
  return {
    pausaHasta: hasta && Number.isFinite(hasta.getTime()) ? hasta.toISOString() : null,
    pausaIndefinida: Boolean(r?.pausa_hasta) && !(hasta && Number.isFinite(hasta.getTime())),
    // 'insulto' | 'no es cliente' si el agente corto la charla; null si no.
    corte: /^corte: /.test(r?.pausa_motivo || '') ? r.pausa_motivo.slice(7) : null,
    ventanaAbierta: Boolean(cierra && cierra > new Date()),
    ventanaCierra: cierra ? cierra.toISOString() : null,
  };
}

// ---- Contactos ----
// Una fila por persona: las oportunidades del mismo contacto, o de contactos con el mismo
// telefono (ultimos 10 digitos), se juntan y se muestra la mas reciente.
const HOY_AR = "(now() AT TIME ZONE 'America/Argentina/Buenos_Aires')::date";

export async function listarContactos({ q: texto = '', etapa = '', origen = '', campana = '', linea = '', dato = '', user }) {
  // dato: "clave:opcion" de un campo de tipo lista.
  const [campo, ...resto] = String(dato || '').split(':');
  const busca = String(texto || '').trim().slice(0, 80);
  return q(
    `WITH base AS (
       SELECT l.*, coalesce(hestia.tel_clave(l.telefono), 'contacto-' || l.contacto_id) AS clave,
              coalesce(em.datos, '{}') || ct.datos || l.datos AS todo,
              co.source_type AS origen_tipo,
              ma.campana, ma.conjunto, ma.anuncio, co.source_id AS ad_id,
              (SELECT max(m.ts) FROM hestia.mensajes m
                WHERE m.account_id = l.account_id AND m.conversation_id = l.conversation_id) AS ultimo_ts
         FROM hestia.leads l
         JOIN hestia.contactos ct ON ct.id = l.contacto_id
         LEFT JOIN hestia.empresas em ON em.id = ct.empresa_id
         LEFT JOIN hestia.conversacion_origen co
                ON co.account_id = l.account_id AND co.conversation_id = l.conversation_id
         LEFT JOIN hestia.meta_anuncios ma ON ma.ad_id = co.source_id
        WHERE ${sqlVe(8)}
     ), agrupado AS (
       SELECT DISTINCT ON (clave) clave, id, nombre, telefono, empresa, ciudad, etapa, origen, linea,
              origen_tipo, campana, conjunto, anuncio, ad_id, creado_en, todo,
              bool_or($6 <> '' AND todo->>$6 = $7) OVER (PARTITION BY clave) AS con_valor,
              coalesce(ultimo_ts, creado_en) AS ultimo_contacto,
              count(*) OVER (PARTITION BY clave) AS oportunidades,
              -- datos de cualquier charla de la misma persona, por si el mas nuevo no los tiene
              max(nombre) OVER (PARTITION BY clave) AS nombre_alt,
              max(empresa) OVER (PARTITION BY clave) AS empresa_alt
         FROM base
        ORDER BY clave, greatest(actualizado_en, coalesce(ultimo_ts, creado_en)) DESC
     )
     SELECT a.id, coalesce(a.nombre, a.nombre_alt) AS nombre, a.telefono,
            coalesce(a.empresa, a.empresa_alt) AS empresa, a.ciudad, a.etapa, a.origen, a.linea,
            a.origen_tipo, a.campana, a.conjunto, a.anuncio, a.ad_id,
            a.creado_en, a.ultimo_contacto, a.oportunidades::int, a.todo AS datos,
            (SELECT count(*)::int FROM hestia.lead_tareas t
              JOIN hestia.leads l2 ON l2.id = t.lead_id
             WHERE t.hecha_en IS NULL AND ${sqlVe(8, 'l2')}
               AND coalesce(hestia.tel_clave(l2.telefono), 'contacto-' || l2.contacto_id) = a.clave) AS tareas
       FROM agrupado a
      WHERE ($1 = '' OR concat_ws(' ', a.nombre, a.nombre_alt, a.telefono, a.empresa, a.empresa_alt, a.ciudad) ILIKE '%' || $1 || '%'
                     OR regexp_replace(coalesce(a.telefono, ''), '\\D', '', 'g') LIKE '%' || nullif(regexp_replace($1, '\\D', '', 'g'), '') || '%')
        AND ($2 = '' OR a.etapa = $2)
        AND ($5 = '' OR a.linea = $5)
        AND ($6 = '' OR a.con_valor)
        AND ($3 = '' OR ($3 = 'anuncio' AND a.origen_tipo = 'ad')
                     OR ($3 = 'organico' AND a.origen_tipo IS NOT NULL AND a.origen_tipo <> 'ad')
                     OR ($3 = 'manual' AND a.origen = 'manual'))
        AND ($4 = '' OR a.campana = $4)
      ORDER BY a.ultimo_contacto DESC
      LIMIT 2000`,
    [busca, esEtapa(etapa) ? etapa : '', ['anuncio', 'organico', 'manual'].includes(origen) ? origen : '',
     String(campana || '').slice(0, 200), String(linea || ''), campo, resto.join(':'), alcanceDe(user)]
  );
}

// ---- Origen por campaña ----
// Nombres de campaña conocidos, para el filtro de Contactos.
export async function campanasConLeads(user) {
  const filas = await q(
    `SELECT DISTINCT ma.campana
       FROM hestia.leads l
       JOIN hestia.conversacion_origen co
         ON co.account_id = l.account_id AND co.conversation_id = l.conversation_id
       JOIN hestia.meta_anuncios ma ON ma.ad_id = co.source_id
      WHERE ma.campana IS NOT NULL AND ${sqlVe(1)}
      ORDER BY 1`,
    [alcanceDe(user)]
  );
  return filas.map((f) => f.campana);
}

// Cuantos leads trajo cada campaña y hasta donde llegaron en el embudo. Cuenta un lead
// como "llego a" una etapa si esta en ella o paso por ella (historial), asi un lead que
// fue Demo y despues se perdio sigue contando como Demo. Los leads de anuncio sin nombre
// de campaña (falta el token de Meta o Meta no lo devolvio) van en "Anuncio sin nombre".
export async function resumenPorCampana({ dias = 90, user }) {
  return q(
    `WITH base AS (
       SELECT l.id, l.etapa,
              CASE WHEN l.origen = 'manual' THEN 'A mano'
                   WHEN co.source_type = 'ad' THEN coalesce(ma.campana, 'Anuncio sin nombre')
                   WHEN co.source_type IS NOT NULL THEN 'Orgánico'
                   ELSE 'Sin dato de origen' END AS campana,
              (co.source_type = 'ad') AS es_anuncio,
              ARRAY(SELECT DISTINCT e.a FROM hestia.lead_eventos e
                     WHERE e.lead_id = l.id AND e.tipo IN ('alta', 'etapa') AND e.a IS NOT NULL) || l.etapa AS paso
         FROM hestia.leads l
         LEFT JOIN hestia.conversacion_origen co
                ON co.account_id = l.account_id AND co.conversation_id = l.conversation_id
         LEFT JOIN hestia.meta_anuncios ma ON ma.ad_id = co.source_id
        WHERE l.creado_en > now() - ($1 || ' days')::interval AND ${sqlVe(2)}
     )
     SELECT campana, bool_or(coalesce(es_anuncio, false)) AS es_anuncio,
            count(*)::int AS leads,
            count(*) FILTER (WHERE paso && ARRAY['calificado','visita','presupuesto','ganado'])::int AS calificados,
            count(*) FILTER (WHERE paso && ARRAY['visita','presupuesto','ganado'])::int AS visitas,
            count(*) FILTER (WHERE paso && ARRAY['presupuesto','ganado'])::int AS presupuestos,
            count(*) FILTER (WHERE paso && ARRAY['ganado'])::int AS ganados
       FROM base
      GROUP BY campana
      ORDER BY bool_or(coalesce(es_anuncio, false)) DESC, count(*) DESC`,
    [String(dias), alcanceDe(user)]
  );
}

// Otras oportunidades de la misma persona (mismo contacto o mismo telefono), de los embudos que ve el usuario.
export async function otrasOportunidades(lead) {
  return q(
    `SELECT id, etapa, linea, datos->>'necesidad' AS necesidad, creado_en FROM hestia.leads
      WHERE id <> $1 AND id IN (${LEADS_DE_PERSONA})
      ORDER BY creado_en DESC`,
    paramsPersona(lead)
  );
}

// Los demas contactos de la misma empresa, con su oportunidad mas reciente.
export async function colegasDe(lead) {
  return q(
    `SELECT DISTINCT ON (c.id) l.id, coalesce(l.nombre, l.telefono, 'Sin nombre') AS nombre, l.cargo
       FROM hestia.contactos yo
       JOIN hestia.contactos c ON c.empresa_id = yo.empresa_id AND c.id <> yo.id
       JOIN hestia.leads l ON l.contacto_id = c.id
      WHERE yo.id = $1 AND ${sqlVe(2)} ORDER BY c.id, l.id DESC LIMIT 20`,
    [lead.contacto_id, lead.alcance]
  );
}

// Un renglón del historial en palabras. nombres: { id: nombre } de los embudos.
export function textoEvento(e, nombres) {
  if (e.tipo === 'alta') return `Entró como ${ETAPA_LABEL[e.a] || e.a}${e.detalle ? ` (${e.detalle})` : ''}`;
  if (e.tipo === 'etapa') {
    const base = `${ETAPA_LABEL[e.de] || e.de || '—'} → ${ETAPA_LABEL[e.a] || e.a}`;
    return e.detalle ? `${base} (${e.detalle})` : base;
  }
  if (e.tipo === 'nota') return 'Nota agregada';
  if (e.tipo === 'linea') return `Línea de negocio: ${nombres[e.a] || e.a || 'sin definir'}`;
  return e.detalle || e.tipo;
}

// Las oportunidades de una persona (mismo contacto o mismo teléfono) que puede ver quien pidió el
// lead con leadDe.
export const LEADS_DE_PERSONA = `SELECT lp.id FROM hestia.leads lp
  WHERE (lp.id = $1 OR lp.contacto_id = $3 OR hestia.tel_clave(lp.telefono) = hestia.tel_clave($2)) AND ${sqlVe(4, 'lp')}`;
export const paramsPersona = (lead) => {
  if (lead.alcance === undefined) throw new Error('El lead tiene que venir de leadDe');
  return [lead.id, lead.telefono, lead.contacto_id, lead.alcance];
};

// Lo que sigue y lo último que pasó con una persona, juntando todas sus oportunidades (mismo
// contacto o mismo teléfono). Deja afuera lo que anota el sistema: avisos, Meta y datos de la IA.
export async function resumenDePersona(lead) {
  const suyas = LEADS_DE_PERSONA;
  const params = paramsPersona(lead);
  const [tareas, eventos] = await Promise.all([
    q(
      `SELECT id, texto, to_char(vence, 'DD/MM') AS dia, to_char(vence, 'YYYY-MM-DD') AS vence,
              (SELECT coalesce(u.nombre, u.email) FROM hestia.leads l JOIN hestia.usuarios u ON u.id = l.asignado_a WHERE l.id = lead_id) AS responsable, (vence < ${HOY_AR}) AS vencida, (vence = ${HOY_AR}) AS hoy,
              count(*) OVER ()::int AS pendientes
         FROM hestia.lead_tareas WHERE hecha_en IS NULL AND lead_id IN (${suyas})
        ORDER BY vence, id LIMIT 1`,
      params
    ),
    q(
      `SELECT id, tipo, de, a, detalle, autor, ts FROM hestia.lead_eventos
        WHERE tipo NOT IN ('alerta', 'capi', 'dato') AND lead_id IN (${suyas})
        ORDER BY ts DESC, id DESC LIMIT 3`,
      params
    ),
  ]);
  return { tarea: tareas[0] ?? null, eventos };
}

// ---- Tareas ----
export async function tareasDe(leadId) {
  return q(
    `SELECT id, texto, to_char(vence, 'YYYY-MM-DD') AS vence, hecha_en, autor, (vence < ${HOY_AR}) AS vencida, (vence = ${HOY_AR}) AS hoy
       FROM hestia.lead_tareas WHERE lead_id = $1
      ORDER BY (hecha_en IS NOT NULL), vence, id`,
    [leadId]
  );
}

// Pendientes de todos los leads, con el nombre. dias: cuantos dias hacia adelante mostrar.
export async function listarTareas({ dias = 14, user }) {
  return q(
    `SELECT t.id, t.texto, to_char(t.vence, 'YYYY-MM-DD') AS vence, t.autor, t.lead_id,
            coalesce(l.nombre, l.telefono, 'Sin nombre') AS lead_nombre, l.empresa, l.etapa,
            (t.vence < ${HOY_AR}) AS vencida, (t.vence = ${HOY_AR}) AS hoy
       FROM hestia.lead_tareas t JOIN hestia.leads l ON l.id = t.lead_id
      WHERE t.hecha_en IS NULL AND t.vence <= ${HOY_AR} + $1::int AND ${sqlVe(2)}
      ORDER BY t.vence, t.id`,
    [dias, alcanceDe(user)]
  );
}

// Para el aviso del menu: pendientes vencidas o de hoy.
export async function contarTareasHoy(user) {
  const [r] = await q(
    `SELECT count(*)::int AS n FROM hestia.lead_tareas t JOIN hestia.leads l ON l.id = t.lead_id
      WHERE t.hecha_en IS NULL AND t.vence <= ${HOY_AR} AND ${sqlVe(1)}`,
    [alcanceDe(user)]
  );
  return r?.n ?? 0;
}
