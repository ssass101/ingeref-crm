'use client';

import { useEffect, useRef } from 'react';
import { useRouter } from 'next/navigation';
import Icono from '../../../Icono';

// Marco del panel que se abre sobre la lista de Contactos. Se cierra con el botón o con Escape,
// y el foco vuelve al contacto que se estaba mirando.
export default function PanelLado({ contacto, cerrarHref, children }) {
  const router = useRouter();
  const ref = useRef(null);
  useEffect(() => { ref.current?.focus({ preventScroll: true }); ref.current?.scrollTo(0, 0); }, [contacto]);
  const cerrar = () => {
    document.getElementById(`contacto-${contacto}`)?.focus({ preventScroll: true });
    router.push(cerrarHref, { scroll: false });
  };
  return (
    <aside ref={ref} tabIndex={-1} className="pc" aria-label="Resumen del contacto" onKeyDown={(e) => { if (e.key === 'Escape') cerrar(); }}>
      <div className="pc-barra">
        <span className="dt-sub"><Icono nombre="contacto" size={14} />Resumen del contacto</span>
        <button type="button" className="small pc-cerrar" onClick={cerrar}><Icono nombre="cerrar" size={15} />Cerrar</button>
      </div>
      <div className="pc-cuerpo">{children}</div>
    </aside>
  );
}
