import { getUser, falta2fa } from '@/lib/auth';
import { q } from '@/lib/db';
import { graph } from '@/lib/meta';

export const dynamic = 'force-dynamic';

// Adjunto de un mensaje (foto o audio del cliente). En WhatsApp, media_id es el id de Meta:
// se pide la URL temporal y se baja con el token (no se guardan binarios). En Instagram,
// media_id ya es la URL del CDN de Meta y se redirige.
export async function GET(req, { params }) {
  const user = await getUser();
  if (!user || falta2fa(user)) return new Response('Sin acceso', { status: 401 });
  const id = Number((await params).id);
  if (!Number.isInteger(id) || id <= 0) return new Response('No encontrado', { status: 404 });
  const [m] = await q('SELECT canal, media_id, media_mime FROM hestia.mensajes WHERE id = $1 AND media_id IS NOT NULL', [id]);
  if (!m) return new Response('No encontrado', { status: 404 });

  if (m.canal === 'instagram') {
    if (!/^https:\/\//.test(m.media_id)) return new Response('No encontrado', { status: 404 });
    return Response.redirect(m.media_id, 302);
  }
  try {
    const { res, json } = await graph(`/${encodeURIComponent(m.media_id)}`);
    if (!res.ok || !json.url) return new Response('Meta ya no tiene este archivo', { status: 404 });
    const bin = await fetch(json.url, {
      headers: { Authorization: `Bearer ${process.env.META_TOKEN}` },
      signal: AbortSignal.timeout(20000),
    });
    if (!bin.ok) return new Response('No se pudo bajar el archivo', { status: 502 });
    return new Response(bin.body, {
      headers: {
        'Content-Type': json.mime_type || m.media_mime || 'application/octet-stream',
        'Cache-Control': 'private, max-age=3600',
      },
    });
  } catch {
    return new Response('No se pudo bajar el archivo', { status: 502 });
  }
}
