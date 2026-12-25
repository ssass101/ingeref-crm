'use client';

import { startTransition, useActionState, useEffect, useState, useTransition } from 'react';
import Link from 'next/link';
import { guardarDatosLead, confirmarDato, crearLeadManual, crearOportunidad } from '@/lib/leads-actions';
import { AMBITOS, AMBITO_LABEL } from '@/lib/campos';
import { Estado } from './Formularios';
import Icono from '../../Icono';

// Los datos de un contacto, su empresa y su oportunidad. Qué campos aparecen depende del
// embudo (Administración > Embudos y datos); acá no hay ninguno escrito a mano.

// Envía sin que React vacíe el formulario: si hay un error, lo escrito queda.
const enviar = (accion) => (e) => {
  e.preventDefault();
  const fd = new FormData(e.currentTarget);
  startTransition(() => accion(fd));
};

function mostrar(c) {
  if (c.tipo === 'numero') return Number(c.valor).toLocaleString('es-AR', { maximumFractionDigits: 2 });
  if (c.tipo === 'fecha') return c.valor.split('-').reverse().join('/');
  return c.valor;
}

function Entrada({ c }) {
  const props = { name: `d_${c.clave}`, defaultValue: c.valor ?? '' };
  if (c.tipo === 'lista') {
    const opciones = c.valor && !c.opciones.includes(c.valor) ? [c.valor, ...c.opciones] : c.opciones;
    return (
      <select {...props}>
        <option value="">Sin dato</option>
        {opciones.map((o) => <option key={o} value={o}>{o}</option>)}
      </select>
    );
  }
  if (c.tipo === 'fecha') return <input type="date" {...props} />;
  if (c.tipo === 'numero') return <input inputMode="decimal" {...props} defaultValue={(c.valor ?? '').replace('.', ',')} />;
  return <input type={c.clave === 'email' ? 'email' : 'text'} maxLength={500} {...props} />;
}

const original = (c) => (c.tipo === 'numero' ? (c.valor ?? '').replace('.', ',') : c.valor ?? '');

function Grupos({ campos, children }) {
  return AMBITOS.map((a) => {
    const suyos = campos.filter((c) => c.ambito === a);
    if (!suyos.length) return null;
    return (
      <div key={a} className="dt-grupo">
        <div className="dt-sub"><Icono nombre={a} size={13} />{AMBITO_LABEL[a]}</div>
        {children(suyos, a)}
      </div>
    );
  });
}

const Campos = ({ campos }) => (
  <Grupos campos={campos}>
    {(suyos) => suyos.map((c) => (
      <label key={c.clave}>{c.nombre}
        <Entrada c={c} />
        {/* Con qué valor se abrió: solo se guarda lo que la persona cambió. */}
        <input type="hidden" name={`o_${c.clave}`} value={original(c)} />
      </label>
    ))}
  </Grupos>
);

const SelectLinea = ({ embudos, ...props }) => (
  <select name="linea" {...props}>
    <option value="">Sin definir</option>
    {embudos.map((e) => <option key={e.id} value={e.id}>{e.nombre}</option>)}
  </select>
);

function Dato({ leadId, c }) {
  const [abierto, setAbierto] = useState(false);
  const [error, setError] = useState('');
  const [pendiente, start] = useTransition();
  const f = c.fuente || {};
  const deIA = Boolean(c.valor) && f.por === 'ia';
  return (
    <div className="dt-fila">
      <dt>{c.nombre}</dt>
      <dd>
        {c.valor ? <span className="dt-valor">{mostrar(c)}</span> : <span className="nota-meta">No lo quiso dar</span>}
        {deIA && (
          <button type="button" className="dt-ia" aria-expanded={abierto} aria-label={`${c.nombre}: lo cargó la IA. Ver de dónde salió`} onClick={() => setAbierto(!abierto)}>
            <Icono nombre="agente" size={11} />IA
          </button>
        )}
        {deIA && abierto && (
          <span className="dt-cita">
            {f.cita ? <q>{f.cita}</q> : <span>Lo anotó el agente durante la charla.</span>}
            <button
              type="button" className="small" disabled={pendiente}
              onClick={() => start(async () => setError((await confirmarDato(leadId, c.clave, c.valor))?.error || ''))}
            >
              {pendiente ? 'Confirmando…' : 'Confirmar'}
            </button>
            {error && <span className="msg-error">{error}</span>}
          </span>
        )}
      </dd>
    </div>
  );
}

function Editor({ leadId, linea, campos, embudos, cerrar }) {
  const [estado, accion, pendiente] = useActionState(guardarDatosLead, null);
  // Foto de los datos al abrir: si la IA completa algo mientras tanto, no se mezcla.
  const [foto] = useState({ linea: linea || '', campos });
  useEffect(() => { if (estado?.ok) cerrar(); }, [estado, cerrar]);
  return (
    <form onSubmit={enviar(accion)} className="form-mini">
      <input type="hidden" name="lead_id" value={leadId} />
      <input type="hidden" name="o_linea" value={foto.linea} />
      <label>Línea de negocio<SelectLinea embudos={embudos} defaultValue={foto.linea} /></label>
      <Campos campos={foto.campos} />
      <div className="row" style={{ gap: 6 }}>
        <button className="small primary" disabled={pendiente}>{pendiente ? 'Guardando…' : 'Guardar datos'}</button>
        <button type="button" className="small" onClick={cerrar}>Cancelar</button>
      </div>
      <Estado estado={estado} />
    </form>
  );
}

