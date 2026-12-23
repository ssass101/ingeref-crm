'use client';

import { startTransition, useActionState, useEffect, useRef, useState } from 'react';
import { guardarCampos, crearCampo, editarCampo, borrarCampo, crearEmbudo, editarEmbudo } from '@/lib/embudos-actions';
import {
  AMBITOS, AMBITO_LABEL, MODOS, MODO_LABEL, PLANTILLAS, PREGUNTAS_RECOMENDADAS, TIPOS, TIPO_LABEL, contarPreguntas,
} from '@/lib/campos';
import Icono from '../../../Icono';

// Envía sin que React vacíe el formulario: si hay un error, lo escrito queda.
const enviar = (accion) => (e) => {
  e.preventDefault();
  const fd = new FormData(e.currentTarget);
  startTransition(() => accion(fd));
};

const Estado = ({ estado }) => (
  <span role="status">
    {estado?.error && <span className="msg-error">{estado.error}</span>}
    {estado?.ok && <span className="msg-ok">{estado.ok}</span>}
  </span>
);

function Campo({ c, modo, onModo }) {
  return (
    <div className={`em-campo${modo === 'apagado' ? ' apagado' : ''}`}>
      <div>
        <label htmlFor={`m-${c.clave}`}>{c.nombre}</label>
        {c.propio && <span className="badge">Propio</span>}
        <p>{c.instruccion}{c.tipo === 'lista' && ` Opciones: ${c.opciones.join(', ')}.`}</p>
      </div>
      {c.fijo ? (
        <span className="em-fijo" id={`m-${c.clave}`}>Se pide siempre</span>
      ) : (
        <select id={`m-${c.clave}`} name={`m_${c.clave}`} className={`em-modo ${modo}`} value={modo} onChange={(e) => onModo(e.target.value)}>
          {MODOS.map((m) => <option key={m} value={m}>{MODO_LABEL[m]}</option>)}
        </select>
      )}
    </div>
  );
}

export function FormCampos({ embudo, campos }) {
  const [estado, accion, pendiente] = useActionState(guardarCampos, null);
  const [modos, setModos] = useState({});
  const [perfil, setPerfil] = useState({});
  const [tocado, setTocado] = useState(false);
  // Un campo recién creado llega con el modo del servidor; lo elegido acá se conserva.
  const actual = Object.fromEntries(campos.map((c) => [c.clave, modos[c.clave] ?? c.modo]));
  const cambiar = (nuevos) => { setModos({ ...modos, ...nuevos }); setTocado(true); };
  useEffect(() => { if (estado?.ok) { setModos({}); setPerfil({}); setTocado(false); } }, [estado]);
  const preguntas = contarPreguntas(actual);

  const delCatalogo = campos.filter((c) => !c.fijo && !c.propio);
  const modoEn = (p, c) => p.modos[c.clave] || 'apagado';
  const elegirPerfil = (p) => {
    const nuevos = Object.fromEntries(delCatalogo.map((c) => [c.clave, modoEn(p, c)]));
    cambiar(nuevos);
    setPerfil(nuevos);
  };

  // Los grupos salen de lo guardado o del perfil elegido, no del desplegable: si no, el dato
  // saltaría de lugar mientras se lo está cambiando.
  const sePregunta = (c) => c.fijo || (perfil[c.clave] ?? c.modo) === 'pregunta';
  const arriba = campos.filter(sePregunta);
  const resto = campos.filter((c) => !sePregunta(c));
  const apagados = resto.filter((c) => actual[c.clave] === 'apagado').length;
  const campo = (c) => <Campo key={c.clave} c={c} modo={actual[c.clave]} onModo={(m) => cambiar({ [c.clave]: m })} />;

  return (
    <form onSubmit={enviar(accion)} className="card em-form">
      <input type="hidden" name="embudo" value={embudo} />
      <fieldset className="em-grupo em-perfil">
        <legend>¿A quién le vende este embudo?</legend>
        <div className="em-plantillas">
          {Object.entries(PLANTILLAS).map(([k, p]) => {
            const puesto = delCatalogo.every((c) => actual[c.clave] === modoEn(p, c));
            return <button key={k} type="button" className={`small${puesto ? ' puesto' : ''}`} aria-pressed={puesto} onClick={() => elegirPerfil(p)}>{p.nombre}</button>;
          })}
        </div>
        <p className="nota-meta">Al elegir uno, la lista de abajo se acomoda sola. Después podés cambiar cada dato.</p>
      </fieldset>

      <fieldset className="em-grupo">
        <legend>Lo que la IA le pregunta al cliente</legend>
        <p className="nota-meta em-nota">Lo obligatorio se pide una sola vez. Si el cliente no lo quiere dar, la charla sigue y en la ficha queda «No lo quiso dar».</p>
        {arriba.map(campo)}
      </fieldset>

      <details className="em-mas">
        <summary>Más datos <span className="nota-meta">{resto.length - apagados} en uso, sin preguntarlos · {apagados} {apagados === 1 ? 'apagado' : 'apagados'}</span></summary>
        {AMBITOS.filter((a) => resto.some((c) => c.ambito === a)).map((a) => (
          <fieldset key={a} className="em-grupo">
            <legend><Icono nombre={a} size={15} />{AMBITO_LABEL[a]}</legend>
            {resto.filter((c) => c.ambito === a).map(campo)}
          </fieldset>
        ))}
      </details>

      <div className="em-pie">
        <p className={preguntas > PREGUNTAS_RECOMENDADAS ? 'em-exceso' : 'nota-meta'}>
          La IA hace {preguntas} {preguntas === 1 ? 'pregunta' : 'preguntas'}.
          {preguntas > PREGUNTAS_RECOMENDADAS && ` Con más de ${PREGUNTAS_RECOMENDADAS} la charla se alarga y puede perder clientes. Podés pasar alguna a «${MODO_LABEL.ia}».`}
        </p>
        <button className="primary" disabled={pendiente || !tocado}>{pendiente ? 'Guardando…' : 'Guardar'}</button>
        {tocado ? <span className="nota-meta">Hay cambios sin guardar.</span> : <Estado estado={estado} />}
      </div>
    </form>
  );
}

