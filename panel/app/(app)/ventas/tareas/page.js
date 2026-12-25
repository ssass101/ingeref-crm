import Link from 'next/link';
import { requireEquipo } from '@/lib/auth';
import { listarTareas, ETAPA_LABEL } from '@/lib/leads';
import { AYUDA } from '@/lib/ayudas';
import Icono from '../../../Icono';
import Ayuda from '../../Ayuda';
import Encabezado from '../../Encabezado';
import { ListaTareas } from '../Formularios';

export const dynamic = 'force-dynamic';

const GRUPOS = [
  { clave: 'vencidas', titulo: 'Vencidas', icono: 'alerta', es: (t) => t.vencida, vacio: 'Nada atrasado. Las que se pasen de fecha aparecen acá.' },
  { clave: 'hoy', titulo: 'Para hoy', icono: 'hoy', es: (t) => t.hoy, vacio: 'No hay nada agendado para hoy.' },
  { clave: 'proximas', titulo: 'Próximos 14 días', icono: 'proximas', es: (t) => !t.vencida && !t.hoy, vacio: 'No hay nada agendado para los próximos días.' },
];

// Tareas pendientes en tres columnas: lo vencido, lo de hoy y lo que viene en las próximas 2 semanas.
export default async function Tareas() {
  const user = await requireEquipo();
  const tareas = await listarTareas({ dias: 14, user });
  return (
    <>
      <Encabezado
        icono="tareas"
        titulo="Tareas"
        acciones={<Link href="/ventas/bandeja" className="btn small" data-ayuda={AYUDA.agendarTarea}><Icono nombre="bandeja" size={14} />Agendar desde una charla</Link>}
      >
        Lo que quedó pendiente con cada contacto. Tildá cada tarea cuando la hagas, o tocá el contacto para abrir su charla.
      </Encabezado>
      <div className="tareas-tablero">
        {GRUPOS.map((g) => {
          const lista = tareas.filter(g.es);
          return (
            <section key={g.clave} className={`tareas-col t-${g.clave}`} aria-label={g.titulo}>
              <header className="kb-head">
                <span className="kb-tit"><Icono nombre={g.icono} size={15} />{g.titulo}<Ayuda tema={g.titulo} texto={AYUDA.tareasGrupo[g.clave]} /></span>
                <span className="kb-n">{lista.length}</span>
              </header>
              {lista.length > 0
                ? <ListaTareas tareas={lista} conLead etapaLabels={ETAPA_LABEL} />
                : <div className="kb-vacio"><Icono nombre={g.clave === 'vencidas' ? 'listo' : g.icono} size={22} />{g.vacio}</div>}
            </section>
          );
        })}
      </div>
    </>
  );
}