// verColega: adónde lleva el nombre de otro contacto de la misma empresa.
export function FichaDatos({ leadId, linea, campos, embudos, colegas, verColega = '/ventas/bandeja?lead=' }) {
  const [editando, setEditando] = useState(false);
  const [cerrar] = useState(() => () => setEditando(false));
  if (editando) return <Editor {...{ leadId, linea, campos, embudos, cerrar }} />;
  const faltan = campos.filter((c) => c.modo === 'pregunta' && !c.valor && !c.rechazado);
  return (
    <>
      <Grupos campos={campos.filter((c) => c.valor || c.rechazado)}>
        {(suyos, a) => (
          <>
            <dl className="dt">{suyos.map((c) => <Dato key={c.clave} leadId={leadId} c={c} />)}</dl>
            {a === 'empresa' && colegas.length > 0 && (
              <p className="nota-meta" style={{ margin: 0 }}>
                Otros contactos:{' '}
                {colegas.map((x, i) => (
                  <span key={x.id}>{i ? ', ' : ''}<Link href={`${verColega}${x.id}`}>{x.nombre}</Link>{x.cargo ? ` (${x.cargo})` : ''}</span>
                ))}
              </p>
            )}
          </>
        )}
      </Grupos>
      {faltan.length > 0 && <p className="nota-meta" style={{ margin: 0 }}>Falta averiguar: {faltan.map((c) => c.nombre.toLowerCase()).join(', ')}.</p>}
      <button type="button" className="small" onClick={() => setEditando(true)}>Editar datos</button>
    </>
  );
}

// Los datos de un vistazo, sin editar: los que faltan quedan plegados.
export function DatosResumen({ campos }) {
  const [todos, setTodos] = useState(false);
  const llenos = campos.filter((c) => c.valor);
  const vacios = campos.filter((c) => !c.valor);
  return (
    <>
      {llenos.length === 0 && <p className="nota-meta" style={{ margin: 0 }}>Todavía no hay datos cargados.</p>}
      <dl className="dt">
        {llenos.map((c) => <div key={c.clave} className="dt-fila"><dt>{c.nombre}</dt><dd>{mostrar(c)}</dd></div>)}
        {todos && vacios.map((c) => (
          <div key={c.clave} className="dt-fila"><dt>{c.nombre}</dt><dd className="apagado">{c.rechazado ? 'No lo quiso dar' : 'Sin dato'}</dd></div>
        ))}
      </dl>
      {vacios.length > 0 && (
        <button type="button" className="pc-mas" aria-expanded={todos} onClick={() => setTodos(!todos)}>
          {todos ? 'Ocultar los datos sin completar' : `Mostrar ${vacios.length} ${vacios.length === 1 ? 'dato' : 'datos'} sin completar`}
        </button>
      )}
    </>
  );
}

export function FormNuevoLead({ etapas, embudos, campos }) {
  const [estado, accion, pendiente] = useActionState(crearLeadManual, null);
  const [linea, setLinea] = useState('');
  const suyos = campos[linea] || campos[''];
  const principal = (c) => c.fijo || c.modo === 'pregunta';
  const resto = suyos.filter((c) => !principal(c));
  return (
    <form onSubmit={enviar(accion)} className="card form-mini" style={{ maxWidth: 520 }}>
      <label>Línea de negocio<SelectLinea embudos={embudos} value={linea} onChange={(e) => setLinea(e.target.value)} /></label>
      <Campos campos={suyos.filter(principal)} />
      {resto.length > 0 && (
        <details>
          <summary className="dt-mas">Más datos</summary>
          <div className="form-mini" style={{ marginTop: 8 }}><Campos campos={resto} /></div>
        </details>
      )}
      <label>Etapa
        <select name="etapa" defaultValue="nuevo">
          {etapas.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
        </select>
      </label>
      <button className="primary" disabled={pendiente}>{pendiente ? 'Creando…' : 'Crear contacto'}</button>
      <Estado estado={estado} />
    </form>
  );
}

export function FormOportunidad({ leadId, embudos }) {
  const [estado, accion, pendiente] = useActionState(crearOportunidad, null);
  return (
    <details>
      <summary className="dt-mas">Nueva oportunidad</summary>
      <form onSubmit={enviar(accion)} className="form-mini" style={{ marginTop: 8 }}>
        <input type="hidden" name="lead_id" value={leadId} />
        <p className="nota-meta" style={{ margin: 0 }}>Otro pedido de la misma persona. Los mensajes nuevos de la charla pasan a contar para este.</p>
        <label>Línea de negocio<SelectLinea embudos={embudos} defaultValue="" /></label>
        <label>Qué necesita<input name="necesidad" maxLength={500} /></label>
        <button className="small" disabled={pendiente}>{pendiente ? 'Creando…' : 'Crear oportunidad'}</button>
        <Estado estado={estado} />
      </form>
    </details>
  );
}
