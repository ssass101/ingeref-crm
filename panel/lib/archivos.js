// Archivos de las charlas. Meta borra lo que manda el cliente a los 7 días, así que cada minuto
// se guarda una copia en hestia.archivos. De lo que manda el equipo se guarda copia al enviarlo.

import { q } from './db';
import { graph } from './meta';
import { MAX_ARCHIVO } from './archivos-tipos';

const MAX_INTENTOS = 5;

// En Instagram la dirección viene en el mensaje: solo se baja de los servidores de Meta.
const esDeMeta = (url) => {
  try {
    const u = new URL(url);
    return u.protocol === 'https:' && /(^|\.)(fbcdn\.net|cdninstagram\.com|fbsbx\.com)$/.test(u.hostname);
  } catch {
    return false;
  }
};

// Abre el archivo en Meta. Devuelve { bin, mime, bytes } (bin: la respuesta sin leer) o { error }.
export async function abrirEnMeta(m) {
  let url = m.media_id, mime = '', headers;
  if (m.canal === 'instagram') {
    if (!esDeMeta(url)) return { error: 'La dirección del archivo no es válida' };
  } else {
    const { res, json } = await graph(`/${encodeURIComponent(m.media_id)}`);
    if (!res.ok || !json.url) return { error: 'Meta ya no tiene este archivo' };
    url = json.url;
    mime = json.mime_type || '';
    headers = { Authorization: `Bearer ${process.env.META_TOKEN}` };
  }
  const bin = await fetch(url, { headers, signal: AbortSignal.timeout(90000) });
  if (!bin.ok) return { error: `No se pudo bajar el archivo (${bin.status})` };
  return { bin, mime: mime || m.media_mime || bin.headers.get('content-type') || 'application/octet-stream', bytes: Number(bin.headers.get('content-length')) || 0 };
}

// Lee la respuesta cortando apenas pasa el tope. null = es más grande.
async function leerHastaTope(bin) {
  const partes = [];
  let total = 0;
  for await (const p of bin.body) {
    total += p.length;
    if (total > MAX_ARCHIVO) return null;
    partes.push(p);
  }
  return Buffer.concat(partes);
}

const anotarFalla = (id, error, definitiva) => q(
  `INSERT INTO hestia.archivos (mensaje_id, intentos, error) VALUES ($1, $3, $2)
   ON CONFLICT (mensaje_id) DO UPDATE SET intentos = greatest(hestia.archivos.intentos + 1, $3), error = $2, actualizado_en = now()
    WHERE hestia.archivos.datos IS NULL`,
  [id, String(error).slice(0, 300), definitiva ? MAX_INTENTOS : 1]
);

let corriendo = false;
export async function guardarRecibidos() {
  const hechos = { guardados: 0, errores: 0 };
  if (corriendo || !process.env.META_TOKEN) return hechos;
  corriendo = true;
  try {
    // Entre un intento y otro se espera cada vez más: 5, 10, 15... minutos.
    const filas = await q(
      `SELECT m.id, m.canal, m.media_id, m.media_mime
         FROM hestia.mensajes m LEFT JOIN hestia.archivos a ON a.mensaje_id = m.id
        WHERE m.direccion = 'entrante' AND m.media_id <> '' AND m.ts > now() - interval '7 days'
          AND (a.mensaje_id IS NULL OR (a.datos IS NULL AND a.intentos < $1
               AND a.actualizado_en < now() - a.intentos * interval '5 minutes'))
        ORDER BY m.id LIMIT 10`,
      [MAX_INTENTOS]
    );
    for (const m of filas) {
      try {
        const r = await abrirEnMeta(m);
        if (r.error) throw new Error(r.error);
        const datos = r.bytes > MAX_ARCHIVO ? null : await leerHastaTope(r.bin);
        if (!datos) {
          if (r.bytes > MAX_ARCHIVO) await r.bin.body?.cancel();
          await anotarFalla(m.id, 'grande', true);
          continue;
        }
        await q(
          `INSERT INTO hestia.archivos (mensaje_id, mime, bytes, datos) VALUES ($1, $2, $3, $4)
           ON CONFLICT (mensaje_id) DO UPDATE SET mime = $2, bytes = $3, datos = $4, error = NULL, actualizado_en = now()`,
          [m.id, r.mime, datos.length, datos]
        );
        hechos.guardados++;
      } catch (err) {
        hechos.errores++;
        console.error(`[panel] guardar el archivo del mensaje ${m.id}:`, err.message);
        await anotarFalla(m.id, err.message, false);
      }
    }
  } finally {
    corriendo = false;
  }
  return hechos;
}