const NombreCampo = ({ valor }) => (
  <label>Nombre<input name="nombre" maxLength={60} required defaultValue={valor} placeholder="Ej.: Frigorías" /></label>
);

function CamposDelCampo({ campo = {}, tipo, conInstruccion = true }) {
  return (
    <>
      {tipo === 'lista' && (
        <label>Opciones <span className="hint">Una por renglón</span>
          <textarea name="opciones" rows={4} defaultValue={(campo.opciones || []).join('\n')} />
        </label>
      )}
      {conInstruccion && (
        <label>Qué tiene que averiguar la IA
          <input name="instruccion" maxLength={300} defaultValue={campo.instruccion} placeholder="Ej.: Potencia del equipo que pide, en frigorías" />
        </label>
      )}
    </>
  );
}

export function NuevoCampo({ embudo }) {
  const [estado, accion, pendiente] = useActionState(crearCampo, null);
  const [tipo, setTipo] = useState('texto');
  const [modo, setModo] = useState('ia');
  const caja = useRef(null);
  useEffect(() => { if (estado?.ok) { caja.current.querySelector('form').reset(); setTipo('texto'); setModo('ia'); } }, [estado]);
  return (
    <details className="card" ref={caja}>
      <summary><Icono nombre="mas" size={14} />Crear un campo</summary>
      <form onSubmit={enviar(accion)} className="stack">
        <input type="hidden" name="embudo" value={embudo} />
        <NombreCampo />
        <div className="grid cols-3">
          <label>Tipo
            <select name="tipo" value={tipo} onChange={(e) => setTipo(e.target.value)}>
              {TIPOS.map((t) => <option key={t} value={t}>{TIPO_LABEL[t]}</option>)}
            </select>
          </label>
          <label>Es un dato de
            <select name="ambito" defaultValue="oportunidad">
              {AMBITOS.map((a) => <option key={a} value={a}>{AMBITO_LABEL[a]}</option>)}
            </select>
          </label>
          <label>Quién lo completa
            <select name="modo" value={modo} onChange={(e) => setModo(e.target.value)}>
              {MODOS.filter((m) => m !== 'apagado').map((m) => <option key={m} value={m}>{MODO_LABEL[m]}</option>)}
            </select>
          </label>
        </div>
        <CamposDelCampo tipo={tipo} conInstruccion={modo !== 'equipo'} />
        <div className="row"><button className="primary" disabled={pendiente}>{pendiente ? 'Creando…' : 'Crear campo'}</button><Estado estado={estado} /></div>
      </form>
    </details>
  );
}

