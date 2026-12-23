'use client';

import { useActionState } from 'react';
import { crearUsuario, cambiarPassword, guardarLineasUsuario } from '@/lib/actions';
import Icono from '../../../Icono';

function CasillasLineas({ embudos, marcadas = [] }) {
  return (
    <div className="casillas">
      {embudos.map((e) => (
        <label key={e.id}>
          <input type="checkbox" name="lineas" value={e.id} defaultChecked={marcadas.includes(e.id)} />
          <Icono nombre={e.id} size={14} />{e.nombre}
        </label>
      ))}
    </div>
  );
}

export function NuevoUsuarioForm({ embudos }) {
  const [state, action, pending] = useActionState(crearUsuario, null);
  return (
    <form action={action} className="stack">
      <div className="grid cols-2">
        <label>
          Email
          <input name="email" type="email" required autoComplete="off" defaultValue={state?.values?.email ?? ''} />
        </label>
        <label>
          Nombre
          <input name="nombre" autoComplete="off" defaultValue={state?.values?.nombre ?? ''} />
        </label>
        <label>
          Contraseña inicial
          <span className="hint">Mínimo 10 caracteres. Compartísela al usuario por un canal seguro.</span>
          <input name="password" type="text" required minLength={10} autoComplete="off" />
        </label>
        <label>
          Rol
          <select name="rol" defaultValue={state?.values?.rol ?? 'equipo'}>
            <option value="equipo">Equipo Ingeref (ventas y técnicos)</option>
            <option value="admin">Agencia (administra todo)</option>
          </select>
        </label>
      </div>
      <div>
        <div className="hint" style={{ marginBottom: 6 }}>Recibe avisos por mail de:</div>
        <CasillasLineas embudos={embudos} marcadas={state?.values?.lineas ?? []} />
      </div>
      {state?.error && <div className="msg-error">{state.error}</div>}
      {state?.ok && <div className="msg-ok">{state.ok}</div>}
      <div className="row">
        <button className="primary" disabled={pending}><Icono nombre="agregar" size={14} />{pending ? 'Creando…' : 'Crear usuario'}</button>
      </div>
    </form>
  );
}

export function LineasForm({ id, lineas, embudos }) {
  const [state, action, pending] = useActionState(guardarLineasUsuario, null);
  return (
    <form action={action} className="stack" style={{ gap: 4 }}>
      <input type="hidden" name="id" value={id} />
      <CasillasLineas embudos={embudos} marcadas={lineas} />
      <div className="row">
        <button className="small" disabled={pending}>Guardar</button>
        {state?.ok && <span className="msg-ok">{state.ok}</span>}
        {state?.error && <span className="msg-error">{state.error}</span>}
      </div>
    </form>
  );
}

export function CambiarPasswordForm({ id }) {
  const [state, action, pending] = useActionState(cambiarPassword, null);
  return (
    <form action={action} className="row">
      <input type="hidden" name="id" value={id} />
      <input
        name="password"
        type="text"
        placeholder="Nueva contraseña"
        minLength={10}
        required
        autoComplete="off"
        style={{ width: 170 }}
      />
      <button className="small" disabled={pending}>Cambiar</button>
      {state?.error && <span className="msg-error">{state.error}</span>}
      {state?.ok && <span className="msg-ok">{state.ok}</span>}
    </form>
  );
}
