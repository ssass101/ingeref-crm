'use client';

import Link from 'next/link';
import { useCallback, useEffect, useRef, useState, useTransition } from 'react';
import { enviarMensaje, pausarAgente, retomarAgente } from '@/lib/leads-actions';
import { fmtHora, fmtDia, diaKey, fmtFecha } from '@/lib/format';
import Icono from '../../../Icono';
import Semaforo from '../Semaforo';
import Ayuda from '../../Ayuda';
import { Avatar, Cuenta, Etapa, Linea } from '../Pastillas';
import { AYUDA } from '@/lib/ayudas';

const CADA_MS = 5000;
const TITULO = 'Bandeja · Ingeref';

function cuando(ts) {
  if (!ts) return '';
  const d = new Date(ts);
  return diaKey(d) === diaKey(new Date()) ? fmtHora(d) : fmtFecha(d).slice(0, 5);
}

export default function Bandeja({ listaInicial, leadId, cuentasIniciales, cuentaId, linea, nombre, mensajesIniciales, estadoInicial, etapaLabels, lineaLabels, filtros = {}, configurada, manual }) {
  const [lista, setLista] = useState(listaInicial);
  const [cuentas, setCuentas] = useState(cuentasIniciales);
  const [mensajes, setMensajes] = useState(mensajesIniciales);
  const [estado, setEstado] = useState(estadoInicial);
  const [texto, setTexto] = useState('');
  const [busca, setBusca] = useState('');
  const [error, setError] = useState('');
  const [enviando, startEnvio] = useTransition();
  const [, startPausa] = useTransition();
  const scrollRef = useRef(null);
  const ultimoId = useRef(mensajesIniciales.at(-1)?.id || 0);

  const refrescar = useCallback(async () => {
    try {
      const qs = new URLSearchParams();
      if (leadId) { qs.set('lead', leadId); qs.set('despues', ultimoId.current); }
      if (filtros.linea) qs.set('linea', filtros.linea);
      if (filtros.asignado) qs.set('asignado', filtros.asignado);
      if (filtros.canal) qs.set('canal', filtros.canal);
      const r = await fetch(`/api/ventas/bandeja?${qs}`, { cache: 'no-store' });
      if (!r.ok) return;
      const d = await r.json();
      setLista(d.lista || []);
      if (d.cuentas) setCuentas(d.cuentas);
      if (d.chat && d.chat.leadId === leadId) {
        setEstado(d.chat.estado);
        if (d.chat.mensajes?.length) {
          setMensajes((prev) => {
            const vistos = new Set(prev.map((m) => m.id));
            const nuevos = d.chat.mensajes.filter((m) => !vistos.has(m.id));
            return nuevos.length ? [...prev, ...nuevos] : prev;
          });
          ultimoId.current = Math.max(ultimoId.current, ...d.chat.mensajes.map((m) => m.id));
        }
      }
    } catch { /* sin red: se reintenta en el proximo ciclo */ }
  }, [leadId, filtros.linea, filtros.asignado, filtros.canal]);

  useEffect(() => {
    const t = setInterval(() => { if (!document.hidden) refrescar(); }, CADA_MS);
    const alVolver = () => { if (!document.hidden) refrescar(); };
    document.addEventListener('visibilitychange', alVolver);
    return () => { clearInterval(t); document.removeEventListener('visibilitychange', alVolver); };
  }, [refrescar]);

  // Mensajes sin leer en el titulo de la pestaña.
  useEffect(() => {
    const n = lista.reduce((a, l) => a + (l.id === leadId ? 0 : l.sin_leer || 0), 0);
    document.title = n ? `(${n}) ${TITULO}` : TITULO;
    return () => { document.title = 'Ingeref'; };
  }, [lista, leadId]);

  // Baja sola al llegar mensajes, salvo que estes leyendo mas arriba.
  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    if (el.scrollHeight - el.scrollTop - el.clientHeight < 160) el.scrollTop = el.scrollHeight;
  }, [mensajes]);
  useEffect(() => { const el = scrollRef.current; if (el) el.scrollTop = el.scrollHeight; }, [leadId]);

  function enviar(e) {
    e?.preventDefault();
    const t = texto.trim();
    if (!t || enviando) return;
    setError('');
    startEnvio(async () => {
      const r = await enviarMensaje(leadId, t);
      if (r?.ok) {
        setTexto('');
        if (r.aviso) setError(r.aviso);
        await refrescar();
      } else {
        setError(r?.error || 'No se pudo mandar.');
        if (r?.fueraDeVentana) await refrescar();
      }
    });
  }

  function pausa(horas) {
    startPausa(async () => {
      const r = horas === 'retomar' ? await retomarAgente(leadId) : await pausarAgente(leadId, horas);
      if (r?.error) setError(r.error);
      await refrescar();
    });
  }

  const b = busca.trim().toLowerCase();
  const bDig = b.replace(/\D/g, '');
  const visibles = !b ? lista : lista.filter((l) =>
    [l.nombre, l.empresa, l.telefono, l.ultimo_texto].some((v) => (v || '').toLowerCase().includes(b)) ||
    (bDig.length >= 3 && (l.telefono || '').replace(/\D/g, '').includes(bDig)));

  const actual = lista.find((l) => l.id === leadId);
  const pausado = estado && (estado.pausaIndefinida || estado.pausaHasta);
  const ventana = estado?.ventanaAbierta;
  let ultimoDia = null;

  return (
    <>
      <nav className="bandeja-lista card" aria-label="Charlas">
        <div className="bj-busca">
          <input type="search" value={busca} onChange={(e) => setBusca(e.target.value)} placeholder="Buscar nombre, teléfono o texto" aria-label="Buscar charla" />
        </div>
        {lista.length === 0 && (
          <div className="kb-vacio kb-nuevo"><Icono nombre="bandeja" size={24} />{filtros.linea || filtros.asignado || filtros.canal ? 'Ninguna charla coincide con los filtros.' : 'Todavía no hay charlas. Cuando alguien escriba por WhatsApp o Instagram, aparece acá.'}</div>
        )}
        {lista.length > 0 && visibles.length === 0 && <div className="kb-vacio kb-nuevo"><Icono nombre="bandeja" size={24} />Nada coincide con la búsqueda.</div>}
        {visibles.map((l) => (
          <Link
            key={l.id}
            href={`/ventas/bandeja?${new URLSearchParams({ ...filtros, lead: l.id })}`}
            className={`bj-item${l.id === leadId ? ' activo' : ''}`}
            aria-current={l.id === leadId ? 'true' : undefined}
          >
            <Avatar nombre={l.nombre} etapa={l.etapa} canal={l.canal} />
            <div className="bj-cuerpo">
            <div className="bj-top">
              <strong className="bj-nombre">{l.nombre || l.telefono || 'Sin nombre'}</strong>
              <span className="bj-hora">{cuando(l.ultimo_ts)}</span>
            </div>
            <div className="bj-medio">
              <span className="bj-prev">{l.ultima_direccion === 'saliente' ? 'Vos/Agente: ' : ''}{l.ultimo_texto}</span>
              {l.sin_leer > 0 && l.id !== leadId && <span className="bj-badge">{l.sin_leer}</span>}
            </div>
            <div className="bj-etapa">
              <Etapa etapa={l.etapa} label={etapaLabels[l.etapa]} />
              {l.linea && <Linea linea={l.linea} label={lineaLabels[l.linea]} />}
            </div>
            <div className="bj-etapa">
              <Cuenta cuenta={cuentas[l.account_id]} canal={l.canal} corta />
              <span className={`dato-icono${l.asignado_nombre ? '' : ' apagado'}`}><Icono nombre="responsable" size={13} />{l.asignado_nombre || 'Sin asignar'}</span>
              {l.sem?.color && <Semaforo s={l.sem} corto />}
            </div>
            </div>
          </Link>
        ))}
      </nav>

      <section className="bandeja-chat card" aria-label="Conversación">
        {!leadId ? (
          <div className="kb-vacio kb-nuevo bj-sin-charla">
            <Icono nombre={manual ? 'manual' : 'mensaje'} size={28} />
            {manual ? 'Este contacto se cargó a mano: no tiene charla de WhatsApp ni de Instagram.' : 'Elegí una charla de la lista para leerla y contestar.'}
          </div>
        ) : (
          <>
            <header className="bj-chat-head">
              <div className="quien">
                <Avatar nombre={nombre} etapa={actual?.etapa} />
                <div>
                  <strong>{nombre}</strong>
                  <div className="bj-etapa">
                    <Cuenta cuenta={cuentas[cuentaId]} canal={actual?.canal} />
                    <Linea linea={linea} label={lineaLabels[linea]} />
                    {actual?.sem?.color && <Semaforo s={actual.sem} />}
                  </div>
                </div>
              </div>
              <div className="bj-agente">
                {pausado ? (
                  <>
                    <span className="estado-agente en-pausa" data-ayuda={estado.corte ? 'El agente mandó un cierre y no vuelve a responder en esta charla.' : AYUDA.agente}>
                      <Icono nombre="pausar" size={14} />{estado.corte
                        ? `Cortada: ${estado.corte}`
                        : <>Agente en pausa{estado.pausaIndefinida ? '' : ` hasta las ${fmtHora(estado.pausaHasta)}`}</>}
                    </span>
                    <button type="button" className="small" data-ayuda={AYUDA.retomar} onClick={() => pausa('retomar')}><Icono nombre="reanudar" size={13} />Retomar agente</button>
                  </>
                ) : (
                  <>
                    <span className="estado-agente" data-ayuda={AYUDA.agente}><Icono nombre="agente" size={14} />Agente activo</span>
                    <button type="button" className="small" data-ayuda={AYUDA.pausar12} onClick={() => pausa(12)}><Icono nombre="pausar" size={13} />Pausar 12 h</button>
                    <button type="button" className="small" data-ayuda={AYUDA.pausarSiempre} onClick={() => pausa(null)}><Icono nombre="pausar" size={13} />Pausar hasta retomarlo</button>
                  </>
                )}
              </div>
            </header>

            <div className="bj-leyenda">
              <span className="l-cliente">Cliente</span><span className="l-agente"><Icono nombre="agente" size={12} />Agente de IA</span><span className="l-equipo"><Icono nombre="cuenta" size={12} />Equipo</span>
              <Ayuda tema="cada color de los mensajes" texto={AYUDA.colores} />
            </div>

            <div className="chat-scroll bj-scroll" ref={scrollRef}>
              {mensajes.length === 0 && <div className="kb-vacio kb-nuevo"><Icono nombre="mensaje" size={24} />Todavía no hay mensajes guardados de esta charla.</div>}
              {mensajes.map((m) => {
                const k = diaKey(m.ts);
                const mostrarDia = k !== ultimoDia;
                ultimoDia = k;
                const saliente = m.direccion === 'saliente';
                const quien = saliente ? (m.usuario || 'Agente') : nombre;
                return (
                  <div key={m.id} style={{ display: 'contents' }}>
                    {mostrarDia && <div className="msg-dia">{fmtDia(m.ts)}</div>}
                    <div className={`msg ${saliente ? 'out' : 'in'}${saliente && m.usuario ? ' humano' : ''}`}>
                      <div className="msg-quien">{saliente && <Icono nombre={m.usuario ? 'cuenta' : 'agente'} size={12} />}{quien} · {fmtHora(m.ts)}</div>
                      {m.media_tipo === 'image' && m.media_id && (
                        // eslint-disable-next-line @next/next/no-img-element
                        <a href={`/api/media/${m.id}`} target="_blank" rel="noopener noreferrer"><img className="msg-foto" src={`/api/media/${m.id}`} alt="Foto enviada por el cliente" loading="lazy" /></a>
                      )}
                      {m.media_tipo === 'audio' && m.media_id && <audio controls preload="none" src={`/api/media/${m.id}`} />}
                      {(m.texto || !m.media_id) && <div className="msg-texto">{m.texto || '(sin texto)'}</div>}
                    </div>
                  </div>
                );
              })}
            </div>

            <form className="bj-caja" onSubmit={enviar}>
              {!configurada ? (
                <p className="bj-aviso"><Icono nombre="alerta" size={16} /><span>Falta conectar la cuenta de Meta para contestar desde acá (META_TOKEN en Railway).</span></p>
              ) : !ventana ? (
                <p className="bj-aviso"><Icono nombre="reloj" size={16} /><span>
                  Pasaron más de 24 h desde el último mensaje del cliente: Meta no deja escribir libre.
                  Para retomar, llamalo o escribile desde el celular.
                </span></p>
              ) : (
                <>
                  <textarea
                    value={texto}
                    onChange={(e) => setTexto(e.target.value)}
                    onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) enviar(e); }}
                    rows={2}
                    maxLength={4096}
                    placeholder="Escribí tu respuesta. Enter envía, Shift+Enter baja de línea."
                    aria-label="Respuesta"
                    disabled={enviando}
                  />
                  <button className="primary" disabled={enviando || !texto.trim()}><Icono nombre="enviar" size={13} />{enviando ? 'Enviando…' : 'Enviar'}</button>
                </>
              )}
              {error && <p className="msg-error" style={{ fontSize: 13, margin: 0, flexBasis: '100%' }}>{error}</p>}
              {configurada && ventana && !error && (
                <p className="nota-meta" style={{ margin: 0, flexBasis: '100%' }}>
                  <Icono nombre="reloj" size={12} /> Al contestar, el agente se pausa 12 h en esta charla. Se puede escribir libre hasta el {fmtFecha(estado.ventanaCierra)}.
                </p>
              )}
            </form>
          </>
        )}
      </section>
    </>
  );
}
