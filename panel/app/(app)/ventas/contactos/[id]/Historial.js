'use client';

import { useActionState, useEffect, useState } from 'react';
import Link from 'next/link';
import { agregarNota } from '@/lib/leads-actions';
import Icono from '../../../../Icono';
import { Canal } from '../../Pastillas';
import { Estado } from '../../Formularios';

const A_LA_VISTA = 3;

function Enlace({ href, texto, afuera }) {
  return afuera
    ? <a href={href} target="_blank" rel="noopener noreferrer">{texto}</a>
    : <Link href={href}>{texto}</Link>;
}

export default function Historial({ leadId, filas }) {
  const [todo, setTodo] = useState(false);
  const [nota, setNota] = useState('');
  const [estado, accion, pendiente] = useActionState(agregarNota, null);
  useEffect(() => { if (estado?.ok) setNota(''); }, [estado]);
  return (
    <>
      <form action={accion} className="fc-nota">
        <input type="hidden" name="lead_id" value={leadId} />
        <input name="texto" value={nota} onChange={(e) => setNota(e.target.value)} maxLength={4000} placeholder="Escribí una nota para el equipo" aria-label="Nota para el equipo" autoComplete="off" />
        {nota.trim() && <button className="primary" disabled={pendiente}>{pendiente ? 'Guardando…' : 'Guardar'}</button>}
        {estado?.error && <Estado estado={estado} />}
      </form>
      <ul className="fc-historial">
        {(todo ? filas : filas.slice(0, A_LA_VISTA)).map((f) => (
          <li key={f.id}>
            <span className={`fc-punto kb-${f.icono} es-${f.icono}`}>
              {f.icono === 'whatsapp' || f.icono === 'instagram' ? <Canal canal={f.icono} size={16} /> : <Icono nombre={f.icono} size={16} />}
            </span>
            <div>
              <div className="fc-renglon">
                <span>{f.texto}{f.enlace && <>{'. '}<Enlace {...f.enlace} /></>}</span>
                <span className="fc-meta">{f.dia}</span>
              </div>
              {f.detalle && <p className="fc-meta">{f.detalle}</p>}
            </div>
          </li>
        ))}
      </ul>
      {filas.length > A_LA_VISTA && (
        <button type="button" className="pc-mas" aria-expanded={todo} onClick={() => setTodo(!todo)}>{todo ? 'Ver menos' : 'Ver todo el historial'}</button>
      )}
    </>
  );
}
