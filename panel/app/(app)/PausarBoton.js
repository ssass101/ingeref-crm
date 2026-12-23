'use client';

import { useState } from 'react';
import Icono from '../Icono';

// Boton de dos pasos: el primer clic pide confirmacion, el segundo ejecuta la accion del servidor.
export default function PausarBoton({ action, label, pregunta, confirmar, cancelar = 'Cancelar', ayuda }) {
  const [paso, setPaso] = useState(0);
  if (paso === 0) {
    return (
      <button type="button" className="small danger" data-tour="pausar" data-ayuda={ayuda} onClick={() => setPaso(1)}>
        <Icono nombre="pausar" size={14} />{label}
      </button>
    );
  }
  return (
    <form action={action} className="pausa-confirm">
      <span>{pregunta}</span>
      <button className="small danger">{confirmar}</button>
      <button type="button" className="small" onClick={() => setPaso(0)}>{cancelar}</button>
    </form>
  );
}
