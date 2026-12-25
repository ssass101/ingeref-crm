'use client';

import { useState, useTransition } from 'react';
import { completarTarea } from '@/lib/leads-actions';
import { FormTarea } from '../../Formularios';

// Lo único destacado de la ficha: la próxima tarea de esta persona o, si no hay, agendar una.
export default function ProximoPaso({ leadId, tarea }) {
  const [agendando, setAgendando] = useState(false);
  const [error, setError] = useState('');
  const [pendiente, start] = useTransition();
  const hecha = () => start(async () => setError((await completarTarea(tarea.id, true))?.error || ''));
  const cuando = tarea && [tarea.vencida ? `Venció el ${tarea.dia}` : `Próximo paso: ${tarea.dia}`, tarea.responsable].filter(Boolean).join(', ');
  return (
    <section className={`fc-paso${tarea?.vencida ? ' vencida' : ''}`} aria-label="Próximo paso">
      <div className="fc-paso-txt">
        <p>{cuando || 'Sin próximo paso'}</p>
        <h2>{tarea ? tarea.texto : 'Agendá una tarea para no perder el seguimiento'}</h2>
        {error && <p role="alert">{error}</p>}
      </div>
      {tarea && <button type="button" disabled={pendiente} onClick={hecha}>{pendiente ? 'Guardando…' : 'Marcar como hecho'}</button>}
      {!tarea && !agendando && <button type="button" onClick={() => setAgendando(true)}>Agendar tarea</button>}
      {agendando && <div className="fc-paso-form"><FormTarea leadId={leadId} /></div>}
    </section>
  );
}
