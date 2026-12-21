'use client';

import { useActionState } from 'react';
import { cambiarMiPassword } from '@/lib/actions';

export default function CambiarPasswordForm() {
  const [state, action, pending] = useActionState(cambiarMiPassword, null);
  return (
    <form action={action} className="stack" style={{ maxWidth: 420 }}>
      <label>
        Contraseña actual
        <input name="actual" type="password" autoComplete="current-password" required />
      </label>
      <label>
        Nueva contraseña
        <span className="hint">Mínimo 10 caracteres.</span>
        <input name="nueva" type="password" autoComplete="new-password" minLength={10} required />
      </label>
      <label>
        Repetir nueva contraseña
        <input name="repetir" type="password" autoComplete="new-password" minLength={10} required />
      </label>
      {state?.error && <div className="msg-error">{state.error}</div>}
      {state?.ok && <div className="msg-ok">{state.ok}</div>}
      <div className="row">
        <button className="primary" disabled={pending}>{pending ? 'Guardando…' : 'Cambiar contraseña'}</button>
      </div>
    </form>
  );
}
