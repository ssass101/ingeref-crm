'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { usePathname } from 'next/navigation';

const DEMORA_MS = 350; // que no salte al cruzar la pantalla con el cursor
const MARGEN = 8;

// Un solo globo para todo el panel. Escucha en el documento y muestra el texto del elemento
// con data-ayuda que esté bajo el cursor, con foco de teclado o, en el celular, el signo
// de pregunta que se toque.
export default function GloboAyuda() {
  const [ayuda, setAyuda] = useState(null); // { el, texto }
  const [pos, setPos] = useState(null);
  const globo = useRef(null);
  const ruta = usePathname();

  useEffect(() => {
    let espera = null;
    let actual = null;
    const cerrar = () => { clearTimeout(espera); actual = null; setAyuda(null); };
    const abrir = (el, demora) => {
      clearTimeout(espera);
      actual = el;
      espera = setTimeout(() => {
        if (el.isConnected) setAyuda({ el, texto: el.dataset.ayuda });
      }, demora);
    };
    const buscar = (e) => (e.target instanceof Element ? e.target.closest('[data-ayuda]') : null);

    const encima = (e) => {
      if (e.pointerType === 'touch') return;
      const el = buscar(e);
      if (el === actual) return;
      if (el) { setAyuda(null); abrir(el, DEMORA_MS); } else if (actual) cerrar();
    };
    const foco = (e) => {
      const el = buscar(e);
      if (el && e.target.matches(':focus-visible')) abrir(el, 0);
    };
    const clic = (e) => {
      const el = buscar(e);
      if (el?.classList.contains('ayuda-q')) { e.preventDefault(); abrir(el, 0); } else cerrar();
    };
    const tecla = (e) => { if (e.key === 'Escape') cerrar(); };

    document.addEventListener('pointerover', encima);
    document.addEventListener('focusin', foco);
    document.addEventListener('focusout', cerrar);
    document.addEventListener('click', clic);
    document.addEventListener('dragstart', cerrar);
    document.addEventListener('keydown', tecla);
    document.addEventListener('scroll', cerrar, true);
    window.addEventListener('resize', cerrar);
    return () => {
      clearTimeout(espera);
      document.removeEventListener('pointerover', encima);
      document.removeEventListener('focusin', foco);
      document.removeEventListener('focusout', cerrar);
      document.removeEventListener('click', clic);
      document.removeEventListener('dragstart', cerrar);
      document.removeEventListener('keydown', tecla);
      document.removeEventListener('scroll', cerrar, true);
      window.removeEventListener('resize', cerrar);
    };
  }, []);

  useEffect(() => setAyuda(null), [ruta]);

  // Ubica el globo: a la derecha en el menú lateral, abajo en el resto, y arriba si no entra.
  useLayoutEffect(() => {
    if (!ayuda || !globo.current) { setPos(null); return undefined; }
    const { el } = ayuda;
    const a = el.getBoundingClientRect();
    const g = globo.current.getBoundingClientRect();
    const ancho = document.documentElement.clientWidth;
    const alto = window.innerHeight;
    let left = a.left + a.width / 2 - g.width / 2;
    let top = a.bottom + MARGEN;
    if (el.closest('.sidebar') && a.right + MARGEN + g.width < ancho) {
      left = a.right + MARGEN;
      top = a.top + a.height / 2 - g.height / 2;
    } else if (top + g.height > alto - MARGEN) {
      top = a.top - g.height - MARGEN;
    }
    setPos({
      left: Math.max(MARGEN, Math.min(left, ancho - g.width - MARGEN)),
      top: Math.max(MARGEN, Math.min(top, alto - g.height - MARGEN)),
    });
    el.setAttribute('aria-describedby', 'globo-ayuda');
    return () => el.removeAttribute('aria-describedby');
  }, [ayuda]);

  if (!ayuda) return null;
  return (
    <div
      ref={globo}
      id="globo-ayuda"
      role="tooltip"
      className="globo-ayuda"
      style={pos ? { left: pos.left, top: pos.top } : { left: 0, top: 0, visibility: 'hidden' }}
    >
      {ayuda.texto}
    </div>
  );
}
