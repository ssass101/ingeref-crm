'use client';

import { useEffect, useState } from 'react';

const KEY = 'ingeref_theme';

function aplicar(valor) {
  const el = document.documentElement;
  if (valor === 'light' || valor === 'dark') el.setAttribute('data-theme', valor);
  else el.removeAttribute('data-theme');
}

export default function ThemeSelect() {
  const [valor, setValor] = useState('auto');

  useEffect(() => {
    try {
      const guardado = localStorage.getItem(KEY);
      if (guardado === 'light' || guardado === 'dark') setValor(guardado);
    } catch {}
  }, []);

  function cambiar(e) {
    const v = e.target.value;
    setValor(v);
    aplicar(v);
    try {
      if (v === 'auto') localStorage.removeItem(KEY);
      else localStorage.setItem(KEY, v);
    } catch {}
  }

  return (
    <label className="field-inline">
      <span className="sr-only">Tema</span>
      <select value={valor} onChange={cambiar} aria-label="Tema de color" title="Tema de color">
        <option value="auto">Auto</option>
        <option value="light">Claro</option>
        <option value="dark">Oscuro</option>
      </select>
    </label>
  );
}
