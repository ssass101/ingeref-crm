import { getUser, falta2fa } from '@/lib/auth';
import { q } from '@/lib/db';
import { alcanceDe, sqlVe } from '@/lib/acceso';
import { abrirEnMeta } from '@/lib/archivos';

export const dynamic = 'force-dynamic';

// Solo esto se abre en el navegador. Lo demás se descarga: un archivo de un cliente no puede
// ejecutarse como una página del CRM.
const EN_PANTALLA = /^(image\/(jpeg|png|webp|gif)|audio\/[\w.+-]+|video\/[\w.+-]+|application\/pdf)$/;

function cabeceras(mimeCrudo, nombre, id, descargar) {
  const mime = String(mimeCrudo || '').split(';')[0].trim().toLowerCase();
  const seVe = EN_PANTALLA.test(mime);
  const limpio = (nombre || `archivo-${id}`).replace(/[\r\n"\\/]/g, '_');
  return {
    'Content-Type': seVe ? mime : 'application/octet-stream',
    'Content-Disposition': `${seVe && !descargar ? 'inline' : 'attachment'}; filename="${limpio.replace(/[^\x20-\x7e]/g, '_')}"; filename*=UTF-8''${encodeURIComponent(limpio)}`,
    'Cache-Control': 'private, max-age=3600',
  };
}

// Archivo de un mensaje: la copia guardada o, si todavía no está, directo de Meta.
// ?descargar=1 lo baja en vez de abrirlo.
export async function GET(req, { params }) {
  const user = await getUser();
  if (!user || falta2fa(user)) return new Response('Sin acceso', { status: 401 });
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) return new Response('No encontrado', { status: 404 });
  const [m] = await q(
    `SELECT m.canal, m.direccion, m.media_id, m.media_mime, m.media_nombre, a.mime, a.datos
       FROM hestia.mensajes m LEFT JOIN hestia.archivos a ON a.mensaje_id = m.id
      WHERE m.id = $1 AND m.media_id <> ''
        AND EXISTS (SELECT 1 FROM hestia.leads l
                     WHERE l.account_id = m.account_id AND l.conversation_id = m.conversation_id AND ${sqlVe(2)})`,
    [id, alcanceDe(user)]
  );
  if (!m) return new Response('No encontrado', { status: 404 });
  const descargar = new URL(req.url).searchParams.has('descargar');

  if (m.datos) {
    const headers = { ...cabeceras(m.mime, m.media_nombre, id, descargar), 'Accept-Ranges': 'bytes' };
    const total = m.datos.length;
    // Safari pide los videos y audios por partes.
    const rango = /^bytes=(\d*)-(\d*)$/.exec(req.headers.get('range') || '');
    if (rango && (rango[1] || rango[2])) {
      const desde = rango[1] ? Number(rango[1]) : Math.max(0, total - Number(rango[2]));
      const hasta = rango[1] && rango[2] ? Math.min(Number(rango[2]), total - 1) : total - 1;
      if (desde > hasta) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${total}` } });
      return new Response(m.datos.subarray(desde, hasta + 1), {
        status: 206,
        headers: { ...headers, 'Content-Range': `bytes ${desde}-${hasta}/${total}`, 'Content-Length': String(hasta - desde + 1) },
      });
    }
    return new Response(m.datos, { headers: { ...headers, 'Content-Length': String(total) } });
  }

  if (m.direccion !== 'entrante') return new Response('No quedó copia de este archivo', { status: 404 });
  try {
    const r = await abrirEnMeta(m);
    if (r.error) return new Response(r.error, { status: 404 });
    return new Response(r.bin.body, { headers: cabeceras(r.mime, m.media_nombre, id, descargar) });
  } catch {
    return new Response('No se pudo bajar el archivo', { status: 502 });
  }
}
