'use client';

import { useOptimistic, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { LINEAS, LINEA_LABEL } from '@/lib/lineas';
import { AYUDA } from '@/lib/ayudas';
import Ayuda from '../Ayuda';

// Desplegables para filtrar por linea y responsable. Se aplican al elegir y quedan en la
// direccion de la pagina. Los comparten la bandeja y el embudo; `children` va adelante
// (el buscador del embudo).
export default function Filtros({ base, filtros = {}, usuarios = [], children }) {
  const router = useRouter();
  const [, start] = useTransition();
  const [actuales, anticipar] = useOptimistic(filtros);

  const aplicar = (nuevos) => {
    const p = new URLSearchParams(Object.entries(nuevos).filter(([, v]) => v));
    start(() => {
      anticipar(nuevos);
      router.push(p.size ? `${base}?${p}` : base);
    });
  };
  const elegir = (campo) => (e) => aplicar({ ...actuales, [campo]: e.target.value });
  const hayFiltro = Boolean(actuales.linea || actuales.asignado);

  return (
    <div className="filtros-barra" role="group" aria-label="Filtros">
      {children}
      <div className="filtro">
        <div className="filtro-tit"><label htmlFor="filtro-linea">Línea de negocio</label><Ayuda tema="el filtro por línea de negocio" texto={AYUDA.filtroLinea} /></div>
        <select id="filtro-linea" className={actuales.linea ? 'puesto' : undefined} value={actuales.linea || ''} onChange={elegir('linea')}>
          <option value="">Todas</option>
          {LINEAS.map((l) => <option key={l} value={l}>{LINEA_LABEL[l]}</option>)}
        </select>
      </div>
      <div className="filtro">
        <div className="filtro-tit"><label htmlFor="filtro-asignado">Responsable</label><Ayuda tema="el filtro por responsable" texto={AYUDA.filtroAsignado} /></div>
        <select id="filtro-asignado" className={actuales.asignado ? 'puesto' : undefined} value={actuales.asignado || ''} onChange={elegir('asignado')}>
          <option value="">Todos</option>
          <option value="yo">Asignados a mí</option>
          <option value="nadie">Sin asignar</option>
          {usuarios.length > 0 && (
            <optgroup label="Equipo">
              {usuarios.map((u) => <option key={u.id} value={String(u.id)}>{u.nombre}</option>)}
            </optgroup>
          )}
        </select>
      </div>
      {hayFiltro && <button type="button" className="filtro-limpiar" onClick={() => aplicar({})}>Limpiar filtros</button>}
    </div>
  );
}
