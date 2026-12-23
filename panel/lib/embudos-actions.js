'use server';

import { revalidatePath } from 'next/cache';
import { redirect } from 'next/navigation';
import { pool, q } from './db';
import { requireAdmin } from './auth';
import { AMBITOS, CATALOGO, FIJOS, MODOS, PLANTILLAS, TIPOS } from './campos';
import { promptNuevo } from './prompts';

// Administración de embudos y de los datos que pide cada uno (solo la agencia).

const str = (v, max = 200) => (typeof v === 'string' ? v.trim().slice(0, max) : '');

const claveDe = (nombre) =>
  nombre.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);

// Primera clave libre: "producto", "producto_2"...
async function claveLibre(cx, tabla, columna, nombre) {
  const base = claveDe(nombre) || 'campo';
  for (let n = 1; ; n++) {
    const clave = n === 1 ? base : `${base}_${n}`;
    const r = await cx.query(`SELECT 1 FROM hestia.${tabla} WHERE ${columna} = $1`, [clave]);
    if (!r.rowCount) return clave;
  }
}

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

const ponerModo = (cx, embudo, clave, modo) =>
  cx.query(
    `INSERT INTO hestia.campos_embudo (embudo, clave, modo) VALUES ($1, $2, $3)
     ON CONFLICT (embudo, clave) DO UPDATE SET modo = EXCLUDED.modo`,
    [embudo, clave, modo]
  );

export async function guardarCampos(prev, formData) {
  await requireAdmin();
  const embudo = str(formData.get('embudo'));
  if (!(await q('SELECT 1 FROM hestia.embudos WHERE id = $1', [embudo])).length) return { error: 'Ese embudo ya no existe.' };
  const campos = await q('SELECT clave FROM hestia.campos');
  try {
    await enTransaccion(async (cx) => {
      for (const { clave } of campos) {
        const modo = str(formData.get(`m_${clave}`));
        if (!FIJOS.includes(clave) && MODOS.includes(modo)) await ponerModo(cx, embudo, clave, modo);
      }
    });
  } catch (err) {
    console.error('[panel] datos del embudo:', err.message);
    return { error: 'No se pudo guardar.' };
  }
  revalidatePath('/', 'layout');
  return { ok: 'Guardado. El agente ya usa esta lista.' };
}

function leerCampo(formData) {
  const opciones = [...new Map(str(formData.get('opciones'), 2000).split('\n').map((o) => o.trim().slice(0, 80)).filter(Boolean)
    .map((o) => [claveDe(o) || o, o])).values()];
  return { nombre: str(formData.get('nombre'), 60), instruccion: str(formData.get('instruccion'), 300), opciones };
}

export async function crearCampo(prev, formData) {
  await requireAdmin();
  const embudo = str(formData.get('embudo'));
  const { nombre, instruccion, opciones } = leerCampo(formData);
  const tipo = str(formData.get('tipo'));
  const ambito = str(formData.get('ambito'));
  const modo = str(formData.get('modo'));
  if (!nombre) return { error: 'Ponele un nombre al campo.' };
  if (!TIPOS.includes(tipo) || !AMBITOS.includes(ambito) || !MODOS.includes(modo)) return { error: 'Datos no válidos.' };
  if (tipo === 'lista' && opciones.length < 2) return { error: 'Una lista necesita al menos dos opciones, una por renglón.' };
  if (['pregunta', 'ia'].includes(modo) && !instruccion) return { error: 'Contale a la IA qué tiene que averiguar.' };
  try {
    const r = await enTransaccion(async (cx) => {
      if (!(await cx.query('SELECT 1 FROM hestia.embudos WHERE id = $1', [embudo])).rowCount) return { error: 'Ese embudo ya no existe.' };
      const igual = await cx.query('SELECT nombre FROM hestia.campos WHERE hestia.texto_clave(nombre) = hestia.texto_clave($1)', [nombre]);
      if (igual.rowCount) return { error: `Ya existe el campo «${igual.rows[0].nombre}». Prendelo en la lista de arriba.` };
      const clave = await claveLibre(cx, 'campos', 'clave', nombre);
      await cx.query(
        `INSERT INTO hestia.campos (clave, nombre, ambito, tipo, opciones, instruccion, propio) VALUES ($1, $2, $3, $4, $5, $6, true)`,
        [clave, nombre, ambito, tipo, tipo === 'lista' ? opciones : [], instruccion]
      );
      await ponerModo(cx, embudo, clave, modo);
      return { ok: `Campo «${nombre}» creado.`, n: Date.now() };
    });
    if (r.error) return { ...r };
    revalidatePath('/', 'layout');
    return r;
  } catch (err) {
    console.error('[panel] crear campo:', err.message);
    return { error: 'No se pudo crear el campo.' };
  }
}

