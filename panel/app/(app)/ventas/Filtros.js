'use client';

import { useOptimistic, useTransition } from 'react';
import { useRouter } from 'next/navigation';
import { AYUDA } from '@/lib/ayudas';
import Ayuda from '../Ayuda';
import Icono from '../../Icono';

// Desplegables para filtrar por linea y responsable. Se aplican al elegir y quedan en la
// direccion de la pagina. Los comparten la bandeja y el embudo. La linea va primero porque es
// lo primero que se elige; `children` va a la derecha (el buscador del embudo).
export default function Filtros({ base, filtros = {}, usuarios = [], embudos = [], children }) {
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
      <div className="filtro filtro-principal">
        <div className="filtro-tit"><Icono nombre={actuales.linea || 'etiqueta'} size={14} /><label htmlFor="filtro-linea">Línea de negocio</label><Ayuda tema="el filtro por línea de negocio" texto={AYUDA.filtroLinea} /></div>
        <select id="filtro-linea" className={actuales.linea ? 'puesto' : undefined} value={actuales.linea || ''} onChange={elegir('linea')}>
          <option value="">Todas</option>
          {embudos.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}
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
      {children}
    </div>
  );
}
