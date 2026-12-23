'use client';

import { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { marcarTutorialVisto } from '@/lib/actions';
import Icono from '../Icono';
import { AYUDA, PASOS_TUTORIAL } from '@/lib/ayudas';

const AIRE = 6; // espacio entre el elemento iluminado y el borde de la luz
const MARGEN = 12;

const elementoDe = (paso) => (paso.ancla ? document.querySelector(`[data-tour="${paso.ancla}"]`) : null);

// Recorrido por el panel. Se abre solo la primera vez que entra cada usuario (queda anotado
// en su usuario, no en el navegador) y después con el botón del pie de la barra lateral.
export default function Tutorial({ abrirAlInicio = false }) {
  const [pasos, setPasos] = useState(null); // null = cerrado
  const [i, setI] = useState(0);
  const [lugar, setLugar] = useState(null);
  const tarjeta = useRef(null);
  const boton = useRef(null);
  const siguiente = useRef(null);

  const abrir = useCallback(() => {
    setLugar(null);
    setI(0);
    setPasos(PASOS_TUTORIAL.filter((p) => !p.ancla || elementoDe(p)));
  }, []);

  useEffect(() => {
    if (!abrirAlInicio) return;
    abrir();
    // Se anota al abrirlo y no al terminarlo, para que no insista si alguien recarga o sale
    // a mitad de camino. Si falla, solo vuelve a aparecer en el próximo ingreso.
    marcarTutorialVisto().catch(() => {});
  }, [abrirAlInicio, abrir]);

  const cerrar = useCallback(() => {
    setPasos(null);
    boton.current?.focus({ preventScroll: true });
  }, []);

  const paso = pasos?.[i];
  const ultimo = pasos ? i === pasos.length - 1 : false;

  useLayoutEffect(() => {
    if (!paso) return undefined;
    const ubicar = () => {
      const t = tarjeta.current?.getBoundingClientRect();
      if (!t) return;
      const ancho = document.documentElement.clientWidth;
      const alto = window.innerHeight;
      const a = elementoDe(paso)?.getBoundingClientRect();
      if (!a) {
        setLugar({ luz: null, left: (ancho - t.width) / 2, top: (alto - t.height) / 2 });
        return;
      }
      const luz = { left: a.left - AIRE, top: a.top - AIRE, width: a.width + AIRE * 2, height: a.height + AIRE * 2 };
      let left = luz.left + luz.width + MARGEN;
      let top = a.top;
      if (left + t.width > ancho - MARGEN) {
        left = a.left + a.width / 2 - t.width / 2;
        top = luz.top + luz.height + MARGEN;
        if (top + t.height > alto - MARGEN) top = luz.top - t.height - MARGEN;
      }
      setLugar({
        luz,
        left: Math.max(MARGEN, Math.min(left, ancho - t.width - MARGEN)),
        top: Math.max(MARGEN, Math.min(top, alto - t.height - MARGEN)),
      });
    };
    elementoDe(paso)?.scrollIntoView({ block: 'nearest', inline: 'nearest' });
    ubicar();
    window.addEventListener('resize', ubicar);
    window.addEventListener('scroll', ubicar, true);
    return () => {
      window.removeEventListener('resize', ubicar);
      window.removeEventListener('scroll', ubicar, true);
    };
  }, [paso]);

  // Recién cuando la tarjeta tiene lugar deja de estar oculta y puede recibir el foco.
  const visible = Boolean(paso && lugar);
  useEffect(() => { if (visible) siguiente.current?.focus({ preventScroll: true }); }, [visible, i]);

  const avanzar = () => (ultimo ? cerrar() : setI(i + 1));
  const volver = () => setI(Math.max(0, i - 1));

  // En el documento y no en la tarjeta: si se hace clic en el fondo, el teclado sigue andando.
  useEffect(() => {
    if (!pasos) return undefined;
    const teclas = (e) => {
      if (e.key === 'Escape') cerrar();
      else if (e.key === 'ArrowRight') setI((n) => Math.min(n + 1, pasos.length - 1));
      else if (e.key === 'ArrowLeft') setI((n) => Math.max(n - 1, 0));
      else if (e.key === 'Tab') {
        // El foco no sale de la tarjeta mientras el recorrido está abierto.
        const botones = [...tarjeta.current.querySelectorAll('button')];
        const n = botones.indexOf(document.activeElement);
        e.preventDefault();
        botones[(n + (e.shiftKey ? -1 : 1) + botones.length) % botones.length].focus();
      }
    };
    document.addEventListener('keydown', teclas);
    return () => document.removeEventListener('keydown', teclas);
  }, [pasos, cerrar]);

  return (
    <>
      <button ref={boton} type="button" className="ver-tutorial" data-tour="tutorial" data-ayuda={AYUDA.tutorial} onClick={abrir}>
        <Icono nombre="tutorial" size={16} />Ver tutorial
      </button>
      {paso && createPortal(
        <div className="tour">
          <div className={`tour-luz${lugar?.luz ? '' : ' sin-ancla'}`} style={lugar?.luz || undefined} />
          <div
            ref={tarjeta}
            className="tour-tarjeta"
            role="dialog"
            aria-modal="true"
            aria-labelledby="tour-titulo"
            aria-describedby="tour-texto"
            style={lugar ? { left: lugar.left, top: lugar.top } : { visibility: 'hidden' }}
          >
            <span className="tour-icono"><Icono nombre={paso.icono} size={22} /></span>
            <h2 id="tour-titulo">{paso.titulo}</h2>
            <p id="tour-texto">{paso.texto}</p>
            <div className="tour-puntos" aria-hidden="true">{pasos.map((p, n) => <span key={p.titulo} className={n <= i ? 'hecho' : undefined} />)}</div>
            <div className="tour-pie">
              <span className="tour-cuenta">{i + 1} de {pasos.length}</span>
              {!ultimo && <button type="button" className="small tour-saltar" onClick={cerrar}>Saltar</button>}
              {i > 0 && <button type="button" className="small" onClick={volver}>Atrás</button>}
              <button ref={siguiente} type="button" className="small primary" onClick={avanzar}>
                {ultimo ? 'Terminar' : i === 0 ? 'Empezar' : 'Siguiente'}
              </button>
            </div>
          </div>
        </div>,
        document.body
      )}
    </>
  );
}
