'use client';

import { useActionState, useEffect, useRef, useState } from 'react';
import { moverEtapaForm, agregarNota, crearTarea, completarTarea, asignarLead } from '@/lib/leads-actions';
import { useTransition } from 'react';

export function Estado({ estado }) {
  if (estado?.error) return <p className="msg-error" style={{ fontSize: 13, margin: 0 }}>{estado.error}</p>;
  if (estado?.ok) return <p className="msg-ok" style={{ fontSize: 13, margin: 0 }}>{estado.ok}</p>;
  return null;
}

export function FormEtapa({ leadId, etapa, motivo, etapas, montoConfirmado }) {
  const [estado, accion, pendiente] = useActionState(moverEtapaForm, null);
  const [elegida, setElegida] = useState(etapa);
  useEffect(() => setElegida(etapa), [etapa]);
  return (
    <form action={accion} className="form-mini">
      <input type="hidden" name="lead_id" value={leadId} />
      <select name="etapa" value={elegida} onChange={(e) => setElegida(e.target.value)} aria-label="Etapa">
        {etapas.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
      </select>
      {elegida === 'perdido' && (
        <input name="motivo" defaultValue={motivo} placeholder="Motivo (opcional)" maxLength={200} aria-label="Motivo" />
      )}
      {elegida === 'ganado' && etapa !== 'ganado' && !montoConfirmado && (
        <p className="nota-meta" style={{ margin: 0 }}>Antes, cargá o confirmá el monto en Datos: el que leyó la IA es una estimación y no se informa a Meta como venta.</p>
      )}
      <button className="small primary" disabled={pendiente}>{pendiente ? 'Guardando…' : 'Guardar'}</button>
      <Estado estado={estado} />
    </form>
  );
}

export function FormNota({ leadId }) {
  const [estado, accion, pendiente] = useActionState(agregarNota, null);
  const ref = useRef(null);
  useEffect(() => { if (estado?.ok) ref.current?.reset(); }, [estado]);
  return (
    <form action={accion} ref={ref} className="form-mini">
      <input type="hidden" name="lead_id" value={leadId} />
      <textarea name="texto" rows={3} placeholder="Ej.: lo llamo el jueves, quiere visita a la mañana" maxLength={4000} aria-label="Nota" />
      <button className="small" disabled={pendiente}>{pendiente ? 'Guardando…' : 'Agregar nota'}</button>
      <Estado estado={estado} />
    </form>
  );
}

export function FormAsignar({ leadId, asignado, usuarios }) {
  const [estado, accion, pendiente] = useActionState(asignarLead, null);
  return (
    <form action={accion} className="row" style={{ gap: 6 }}>
      <input type="hidden" name="lead_id" value={leadId} />
      <select name="asignado_a" defaultValue={asignado || ''} aria-label="Asignado a">
        <option value="">Sin asignar</option>
        {usuarios.map((u) => <option key={u.id} value={u.id}>{u.nombre}</option>)}
      </select>
      <button className="small" disabled={pendiente}>{pendiente ? '…' : 'Asignar'}</button>
      <Estado estado={estado} />
    </form>
  );
}

// Fecha local (Argentina) en formato AAAA-MM-DD, corrida `dias` dias desde hoy.
function diaMas(dias) {
  const ar = new Date(new Date().toLocaleString('en-US', { timeZone: 'America/Argentina/Buenos_Aires' }));
  ar.setDate(ar.getDate() + dias);
  return `${ar.getFullYear()}-${String(ar.getMonth() + 1).padStart(2, '0')}-${String(ar.getDate()).padStart(2, '0')}`;
}

export function FormTarea({ leadId }) {
  const [estado, accion, pendiente] = useActionState(crearTarea, null);
  const [vence, setVence] = useState(diaMas(1));
  const ref = useRef(null);
  useEffect(() => { if (estado?.ok) { ref.current?.reset(); setVence(diaMas(1)); } }, [estado]);
  const atajos = [['Hoy', 0], ['Mañana', 1], ['En 3 días', 3], ['En una semana', 7]];
  return (
    <form action={accion} ref={ref} className="form-mini">
      <input type="hidden" name="lead_id" value={leadId} />
      <input name="texto" placeholder="Ej.: llamarlo para la demo" maxLength={300} aria-label="Tarea" />
      <div className="tarea-fecha">
        <input type="date" name="vence" value={vence} onChange={(e) => setVence(e.target.value)} aria-label="Para cuándo" />
        {atajos.map(([t, d]) => (
          <button key={t} type="button" className={`small${vence === diaMas(d) ? ' primary' : ''}`} onClick={() => setVence(diaMas(d))}>{t}</button>
        ))}
      </div>
      <button className="small" disabled={pendiente}>{pendiente ? 'Guardando…' : 'Agendar'}</button>
      <Estado estado={estado} />
    </form>
  );
}

const fmtVence = (v) => {
  const s = typeof v === 'string' ? v.slice(0, 10) : new Date(v).toISOString().slice(0, 10);
  const [a, m, d] = s.split('-');
  return `${d}/${m}${a === String(new Date().getFullYear()) ? '' : '/' + a.slice(2)}`;
};

// Lista de tareas con tilde para marcarlas hechas. conLead: muestra a quien corresponde.
export function ListaTareas({ tareas, conLead = false }) {
  const [, start] = useTransition();
  const [hechas, setHechas] = useState({});
  if (!tareas.length) return <p className="sub" style={{ margin: 0, fontSize: 13 }}>Sin tareas pendientes.</p>;
  return (
    <ul className="tareas">
      {tareas.map((t) => {
        const hecha = hechas[t.id] ?? Boolean(t.hecha_en);
        return (
          <li key={t.id} className={`${hecha ? 'hecha' : ''}${!hecha && t.vencida ? ' vencida' : ''}${!hecha && t.hoy ? ' hoy' : ''}`}>
            <label>
              <input
                type="checkbox"
                checked={hecha}
                onChange={(e) => {
                  const v = e.target.checked;
                  setHechas((x) => ({ ...x, [t.id]: v }));
                  start(async () => { const r = await completarTarea(t.id, v); if (r?.error) setHechas((x) => ({ ...x, [t.id]: !v })); });
                }}
              />
              <span>
                <span className="tarea-texto">{t.texto}</span>
                <span className="nota-meta">
                  {t.vencida && !hecha ? 'Vencida · ' : t.hoy && !hecha ? 'Hoy · ' : ''}{fmtVence(t.vence)}
                  {conLead && <> · <a href={`/ventas/bandeja?lead=${t.lead_id}`}>{t.lead_nombre}{t.empresa ? ` (${t.empresa})` : ''}</a></>}
                </span>
              </span>
            </label>
          </li>
        );
      })}
    </ul>
  );
}
