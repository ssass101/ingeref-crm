'use client';

import Link from 'next/link';
import { useActionState } from 'react';
import { login, verificarSegundoFactor } from '@/lib/actions';

export default function LoginForm() {
  const [state, action, pending] = useActionState(login, null);
  const [mfa, mfaAction, mfaPending] = useActionState(verificarSegundoFactor, null);

  // Paso 2: la contraseña ya fue correcta, falta el codigo del segundo factor.
  if ((state?.mfa || mfa?.mfa) && !mfa?.reiniciar) {
    return (
      <form action={mfaAction} className="stack">
        <p className="sub" style={{ marginTop: 0 }}>
          Abrí tu app de autenticación e ingresá el código de 6 dígitos. Si perdiste el celular, usá un código de respaldo.
        </p>
        <label>
          Código
          <input name="codigo" type="text" inputMode="text" autoComplete="one-time-code" required autoFocus
            placeholder="123456" spellCheck={false} />
        </label>
        {mfa?.error && <div className="msg-error">{mfa.error}</div>}
        <button className="primary" disabled={mfaPending}>{mfaPending ? 'Verificando…' : 'Verificar'}</button>
        <p><Link href="/login" onClick={() => location.reload()}>Volver</Link></p>
      </form>
    );
  }

  return (
    <form action={action} className="stack">
      <label>
        Email
        <input name="email" type="email" autoComplete="username" required autoFocus defaultValue={state?.email ?? ''} />
      </label>
      <label>
        Contraseña
        <input name="password" type="password" autoComplete="current-password" required />
      </label>
      {(state?.error || mfa?.reiniciar) && <div className="msg-error">{state?.error || mfa?.error}</div>}
      <button className="primary" disabled={pending}>
        {pending ? 'Ingresando…' : 'Ingresar'}
      </button>
      <p><Link href="/recuperar">¿Olvidaste tu contraseña?</Link></p>
    </form>
  );
}
