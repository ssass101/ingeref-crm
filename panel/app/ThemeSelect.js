'use client';

import { useEffect, useState } from 'react';
import { AYUDA } from '@/lib/ayudas';

const KEY = 'ingeref_theme';
const svg = { width: 14, height: 14, viewBox: '0 0 24 24', fill: 'none', stroke: 'currentColor', strokeWidth: 2, strokeLinecap: 'round', strokeLinejoin: 'round', 'aria-hidden': true };

const OPCIONES = [
  ['light', 'Claro', <svg key="i" {...svg}><circle cx="12" cy="12" r="4" /><path d="M12 2v2M12 20v2M4.9 4.9l1.4 1.4M17.7 17.7l1.4 1.4M2 12h2M20 12h2M4.9 19.1l1.4-1.4M17.7 6.3l1.4-1.4" /></svg>],
  ['dark', 'Oscuro', <svg key="i" {...svg}><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8z" /></svg>],
  ['auto', 'Auto', <svg key="i" {...svg}><rect x="3" y="4" width="18" height="12" rx="2" /><path d="M8 20h8M12 16v4" /></svg>],
];

function aplicar(valor) {
  const el = document.documentElement;
  if (valor === 'light' || valor === 'dark') el.setAttribute('data-theme', valor);
  else el.removeAttribute('data-theme');
}

export default function ThemeSelect() {
  // null hasta leer lo guardado: así no se marca una opción equivocada al cargar.
  const [valor, setValor] = useState(null);

  useEffect(() => {
    let guardado = null;
    try { guardado = localStorage.getItem(KEY); } catch {}
    setValor(guardado === 'light' || guardado === 'dark' ? guardado : 'auto');
  }, []);

  function cambiar(v) {
    setValor(v);
    aplicar(v);
    try {
      if (v === 'auto') localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, v);
    } catch {}
  }

  return (
    <div className="tema" role="group" aria-label="Tema de color" data-tour="tema" data-ayuda={AYUDA.tema}>
      {OPCIONES.map(([v, texto, icono]) => (
        <button key={v} type="button" aria-pressed={valor === v} onClick={() => cambiar(v)}>
          {icono}{texto}
        </button>
      ))}
    </div>
  );
}
