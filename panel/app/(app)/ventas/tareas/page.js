import Link from 'next/link';
import { requireEquipo } from '@/lib/auth';
import { listarTareas } from '@/lib/leads';
import { ListaTareas } from '../Formularios';

export const dynamic = 'force-dynamic';

// Tareas pendientes: lo vencido y lo de hoy arriba, lo que viene en las próximas 2 semanas abajo.
export default async function Tareas() {
  await requireEquipo();
  const tareas = await listarTareas({ dias: 14 });
  const ahora = tareas.filter((t) => t.vencida || t.hoy);
  const proximas = tareas.filter((t) => !t.vencida && !t.hoy);
  return (
    <>
      <h1>Tareas</h1>
      <p className="sub">Seguimientos agendados desde las charlas. Tildá cuando la hagas. Para agendar una, abrí la charla en la <Link href="/ventas/bandeja">bandeja</Link>.</p>
      <div className="card d-sec" style={{ marginBottom: 12 }}>
        <div className="d-tit">Para hoy{ahora.some((t) => t.vencida) ? ' y vencidas' : ''}</div>
        <ListaTareas tareas={ahora} conLead />
      </div>
      <div className="card d-sec">
        <div className="d-tit">Próximos 14 días</div>
        <ListaTareas tareas={proximas} conLead />
      </div>
    </>
  );
}
