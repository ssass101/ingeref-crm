'use client';

import { useState, useTransition } from 'react';
import Link from 'next/link';
import { deshacerRepetido, resolverRepetido } from '@/lib/contactos-actions';
import { Canal } from '../../Pastillas';

const COMO = { whatsapp: 'escribió por WhatsApp', instagram: 'escribió por Instagram', manual: 'está cargado a mano' };

// Un renglón por cada contacto que podría ser la misma persona o que ya se unió a esta ficha.
export default function Repetidos({ leadId, parecidos, unidos }) {
  const [descartado, setDescartado] = useState(null);
  const [error, setError] = useState('');
  const [pendiente, start] = useTransition();
  const hacer = (accion, listo) => start(async () => {
    const r = await accion();
    setError(r?.error || '');
    if (!r?.error) listo?.(r);
  });
  return (
    <div className="fc-repetidos" role="status">
      {parecidos.map((p) => (
        <p key={p.contacto_id}>
          <Canal canal={p.canal} size={15} />
          <span><Link href={`/ventas/contactos/${p.lead_id}`}>{p.nombre}</Link> {COMO[p.canal]} y puede ser la misma persona.</span>
          <button type="button" disabled={pendiente} onClick={() => hacer(() => resolverRepetido(leadId, p.contacto_id, 'unidos'))}>Unir los dos contactos</button>
          <button type="button" className="no" disabled={pendiente} onClick={() => hacer(() => resolverRepetido(leadId, p.contacto_id, 'distintos'), (r) => setDescartado({ id: r.id, nombre: p.nombre }))}>No es la misma persona</button>
        </p>
      ))}
      {unidos.map((u) => (
        <p key={u.id}>
          <Canal canal={u.canal || 'manual'} size={15} />
          <span>{u.nombre} quedó en esta ficha.</span>
          <button type="button" disabled={pendiente} onClick={() => hacer(() => deshacerRepetido(u.id))}>Deshacer</button>
        </p>
      ))}
      {descartado && (
        <p>
          <span>{descartado.nombre} y este quedaron como dos contactos distintos.</span>
          <button type="button" disabled={pendiente} onClick={() => hacer(() => deshacerRepetido(descartado.id), () => setDescartado(null))}>Deshacer</button>
        </p>
      )}
      {error && <p className="msg-error" role="alert">{error}</p>}
    </div>
  );
}
