'use client';

import Link from 'next/link';
import { useRouter } from 'next/navigation';
import { useEffect, useState, useTransition } from 'react';
import { moverEtapa } from '@/lib/leads-actions';
import Semaforo from './Semaforo';
import Filtros from './Filtros';
import Icono from '../../Icono';
import Ayuda from '../Ayuda';
import { AYUDA, AYUDA_ETAPA } from '@/lib/ayudas';

const fmtCorto = (iso) => {
  if (!iso) return '';
  const d = new Date(iso);
  const hoy = new Date();
  const mismoDia = d.toDateString() === hoy.toDateString();
  return new Intl.DateTimeFormat('es-AR', {
    timeZone: 'America/Argentina/Buenos_Aires',
    ...(mismoDia ? { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' } : { day: '2-digit', month: '2-digit' }),
  }).format(d);
};

// Tablero por etapas. En la compu se arrastra; en el celular (o con teclado) se usa el
// selector "Mover a" de cada tarjeta. El cambio se ve al instante y se confirma con el servidor;
// si falla, la tarjeta vuelve a su lugar y se muestra el error.
export default function Tablero({ etapas, tarjetas, filtros, usuarios, embudos, children }) {
  const router = useRouter();
  const [items, setItems] = useState(tarjetas);
  const [arrastrando, setArrastrando] = useState(null);
  const [sobre, setSobre] = useState(null);
  const [error, setError] = useState('');
  const [busca, setBusca] = useState('');
  const [, startTransition] = useTransition();

  useEffect(() => setItems(tarjetas), [tarjetas]);

  const mover = (id, etapa) => {
    const previo = items.find((t) => t.id === id);
    if (!previo || previo.etapa === etapa) return;
    setError('');
    setItems((xs) => xs.map((t) => (t.id === id ? { ...t, etapa, diasEnEtapa: 0, quieto: false } : t)));
    startTransition(async () => {
      const r = await moverEtapa(id, etapa);
      if (r?.error) {
        setItems((xs) => xs.map((t) => (t.id === id ? previo : t)));
        setError(r.error);
      } else {
        router.refresh();
      }
    });
  };

  const b = busca.trim().toLowerCase();
  const bDig = b.replace(/\D/g, '');
  const coincide = (t) => !b ||
    [t.nombre, t.empresa, t.telefono, t.ultimoTexto, t.campana].some((v) => (v || '').toLowerCase().includes(b)) ||
    (bDig.length >= 3 && (t.telefono || '').replace(/\D/g, '').includes(bDig));

  return (
    <>
      <Filtros base="/ventas" filtros={filtros} usuarios={usuarios} embudos={embudos}>
        <div className="filtro filtro-busca">
          <div className="filtro-tit"><label htmlFor="buscar-tablero">Buscar</label></div>
          <input
            id="buscar-tablero"
            type="search"
            value={busca}
            onChange={(e) => setBusca(e.target.value)}
            placeholder="Nombre, teléfono o empresa"
          />
        </div>
      </Filtros>
      {children}
      {error && <p className="msg-error" role="alert">{error}</p>}
      <div className="kanban" aria-label="Embudo de ventas">
        {etapas.map((e) => {
          const lista = items.filter((t) => t.etapa === e.key && coincide(t));
          return (
            <section
              key={e.key}
              className={`kb-col kb-${e.key}${sobre === e.key ? ' sobre' : ''}`}
              aria-label={e.label}
              onDragOver={(ev) => { if (arrastrando) { ev.preventDefault(); setSobre(e.key); } }}
              onDragLeave={(ev) => { if (!ev.currentTarget.contains(ev.relatedTarget)) setSobre(null); }}
              onDrop={(ev) => {
                ev.preventDefault();
                setSobre(null);
                if (arrastrando) mover(arrastrando, e.key);
                setArrastrando(null);
              }}
            >
              <header className="kb-head" data-ayuda={AYUDA_ETAPA[e.key]}>
                <span className="kb-tit"><Icono nombre={e.key} size={15} />{e.label}<Ayuda tema={`la etapa ${e.label}`} texto={AYUDA_ETAPA[e.key]} /></span>
                <span className="kb-n">{lista.length}</span>
              </header>
              <div className="kb-lista">
                {lista.map((t) => (
                  <article
                    key={t.id}
                    className={`kb-card${t.quieto ? ' quieto' : ''}${arrastrando === t.id ? ' fantasma' : ''}`}
                    draggable
                    onDragStart={(ev) => { ev.dataTransfer.effectAllowed = 'move'; ev.dataTransfer.setData('text/plain', String(t.id)); setArrastrando(t.id); }}
                    onDragEnd={() => { setArrastrando(null); setSobre(null); }}
                  >
                    <Link href={`/ventas/${t.id}`} className="kb-link" draggable={false}>
                      <div className="kb-top">
                        <strong className="kb-nombre">{t.nombre}</strong>
                        <span className="kb-fecha">{fmtCorto(t.ultimoTs)}</span>
                      </div>
                      {t.empresa && <div className="kb-empresa">{t.empresa}</div>}
                      {t.ultimoTexto && (
                        <div className="kb-prev">{t.ultimoSaliente ? 'Agente: ' : ''}{t.ultimoTexto}</div>
                      )}
                      {t.etapa === 'perdido' && t.motivo && <div className="kb-prev">Motivo: {t.motivo}</div>}
                      {t.sem && <Semaforo s={t.sem} corto />}
                    </Link>
                    <div className="kb-pie">
                      {t.origen === 'anuncio' ? (
                        <span className="badge anuncio kb-campana" data-ayuda={t.campana ? `Llegó por la campaña «${t.campana}».` : AYUDA.origenAnuncio}>
                          {t.campana || 'Anuncio'}
                        </span>
                      )
                        : t.origen === 'organico' ? <span className="badge organico" data-ayuda={AYUDA.origenOrganico}>Orgánico</span> : null}
                      <span className="kb-dias" data-ayuda={AYUDA.dias}>{t.diasEnEtapa} d</span>
                      <label className="sr-only" htmlFor={`mover-${t.id}`}>Mover a</label>
                      <select
                        id={`mover-${t.id}`}
                        className="kb-mover"
                        data-ayuda={AYUDA.moverA}
                        value={t.etapa}
                        onChange={(ev) => mover(t.id, ev.target.value)}
                      >
                        {etapas.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
                      </select>
                    </div>
                  </article>
                ))}
                {lista.length === 0 && (
                  <div className="kb-vacio">
                    <Icono nombre={e.key} size={22} />
                    {b ? 'Nada coincide con la búsqueda.' : AYUDA_ETAPA[e.key]}
                  </div>
                )}
              </div>
            </section>
          );
        })}
      </div>
    </>
  );
}
