import { getUser, falta2fa } from '@/lib/auth';
import { q } from '@/lib/db';
import { leadDe, listarBandeja, chatDe, estadoCharla } from '@/lib/leads';
import { estadosRespuesta } from '@/lib/alertas';
import { cuentasDeCharlas } from '@/lib/conexiones';

export const dynamic = 'force-dynamic';

// Polling de la bandeja (cada pocos segundos): lista de charlas y, si se pide una, sus
// mensajes nuevos y su estado. Abrir una charla la marca como leida.
export async function GET(req) {
  const user = await getUser();
  if (!user || falta2fa(user)) {
    return Response.json({ error: 'Sin acceso.' }, { status: 401 });
  }
  const url = new URL(req.url);
  const leadId = Number(url.searchParams.get('lead'));
  const despues = Number(url.searchParams.get('despues')) || 0;

  let chat = null;
  if (Number.isInteger(leadId) && leadId > 0) {
    const lead = await leadDe(leadId);
    if (lead && lead.origen !== 'manual') {
      await q('UPDATE hestia.leads SET leido_hasta = now() WHERE id = $1', [lead.id]);
      const [mensajes, estado] = await Promise.all([chatDe(lead, despues), estadoCharla(lead)]);
      chat = { leadId: lead.id, etapa: lead.etapa, mensajes, estado };
    }
  }
  const [filas, cuentas] = await Promise.all([listarBandeja({
    linea: url.searchParams.get('linea') || '',
    asignado: url.searchParams.get('asignado') || '',
    canal: url.searchParams.get('canal') || '',
    userId: user.id,
  }), cuentasDeCharlas()]);
  const est = filas.length ? await estadosRespuesta(filas.map((l) => l.id)) : {};
  const lista = filas.map((l) => ({ ...l, sem: est[l.id] || null }));
  return Response.json({ lista, chat, cuentas }, { headers: { 'Cache-Control': 'no-store' } });
}
