import { notFound } from 'next/navigation';
import { q } from '@/lib/db';
import { ETAPA_LABEL } from '@/lib/leads';
import { estadosRespuesta, dur } from '@/lib/alertas';
import { fmtHora, fmtFecha } from '@/lib/format';

export const dynamic = 'force-dynamic';
export const metadata = { title: 'Contactar contacto · Ingeref', robots: { index: false, follow: false } };

// Pagina del link de los avisos. No pide login (se abre desde el mail, muchas veces en el
// celular): el token es largo y aleatorio. Muestra lo justo para llamar con contexto, y el
// contacto se registra recien al tocar el boton (los revisores de mail abren links solos,
// pero no envian formularios).
export default async function ContactarLead({ params }) {
  const { token } = await params;
  if (!/^[A-Za-z0-9_-]{20,40}$/.test(token || '')) notFound();
  const [a] = await q(
    `SELECT a.id, a.lead_id, a.tipo, a.enviada_en, a.abierta_en, l.nombre, l.telefono, l.empresa, l.ciudad,
            l.etapa, l.account_id, l.conversation_id
       FROM hestia.lead_alertas a JOIN hestia.leads l ON l.id = a.lead_id
      WHERE a.token = $1`, [token]);
  if (!a) notFound();

  const [ultimo] = await q(
    `SELECT ts, texto FROM hestia.mensajes
      WHERE account_id = $1 AND conversation_id = $2 AND direccion = 'entrante'
      ORDER BY ts DESC, id DESC LIMIT 1`, [a.account_id, a.conversation_id]);
  const est = (await estadosRespuesta([a.lead_id]))[a.lead_id];
  const nombre = a.nombre || a.telefono || 'Sin nombre';
  const iniciales = nombre.split(/\s+/).filter(Boolean).slice(0, 2).map((p) => p[0]).join('').toUpperCase() || '·';
  const tel = (a.telefono || '').replace(/\D/g, '');
  const espera = est?.desde && (est.estado === 'avisado' || est.estado === 'esperando') ? dur(Date.now() - +new Date(est.desde)) : null;

  return (
    <main className="rl">
      <div className="rl-card">
        <div className="rl-marca">
          <span>Ingeref · CRM</span>
        </div>

        <div className="rl-quien">
          <div className="rl-avatar" aria-hidden="true">{iniciales}</div>
          <div>
            <h1>{nombre}</h1>
            <p>{[a.empresa, a.ciudad].filter(Boolean).join(' · ') || (a.telefono || '')}</p>
          </div>
        </div>

        <div className="rl-chips">
          <span className="rl-chip">{ETAPA_LABEL[a.etapa] || a.etapa}</span>
          {espera && <span className="rl-chip rl-urgente">Espera hace {espera}</span>}
          {est?.estado === 'abierto' && <span className="rl-chip">Ya lo abrió alguien {fmtFecha(est.ts).slice(9)}</span>}
          {est?.estado === 'respondido' && <span className="rl-chip rl-ok">Respondido desde el panel</span>}
        </div>

        {ultimo?.texto && (
          <figure className="rl-msg">
            <figcaption>Último mensaje · {fmtHora(ultimo.ts)}</figcaption>
            <blockquote>{ultimo.texto.slice(0, 600)}</blockquote>
          </figure>
        )}

        {tel ? (
          <form method="post" action={`/r/${token}/abrir`}>
            <button type="submit" className="rl-boton">
              <svg viewBox="0 0 24 24" width="22" height="22" aria-hidden="true"><path fill="currentColor" d="M12.04 2a9.9 9.9 0 0 0-8.5 14.98L2 22l5.17-1.5A9.9 9.9 0 1 0 12.04 2Zm0 18.1a8.2 8.2 0 0 1-4.18-1.15l-.3-.18-3.07.9.92-2.99-.2-.31a8.2 8.2 0 1 1 6.83 3.73Zm4.5-6.14c-.25-.12-1.46-.72-1.69-.8-.23-.08-.39-.12-.55.12-.16.25-.63.8-.78.97-.14.16-.29.18-.53.06a6.7 6.7 0 0 1-3.32-2.9c-.25-.43.25-.4.72-1.33.08-.16.04-.3-.02-.42l-.75-1.8c-.2-.47-.4-.4-.55-.41h-.47a.9.9 0 0 0-.65.3 2.7 2.7 0 0 0-.86 2.03 4.7 4.7 0 0 0 1 2.5 10.8 10.8 0 0 0 4.13 3.65c1.54.66 2.14.72 2.91.6.47-.07 1.46-.6 1.66-1.17.2-.58.2-1.07.14-1.17-.06-.1-.22-.16-.47-.28Z"/></svg>
              Abrir WhatsApp
            </button>
          </form>
        ) : (
          <p className="rl-nota">Este lead no tiene teléfono cargado.</p>
        )}

        <a className="rl-panel" href={`/ventas/bandeja?lead=${a.lead_id}`}>Ver la charla completa en el panel</a>
        <p className="rl-nota">Al tocar “Abrir WhatsApp” queda registrado como primer contacto. Si le contestás desde el panel, el agente se pausa solo.</p>
      </div>
    </main>
  );
}
