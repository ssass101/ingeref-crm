'use client';

import { useEffect, useRef, useState } from 'react';

// Pestañas de la ficha. nombres: { clave: título }, en orden; el contenido de cada una llega en
// una propiedad con su clave. La dirección puede traer la pestaña: /ventas/contactos/7#datos.
export default function Pestanas({ nombres, ...paneles }) {
  const claves = Object.keys(nombres);
  const [activa, setActiva] = useState(claves[0]);
  const botones = useRef({});
  useEffect(() => {
    const pedida = window.location.hash.slice(1);
    if (nombres[pedida]) setActiva(pedida);
    // Solo al abrir la ficha.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const flechas = (e) => {
    const paso = { ArrowRight: 1, ArrowLeft: -1 }[e.key];
    if (!paso) return;
    const otra = claves[(claves.indexOf(activa) + paso + claves.length) % claves.length];
    setActiva(otra);
    botones.current[otra].focus();
  };
  return (
    <section className="fc-tarjeta">
      <div role="tablist" aria-label="Ficha del contacto" className="fc-pestanas" onKeyDown={flechas}>
        {claves.map((k) => (
          <button
            key={k} type="button" role="tab" id={`tab-${k}`} aria-controls={`panel-${k}`} aria-selected={k === activa} tabIndex={k === activa ? 0 : -1}
            ref={(el) => { botones.current[k] = el; }} onClick={() => setActiva(k)}
          >
            {nombres[k]}
          </button>
        ))}
      </div>
      {claves.map((k) => (
        <div key={k} role="tabpanel" id={`panel-${k}`} aria-labelledby={`tab-${k}`} hidden={k !== activa} className="fc-panel">{paneles[k]}</div>
      ))}
    </section>
  );
}