export async function editarCampo(prev, formData) {
  await requireAdmin();
  const clave = str(formData.get('clave'));
  const { nombre, instruccion, opciones } = leerCampo(formData);
  if (!nombre) return { error: 'Ponele un nombre al campo.' };
  const [c] = await q('SELECT tipo FROM hestia.campos WHERE clave = $1 AND propio', [clave]);
  if (!c) return { error: 'Ese campo ya no existe.' };
  if (c.tipo === 'lista' && opciones.length < 2) return { error: 'Una lista necesita al menos dos opciones, una por renglón.' };
  await q('UPDATE hestia.campos SET nombre = $2, instruccion = $3, opciones = $4 WHERE clave = $1 AND propio',
    [clave, nombre, instruccion, c.tipo === 'lista' ? opciones : []]);
  revalidatePath('/', 'layout');
  return { ok: 'Guardado.' };
}

// Solo se borra si nadie lo usó: con datos cargados, se apaga y no se pierde nada.
export async function borrarCampo(prev, formData) {
  await requireAdmin();
  const clave = str(formData.get('clave'));
  const [r] = await q(
    `SELECT (SELECT count(*) FROM hestia.contactos WHERE datos ? $1)::int + (SELECT count(*) FROM hestia.empresas WHERE datos ? $1)::int
          + (SELECT count(*) FROM hestia.leads WHERE datos ? $1)::int AS n`,
    [clave]
  );
  if (r.n) return { error: `Tiene datos en ${r.n} ${r.n === 1 ? 'ficha' : 'fichas'}. Para no perderlos, apagalo en cada embudo.` };
  await q('DELETE FROM hestia.campos WHERE clave = $1 AND propio', [clave]);
  revalidatePath('/', 'layout');
  return { ok: 'Borrado.' };
}

export async function crearEmbudo(prev, formData) {
  await requireAdmin();
  const nombre = str(formData.get('nombre'), 60);
  const descripcion = str(formData.get('descripcion'), 300);
  const plantilla = PLANTILLAS[str(formData.get('plantilla'))];
  const agente = str(formData.get('agente'));
  if (!nombre) return { error: 'Ponele un nombre al embudo.' };
  if (!descripcion) return { error: 'Contá qué consultas entran en este embudo: la IA lo usa para reconocerlas.' };
  if (!plantilla) return { error: 'Elegí con qué datos arranca.' };
  let id;
  try {
    const r = await enTransaccion(async (cx) => {
      const igual = await cx.query('SELECT 1 FROM hestia.embudos WHERE hestia.texto_clave(nombre) = hestia.texto_clave($1)', [nombre]);
      if (igual.rowCount) return { error: 'Ya hay un embudo con ese nombre.' };
      id = await claveLibre(cx, 'embudos', 'id', nombre);
      let perfil = agente;
      if (agente === 'nuevo') {
        perfil = await claveLibre(cx, 'perfiles', 'perfil', nombre);
        await cx.query('INSERT INTO hestia.perfiles (perfil, nombre, system_prompt) VALUES ($1, $2, $3)',
          [perfil, nombre, promptNuevo(nombre, `${descripcion}\nEntender qué necesita la persona y dejarle al equipo una ficha clara antes del primer llamado. Tono cordial y concreto.`)]);
      } else if (!(await cx.query('SELECT 1 FROM hestia.perfiles WHERE perfil = $1', [agente])).rowCount) {
        return { error: 'Elegí qué agente lo atiende.' };
      }
      await cx.query('INSERT INTO hestia.embudos (id, nombre, descripcion, perfil) VALUES ($1, $2, $3, $4)', [id, nombre, descripcion, perfil]);
      for (const c of CATALOGO) await ponerModo(cx, id, c.clave, plantilla.modos[c.clave] || 'apagado');
      return {};
    });
    if (r.error) return { ...r };
  } catch (err) {
    console.error('[panel] crear embudo:', err.message);
    return { error: 'No se pudo crear el embudo.' };
  }
  revalidatePath('/', 'layout');
  redirect(`/admin/embudos?e=${id}`);
}

export async function editarEmbudo(prev, formData) {
  await requireAdmin();
  const id = str(formData.get('embudo'));
  const nombre = str(formData.get('nombre'), 60);
  const descripcion = str(formData.get('descripcion'), 300);
  const activo = formData.get('activo') === 'on';
  if (!nombre || !descripcion) return { error: 'Completá el nombre y la descripción.' };
  if (!activo && (await q('SELECT 1 FROM hestia.embudos WHERE activo AND id <> $1 LIMIT 1', [id])).length === 0) {
    return { error: 'Tiene que quedar al menos un embudo activo.' };
  }
  await q('UPDATE hestia.embudos SET nombre = $2, descripcion = $3, activo = $4 WHERE id = $1', [id, nombre, descripcion, activo]);
  revalidatePath('/', 'layout');
  return { ok: 'Guardado.' };
}
