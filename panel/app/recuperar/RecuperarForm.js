'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { solicitarRecuperacion } from '@/lib/actions';

export default function RecuperarForm() {
  const [state, action, pending] = useActionState(solicitarRecuperacion, null);
  if (state?.ok) {
    return (
      <div className="stack">
        <div className="msg-ok">{state.ok}</div>
        <p><Link href="/login">← Volver a ingresar</Link></p>
      </div>
    );
  }
  return (
    <form action={action} className="stack">
      <label>
        Email
        <input name="email" type="email" autoComplete="username" required autoFocus defaultValue={state?.email ?? ''} />
      </label>
      {state?.error && <div className="msg-error">{state.error}</div>}
      <button className="primary" disabled={pending}>{pending ? 'Enviando…' : 'Enviarme el link'}</button>
      <p><Link href="/login">← Volver a ingresar</Link></p>
    </form>
  );
}
