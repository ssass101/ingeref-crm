'use client';

import { useEffect, useRef, useState, useTransition } from 'react';
import Link from 'next/link';
import { guardarAgente } from '@/lib/agente-actions';
import { ESTILO, LARGO_MAXIMO, PRUEBA, RECONTACTO_MAX_HORAS } from '@/lib/agente';
import { AYUDA } from '@/lib/ayudas';
import Icono from '../../../Icono';
import Ayuda from '../../Ayuda';

const ICONO = { b2b: 'empresa', b2c: 'hogar' };
const CIERRE = {
  bot: 'Creyó que hablaba con un contestador automático: no contesta.',
  corte_insulto: 'Cortó la charla por insultos: no contesta más.',
  corte_no_cliente: 'Cortó la charla porque no es un cliente: no contesta más.',
};

export default function Pantalla({ perfil, inicial, agentes, cambio, prueba }) {
  const [ajustes, setAjustes] = useState(inicial);
  const [guardado, setGuardado] = useState(inicial);
  const [estado, setEstado] = useState(null);
  const [pendiente, startTransition] = useTransition();
  const tocado = JSON.stringify(ajustes) !== JSON.stringify(guardado);

  useEffect(() => {
    if (!tocado) return undefined;
    const avisar = (e) => e.preventDefault();
    window.addEventListener('beforeunload', avisar);
    return () => window.removeEventListener('beforeunload', avisar);
  }, [tocado]);

  const poner = (k) => (e) => { setEstado(null); setAjustes({ ...ajustes, [k]: e.target.value }); };
  const ponerEstilo = (k) => (e) => {
    const { [k]: _, ...resto } = ajustes.estilo;
    setEstado(null);
    setAjustes({ ...ajustes, estilo: e.target.value ? { ...resto, [k]: e.target.value } : resto });
  };
  const guardar = (e) => {
    e.preventDefault();
    const enviados = ajustes;
    startTransition(async () => {
      const r = await guardarAgente(perfil, enviados).catch(() => ({ error: 'No se pudo guardar. Revisá la conexión y probá de nuevo.' }));
      setEstado(r);
      if (r.ok) setGuardado(enviados);
    });
  };
  const area = (k, filas, placeholder) => (
    <textarea rows={filas} maxLength={LARGO_MAXIMO[k]} value={ajustes[k]} onChange={poner(k)} placeholder={placeholder} />
  );

  return (
    <>
      <nav className="em-tabs" aria-label="Agentes">
        {agentes.map((a) => (
          <Link
            key={a.perfil} href={`/admin/agente?a=${a.perfil}`} className={`chip${a.perfil === perfil ? ' activo' : ''}`}
            aria-current={a.perfil === perfil ? 'page' : undefined}
            onClick={(e) => { if (tocado && a.perfil !== perfil && !window.confirm('Hay cambios sin guardar. ¿Salir igual?')) e.preventDefault(); }}
          >
            <Icono nombre={ICONO[a.perfil] || 'embudo'} size={14} />{a.nombre}
          </Link>
        ))}
      </nav>

      <div className="ag">
        <form onSubmit={guardar} className="ag-form">
          <section className="card">
            <h2 className="con-icono"><Icono nombre="mensaje" size={17} />Cómo habla<Ayuda tema="el estilo" texto={AYUDA.estilo} /></h2>
            <div className="grid cols-2">
              {Object.entries(ESTILO).map(([k, { nombre, opciones }]) => (
                <label key={k}>{nombre}
                  <select value={ajustes.estilo[k] || ''} onChange={ponerEstilo(k)}>
                    <option value="">Según las instrucciones</option>
                    {opciones.map((o) => <option key={o}>{o}</option>)}
                  </select>
                </label>
              ))}
            </div>
          </section>

          <section className="card ag-campos">
            <h2 className="con-icono"><Icono nombre="datos" size={17} />Qué sabe<Ayuda tema="lo que sabe el agente" texto={AYUDA.conocimiento} /></h2>
            <label>Información del negocio <span className="hint">Servicios, zonas, forma de trabajo, preguntas frecuentes</span>
              {area('informacion', 14, 'Todavía no hay nada cargado: ante cualquier pregunta puntual, el agente dice que lo confirma el equipo.')}
            </label>
            <label>Respuestas fijas <span className="hint">Datos que tiene que decir siempre igual. Uno por renglón</span>
              {area('respuestas_fijas', 3, 'Ej.: El horario de atención es de lunes a viernes de 9 a 18 h.')}
            </label>
            <label>Temas que no trata <span className="hint">Si preguntan por esto, lo deriva al equipo</span>
              {area('temas_no_tratar', 2, 'Ej.: descuentos, reclamos de obra')}
            </label>
          </section>

          <details className="card ag-campos">
            <summary>Avanzado <span className="nota-meta">Instrucciones completas y mensaje de recontacto</span></summary>
            <label>Instrucciones <span className="hint">Qué averigua, cuándo pasa el contacto al equipo y qué no hace. No borres lo que está entre [[corchetes]]: es lo que lee el CRM</span>
              {area('system_prompt', 18)}
            </label>
            <label>Mensaje de recontacto <span className="hint">Se manda una sola vez, si el cliente deja de contestar</span>
              {area('recontacto_texto', 2)}
            </label>
            <label className="ag-horas">Horas de espera <span className="hint">0 para no mandarlo</span>
              <input type="number" min={0} max={RECONTACTO_MAX_HORAS} value={ajustes.recontacto_horas} onChange={poner('recontacto_horas')} />
            </label>
          </details>

          <div className="ag-pie">
            <button className="primary" disabled={pendiente || !tocado}>{pendiente ? 'Guardando…' : 'Guardar y aplicar'}</button>
            <span role="status">
              {estado?.error ? <span className="msg-error">{estado.error}</span>
                : estado?.ok && !tocado ? <span className="msg-ok">{estado.ok}</span>
                  : <span className="nota-meta">{tocado ? 'Hay cambios sin guardar. Con los clientes sigue la versión anterior.' : cambio}</span>}
            </span>
          </div>
        </form>

        <Prueba perfil={perfil} ajustes={ajustes} activa={prueba} />
      </div>
    </>
  );
}

