import { q } from './db';
import { FIJOS } from './campos';
import { alcanceDe, veEmbudo } from './acceso';

// Embudos (líneas de negocio) y los datos que usa cada uno. Se administran en
// Administración > Embudos; acá solo se leen.

export async function listarEmbudos({ inactivos = false } = {}) {
  return q(
    `SELECT e.id, e.nombre, e.descripcion, e.perfil, e.activo, p.nombre AS agente
       FROM hestia.embudos e LEFT JOIN hestia.perfiles p ON p.perfil = e.perfil
      WHERE e.activo OR $1 ORDER BY e.creado_en, e.id`,
    [inactivos]
  );
}

// Los embudos activos a los que entra un usuario: los que se le ofrecen en filtros y formularios.
export async function embudosDe(user) {
  return (await listarEmbudos()).filter((e) => veEmbudo(user, e.id));
}

// { id: nombre }, con los inactivos: puede haber contactos viejos en ellos.
export async function nombresDeEmbudos() {
  return Object.fromEntries((await listarEmbudos({ inactivos: true })).map((e) => [e.id, e.nombre]));
}

const COLS = 'c.clave, c.nombre, c.ambito, c.tipo, c.opciones, c.instruccion, c.fijo, c.propio';

// Todos los campos que existen, con el modo de cada uno en un embudo.
export async function camposConModo(embudo) {
  return q(
    `SELECT ${COLS}, coalesce(ce.modo, 'apagado') AS modo
       FROM hestia.campos c LEFT JOIN hestia.campos_embudo ce ON ce.clave = c.clave AND ce.embudo = $1
      ORDER BY c.orden, c.creado_en, c.clave`,
    [embudo]
  );
}

// Campos prendidos de cada embudo activo, para el alta a mano: { hvac: [...], ... }. La clave
// '' es para cuando todavía no se eligió: solo los fijos.
export async function camposPorEmbudo(user) {
  const filas = await q(
    `SELECT ce.embudo, ${COLS}, ce.modo
       FROM hestia.campos_embudo ce JOIN hestia.campos c ON c.clave = ce.clave JOIN hestia.embudos e ON e.id = ce.embudo
      WHERE ce.modo <> 'apagado' AND e.activo ORDER BY c.orden, c.creado_en, c.clave`
  );
  const mapa = {};
  for (const { embudo, ...c } of filas) if (veEmbudo(user, embudo)) (mapa[embudo] ??= []).push(c);
  mapa[''] = Object.values(mapa)[0]?.filter((c) => FIJOS.includes(c.clave)) || [];
  return mapa;
}

// Los datos de una oportunidad (con los de su contacto y su empresa), solo los prendidos en su
// embudo, con su valor y de dónde salió. `correr` permite leer dentro de una transacción.
export async function datosDeLead(leadId, correr = q) {
  return correr(
    `SELECT ${COLS}, a.modo,
            CASE c.ambito WHEN 'contacto' THEN ct.datos WHEN 'empresa' THEN e.datos ELSE l.datos END ->> c.clave AS valor,
            CASE WHEN c.ambito = 'contacto' OR c.clave = 'empresa' THEN ct.fuentes
                 WHEN c.ambito = 'empresa' THEN e.fuentes ELSE l.fuentes END -> c.clave AS fuente,
            ct.rechazos ? c.clave AS rechazado
       FROM hestia.leads l
       JOIN hestia.contactos ct ON ct.id = l.contacto_id
       LEFT JOIN hestia.empresas e ON e.id = ct.empresa_id
       CROSS JOIN LATERAL hestia.lead_campos(l.id) a
       JOIN hestia.campos c ON c.clave = a.clave
      WHERE l.id = $1 ORDER BY c.orden, c.creado_en, c.clave`,
    [leadId]
  );
}

// Campos prendidos en al menos un embudo de los que ve el usuario: columnas del CSV y filtros de Contactos.
export async function camposEnUso(user) {
  return q(
    `SELECT ${COLS} FROM hestia.campos c
      WHERE EXISTS (SELECT 1 FROM hestia.campos_embudo ce JOIN hestia.embudos e ON e.id = ce.embudo
                     WHERE ce.clave = c.clave AND ce.modo <> 'apagado' AND e.activo AND ($1::text[] IS NULL OR e.id = ANY ($1::text[])))
      ORDER BY c.orden, c.creado_en, c.clave`,
    [alcanceDe(user)]
  );
}
