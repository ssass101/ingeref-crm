import { q } from './db';

// Qué embudos ve cada usuario. La agencia ve todo. Al equipo se le elige en Usuarios:
// usuarios.embudos es la lista, o NULL para todos (también los que se creen después).
// Un contacto sin embudo definido lo ve todo el equipo, para que no quede sin atender.
//
// Toda consulta de contactos que sale a una pantalla, un archivo o un aviso pasa por acá.

// null = sin límite; si no, la lista de embudos.
export function alcanceDe(user) {
  if (!user) throw new Error('Falta el usuario para saber qué embudos ve');
  return user.rol === 'admin' ? null : user.embudos ?? null;
}

export const veEmbudo = (user, embudo) => {
  const alcance = alcanceDe(user);
  return !alcance || !embudo || alcance.includes(embudo);
};

// Condición SQL: el lead (alias `l`) está dentro del alcance que va en el parámetro `p`.
export const sqlVe = (p, l = 'l') => `($${p}::text[] IS NULL OR ${l}.linea IS NULL OR ${l}.linea = ANY ($${p}::text[]))`;

// Condición SQL al revés: la fila de hestia.usuarios ve el embudo que va en el parámetro `p`.
export const sqlUsuarioVe = (p) => `(rol = 'admin' OR embudos IS NULL OR $${p}::text IS NULL OR $${p}::text = ANY (embudos))`;

export async function puedeVer(user, leadId) {
  const id = Number(leadId);
  if (!Number.isInteger(id) || id <= 0) return false;
  return (await q(`SELECT 1 FROM hestia.leads l WHERE l.id = $1 AND ${sqlVe(2)}`, [id, alcanceDe(user)])).length > 0;
}