function Prueba({ perfil, ajustes, activa }) {
  const [mensajes, setMensajes] = useState([]);
  const [ficha, setFicha] = useState(null);
  const [texto, setTexto] = useState('');
  const [esperando, setEsperando] = useState(false);
  const [error, setError] = useState('');
  const vuelta = useRef(0); // descarta la respuesta de una prueba que ya se reinició
  const scroll = useRef(null);
  const cierre = CIERRE[mensajes.at(-1)?.marca];

  useEffect(() => { scroll.current?.scrollTo({ top: scroll.current.scrollHeight }); }, [mensajes, esperando]);

  const reiniciar = () => {
    vuelta.current++;
    setMensajes([]); setFicha(null); setEsperando(false); setError('');
  };

  const enviar = async (e) => {
    e?.preventDefault();
    const t = texto.trim();
    if (!t || esperando || cierre) return;
    const n = vuelta.current;
    const charla = [...mensajes, { rol: 'cliente', texto: t }];
    setMensajes(charla); setTexto(''); setError(''); setEsperando(true);
    let r;
    try {
      const res = await fetch('/api/agente/probar', {
        method: 'POST', headers: { 'content-type': 'application/json' },
        body: JSON.stringify({ perfil, ajustes, mensajes: charla }),
      });
      r = await res.json();
    } catch {
      r = { error: 'Se cortó la conexión. Probá de nuevo.' };
    }
    if (n !== vuelta.current) return;
    setEsperando(false);
    if (r.error) {
      // El mensaje vuelve a la caja, para mandarlo de nuevo sin escribirlo otra vez.
      setMensajes(mensajes); setTexto((nuevo) => nuevo || t); setError(r.error);
      return;
    }
    setMensajes([...charla, r.respuesta]);
    setFicha(r.ficha);
  };

  return (
    <section className="card ag-prueba" aria-label="Chat de prueba">
      <header>
        <h2 className="con-icono"><Icono nombre="agente" size={17} />Probar<Ayuda tema="el chat de prueba" texto={AYUDA.probar} /></h2>
        <button type="button" className="small" onClick={reiniciar} disabled={!mensajes.length && !error}>Empezar de nuevo</button>
      </header>
      <div className="chat-scroll" ref={scroll} aria-live="polite">
        <p className="msg-dia">Prueba interna: no sale por WhatsApp ni crea contactos</p>
        {!mensajes.length && <p className="ag-vacio">Escribí como si fueras un cliente. Contesta con lo que ves en pantalla, aunque no lo hayas guardado.</p>}
        {mensajes.map((m, i) => m.texto && (
          <div key={i} className={`msg ${m.rol === 'cliente' ? 'in' : 'out'}`}>
            {m.rol === 'agente' && <div className="msg-quien"><Icono nombre="agente" size={12} />Agente</div>}
            <div className="msg-texto">{m.texto}</div>
          </div>
        ))}
        {esperando && <p className="nota-meta">El agente está escribiendo…</p>}
        {cierre && <p className="msg-dia">{cierre}</p>}
      </div>
      <form className="bj-caja" onSubmit={enviar}>
        {!activa && <p className="bj-aviso"><Icono nombre="alerta" size={16} /><span>Para probar falta la clave de Claude (ANTHROPIC_API_KEY) en el servidor.</span></p>}
        {error && <p className="bj-aviso" role="alert"><Icono nombre="alerta" size={16} /><span>{error}</span></p>}
        <textarea
          rows={1} maxLength={PRUEBA.largo} aria-label="Mensaje de prueba" placeholder="Escribí como si fueras un cliente" value={texto}
          disabled={!activa || Boolean(cierre)} onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey && !e.nativeEvent.isComposing) { e.preventDefault(); enviar(); } }}
        />
        <button className="primary" disabled={!activa || esperando || Boolean(cierre) || !texto.trim()}>Enviar</button>
      </form>
      {ficha && (
        <div className="ag-ficha">
          <strong>Lo que anotaría en el CRM</strong>
          <dl>
            <dt>Línea de negocio</dt><dd>{ficha.linea || 'Sin definir'}</dd>
            {ficha.datos.map((d) => <div key={d.nombre}><dt>{d.nombre}</dt><dd>{d.valor}</dd></div>)}
            <dt>Etapa</dt>
            <dd>{{ nuevo: 'Nuevo', calificado: 'Calificado: avisaría al equipo', perdido: 'Perdido' }[ficha.etapa] || ficha.etapa}</dd>
          </dl>
        </div>
      )}
    </section>
  );
}
