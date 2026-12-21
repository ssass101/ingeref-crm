'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { restablecerPassword } from '@/lib/actions';

export default function RestablecerForm({ token }) {
  const [state, action, pending] = useActionState(restablecerPassword, null);
  return (
    <form action={action} className="stack">
      <input type="hidden" name="token" value={token} />
      <label>
        Nueva contraseña
        <span className="hint">Mínimo 10 caracteres.</span>
        <input name="nueva" type="password" autoComplete="new-password" minLength={10} required autoFocus />
      </label>
      <label>
        Repetí la nueva contraseña
        <input name="repetir" type="password" autoComplete="new-password" minLength={10} required />
      </label>
      {state?.error && <div className="msg-error">{state.error}</div>}
      {state?.vencido && <p><Link href="/recuperar">Pedir un link nuevo</Link></p>}
      <button className="primary" disabled={pending}>{pending ? 'Guardando…' : 'Guardar contraseña'}</button>
    </form>
  );
}
