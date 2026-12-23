'use client';

import { useEffect, useState } from 'react';
import Icono from './Icono';
import { AYUDA } from '@/lib/ayudas';

const KEY = 'ingeref_theme';

const OPCIONES = [['light', 'Claro', 'claro'], ['dark', 'Oscuro', 'oscuro'], ['auto', 'Auto', 'auto']];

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
          <Icono nombre={icono} size={14} />{texto}
        </button>
      ))}
    </div>
  );
}
