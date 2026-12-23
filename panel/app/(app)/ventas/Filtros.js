import Link from 'next/link';
import { LINEAS, LINEA_LABEL } from '@/lib/lineas';
import { AYUDA } from '@/lib/ayudas';
import Ayuda from '../Ayuda';

// Filtros de linea y asignado, como links (sin JS). Se comparten entre bandeja y tablero.
export default function Filtros({ base, filtros = {}, usuarios = [] }) {
  const url = (cambio) => {
    const p = new URLSearchParams({ ...filtros, ...cambio });
    for (const [k, v] of [...p]) if (!v) p.delete(k);
    const s = p.toString();
    return s ? `${base}?${s}` : base;
  };
  const chip = (activo, href, texto) => (
    <Link key={href + texto} href={href} className={`small btn${activo ? ' primary' : ''}`} aria-current={activo ? 'true' : undefined}>{texto}</Link>
  );
  const a = filtros.asignado || '';
  return (
    <div className="stack" style={{ gap: 6, alignItems: 'flex-end' }}>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        {chip(!filtros.linea, url({ linea: '' }), 'Todas las líneas')}
        {LINEAS.map((l) => chip(filtros.linea === l, url({ linea: l }), LINEA_LABEL[l]))}
        <Ayuda tema="el filtro por línea" texto={AYUDA.filtroLinea} />
      </div>
      <div className="row" style={{ gap: 6, flexWrap: 'wrap' }}>
        {chip(!a, url({ asignado: '' }), 'Todos')}
        {chip(a === 'yo', url({ asignado: 'yo' }), 'Míos')}
        {chip(a === 'nadie', url({ asignado: 'nadie' }), 'Sin asignar')}
        {usuarios.length > 0 && usuarios.length <= 8 &&
          usuarios.map((u) => chip(a === String(u.id), url({ asignado: String(u.id) }), u.nombre))}
        <Ayuda tema="el filtro por responsable" texto={AYUDA.filtroAsignado} />
      </div>
    </div>
  );
}
