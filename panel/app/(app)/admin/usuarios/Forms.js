'use client';

import { startTransition, useActionState, useState } from 'react';
import { crearUsuario, cambiarPassword, guardarAccesos } from '@/lib/actions';
import Icono from '../../../Icono';
import Accesos from './Accesos';

// Envía sin que React vacíe el formulario: si hay un error, lo escrito y lo tildado quedan.
const enviar = (accion) => (e) => {
  e.preventDefault();
  const fd = new FormData(e.currentTarget);
  startTransition(() => accion(fd));
};

function CamposNuevo({ embudos }) {
  const [rol, setRol] = useState('equipo');
  return (
    <>
      <div className="grid cols-2">
        <label>
          Email
          <input name="email" type="email" required autoComplete="off" />
        </label>
        <label>
          Nombre
          <input name="nombre" autoComplete="off" />
        </label>
        <label>
          Contraseña inicial
          <span className="hint">Mínimo 10 caracteres. Compartísela al usuario por un canal seguro.</span>
          <input name="password" type="text" required minLength={10} autoComplete="off" />
        </label>
        <label>
          Rol
          <select name="rol" value={rol} onChange={(e) => setRol(e.target.value)}>
            <option value="equipo">Equipo Ingeref (ventas y técnicos)</option>
            <option value="admin">Agencia (administra todo)</option>
          </select>
        </label>
      </div>
      <Accesos embudos={embudos} rol={rol} ve={[]} />
    </>
  );
}

export function NuevoUsuarioForm({ embudos }) {
  const [state, action, pending] = useActionState(crearUsuario, null);
  return (
    <form onSubmit={enviar(action)} className="stack">
      {/* Al crear uno, los campos arrancan de nuevo. */}
      <CamposNuevo key={state?.n || 0} embudos={embudos} />
      {state?.error && <div className="msg-error" role="alert">{state.error}</div>}
      {state?.ok && <div className="msg-ok" role="status">{state.ok}</div>}
      <div className="row">
        <button className="primary" disabled={pending}><Icono nombre="agregar" size={14} />{pending ? 'Creando…' : 'Crear usuario'}</button>
      </div>
    </form>
  );
}

export function AccesosForm({ id, rol, embudos, ve, avisos }) {
  const [state, action, pending] = useActionState(guardarAccesos, null);
  const [cambio, setCambio] = useState(false);
  return (
    <form onSubmit={(e) => { enviar(action)(e); setCambio(false); }} onChange={() => setCambio(true)} className="stack" style={{ gap: 6 }}>
      <input type="hidden" name="id" value={id} />
      <Accesos embudos={embudos} rol={rol} ve={ve} avisos={avisos} />
      <div className="row">
        <button className={`small${cambio ? ' primary' : ''}`} disabled={pending}>{pending ? 'Guardando…' : 'Guardar'}</button>
        {!cambio && state?.ok && <span className="msg-ok" role="status">{state.ok}</span>}
        {!cambio && state?.error && <span className="msg-error" role="alert">{state.error}</span>}
      </div>
      {!cambio && state?.aviso && <p className="ac-aviso" role="status"><Icono nombre="alerta" size={14} />{state.aviso}</p>}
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
