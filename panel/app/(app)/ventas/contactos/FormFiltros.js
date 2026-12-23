'use client';

import Form from 'next/form';

// Filtros de Contactos: los desplegables se aplican al elegir, como en el embudo; la búsqueda,
// con Enter o el botón.
export default function FormFiltros({ children }) {
  return (
    <Form
      action="/ventas/contactos"
      className="filtros-barra muchos"
      onChange={(e) => { if (e.target.tagName === 'SELECT') e.currentTarget.requestSubmit(); }}
    >
      {children}
    </Form>
  );
}
