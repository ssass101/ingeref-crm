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

function FilaNuevo({ embudos, pending }) {
  const [rol, setRol] = useState('equipo');
  return (
    <tr>
      <td>
        <div className="nu-campos">
          <label>Nombre<input name="nombre" autoComplete="off" /></label>
          <label>Email<input name="email" type="email" required autoComplete="off" /></label>
        </div>
      </td>
      <td>
        <div className="nu-campos">
          <label>
            Rol
            <select name="rol" value={rol} onChange={(e) => setRol(e.target.value)}>
              <option value="equipo">Equipo Ingeref</option>
              <option value="admin">Agencia</option>
            </select>
          </label>
        </div>
      </td>
      <td><Accesos embudos={embudos} rol={rol} ve={[]} /></td>
      <td colSpan={4}>
        <div className="nu-campos">
          <label>
            Contraseña inicial
            <input name="password" type="text" required minLength={10} autoComplete="off" />
            <span className="hint">Mínimo 10 caracteres. Compartísela por un canal seguro.</span>
          </label>
          <div><button className="primary" disabled={pending}><Icono nombre="agregar" size={14} />{pending ? 'Creando…' : 'Crear usuario'}</button></div>
        </div>
      </td>
    </tr>
  );
}

// Una fila con las mismas columnas que la tabla de usuarios. columnas: el <colgroup> compartido.
export function NuevoUsuarioForm({ embudos, columnas }) {
  const [state, action, pending] = useActionState(crearUsuario, null);
  return (
    <form onSubmit={enviar(action)}>
      <div className="card table-wrap" style={{ padding: 0 }}>
        <table className="tabla-usuarios nu">
          {columnas}
          {/* Al crear uno, los campos arrancan de nuevo. */}
          <tbody><FilaNuevo key={state?.n || 0} embudos={embudos} pending={pending} /></tbody>
        </table>
      </div>
      {state?.error && <p className="msg-error" role="alert">{state.error}</p>}
      {state?.ok && <p className="msg-ok" role="status">{state.ok}</p>}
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
        style={{ width: '100%' }}
      />
      <button className="small" disabled={pending}>Cambiar</button>
      {state?.error && <span className="msg-error">{state.error}</span>}
      {state?.ok && <span className="msg-ok">{state.ok}</span>}
    </form>
  );
}
