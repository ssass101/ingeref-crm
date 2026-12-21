import { q } from '@/lib/db';

export const dynamic = 'force-dynamic';

// Registra el contacto (click en "Abrir WhatsApp") y lleva al chat. Solo por POST: los
// revisores automaticos de mail hacen GET a los links, no envian formularios.
export async function POST(req, { params }) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(token || '')) return new Response('No encontrado', { status: 404 });
  const [a] = await q(
    `UPDATE hestia.lead_alertas
        SET abierta_en = coalesce(abierta_en, now()), aperturas = aperturas + 1
      WHERE token = $1
      RETURNING lead_id, destino, (aperturas = 1) AS primera`, [token]);
  if (!a) return new Response('No encontrado', { status: 404 });
  const [l] = await q('SELECT telefono FROM hestia.leads WHERE id = $1', [a.lead_id]);
  // Un evento por apertura: el semaforo y el "primer contacto" usan el primero.
  await q(
    `INSERT INTO hestia.lead_eventos (lead_id, tipo, detalle, autor) VALUES ($1, 'contacto_link', $2, $3)`,
    [a.lead_id, 'Abrió WhatsApp desde el aviso', a.destino || 'aviso']
  ).catch((err) => console.error('[panel] registrar contacto:', err.message));
  const tel = (l?.telefono || '').replace(/\D/g, '');
  const destino = tel ? `https://wa.me/${tel}` : `/ventas/bandeja?lead=${a.lead_id}`;
  return Response.redirect(new URL(destino, req.url), 303);
}