export function CampoPropio({ campo }) {
  const [estado, accion, pendiente] = useActionState(editarCampo, null);
  const [borrado, borrar, borrando] = useActionState(borrarCampo, null);
  return (
    <details className="card">
      <summary>{campo.nombre} <span className="nota-meta">{TIPO_LABEL[campo.tipo]} · {AMBITO_LABEL[campo.ambito]}</span></summary>
      <form onSubmit={enviar(accion)} className="stack">
        <input type="hidden" name="clave" value={campo.clave} />
        <NombreCampo valor={campo.nombre} />
        <CamposDelCampo campo={campo} tipo={campo.tipo} />
        <div className="row">
          <button className="small primary" disabled={pendiente}>{pendiente ? 'Guardando…' : 'Guardar'}</button>
          <button type="button" className="small danger" disabled={borrando} onClick={(e) => { const fd = new FormData(e.currentTarget.form); startTransition(() => borrar(fd)); }}>Borrar</button>
          <Estado estado={borrado?.error ? borrado : estado} />
        </div>
      </form>
    </details>
  );
}

export function FormEmbudo({ embudo }) {
  const [estado, accion, pendiente] = useActionState(editarEmbudo, null);
  return (
    <form onSubmit={enviar(accion)} className="stack">
      <input type="hidden" name="embudo" value={embudo.id} />
      <label>Nombre<input name="nombre" required maxLength={60} defaultValue={embudo.nombre} /></label>
      <label>Qué consultas entran acá <span className="hint">La IA lo usa para reconocerlas</span>
        <textarea name="descripcion" required rows={2} maxLength={300} defaultValue={embudo.descripcion} />
      </label>
      <p className="nota-meta" style={{ margin: 0 }}>Lo atiende el agente «{embudo.agente || embudo.perfil}». Las etapas son las mismas en todos los embudos.</p>
      <label className="row em-activo" style={{ gap: 8 }}>
        <input type="checkbox" name="activo" defaultChecked={embudo.activo} />Activo
        <span className="hint">Si lo apagás, no entran contactos nuevos y los que ya tiene se conservan.</span>
      </label>
      <div className="row"><button className="primary" disabled={pendiente}>{pendiente ? 'Guardando…' : 'Guardar'}</button><Estado estado={estado} /></div>
    </form>
  );
}

export function NuevoEmbudo({ agentes }) {
  const [estado, accion, pendiente] = useActionState(crearEmbudo, null);
  const [agente, setAgente] = useState('nuevo');
  return (
    <form onSubmit={enviar(accion)} className="stack">
      <label>Nombre<input name="nombre" required maxLength={60} placeholder="Ej.: Snowfall" /></label>
      <label>Qué consultas entran acá <span className="hint">La IA lo usa para reconocerlas</span>
        <textarea name="descripcion" required rows={2} maxLength={300} />
      </label>
      <div className="grid cols-2">
        <label>¿A quién le vende?
          <select name="plantilla" defaultValue="empresas">
            {Object.entries(PLANTILLAS).map(([k, p]) => <option key={k} value={k}>{p.nombre}</option>)}
          </select>
        </label>
        <label>Agente que lo atiende
          <select name="agente" value={agente} onChange={(e) => setAgente(e.target.value)}>
            <option value="nuevo">Uno nuevo, solo para este embudo</option>
            {agentes.map((a) => <option key={a.perfil} value={a.perfil}>{a.nombre}</option>)}
          </select>
        </label>
      </div>
      <p className="nota-meta" style={{ margin: 0 }}>
        {agente === 'nuevo'
          ? 'El agente nuevo queda listo con las reglas generales. Empieza a contestar cuando la agencia le conecta su número de WhatsApp.'
          : 'Usa el mismo número de WhatsApp que ese agente, que decide por la charla en qué embudo va cada consulta.'}
      </p>
      <div className="row"><button className="primary" disabled={pendiente}>{pendiente ? 'Creando…' : 'Crear embudo'}</button><Estado estado={estado} /></div>
    </form>
  );
}
