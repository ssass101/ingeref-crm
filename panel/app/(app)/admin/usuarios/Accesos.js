'use client';

import { useState } from 'react';
import Icono from '../../../Icono';

const alternar = (xs, id) => (xs.includes(id) ? xs.filter((x) => x !== id) : [...xs, id]);

// Una fila por embudo activo: si el usuario entra y si recibe sus avisos por mail. Los avisos solo
// se pueden marcar en los embudos a los que entra. ve: null = a todos, también los que se creen
// después. La agencia entra siempre a todos.
export default function Accesos({ embudos, rol, ve: veAntes = null, avisos: avisosAntes = [] }) {
  const [todos, setTodos] = useState(veAntes === null);
  const [ve, setVe] = useState(veAntes || []);
  const [avisos, setAvisos] = useState(avisosAntes);
  const agencia = rol === 'admin';
  const entra = (id) => agencia || todos || ve.includes(id);
  return (
    <div className="accesos">
      {agencia ? (
        <p className="ac-todos"><Icono nombre="escudo" size={14} />La agencia entra a todos los embudos.</p>
      ) : (
        <label className="ac-todos">
          <input type="checkbox" name="todos" value="1" checked={todos} onChange={() => setTodos(!todos)} />
          Todos los embudos, también los nuevos
        </label>
      )}
      <table>
        <thead><tr><th scope="col">Embudo</th>{!agencia && <th scope="col">Entra</th>}<th scope="col" className="ac-mail">Avisos por mail</th></tr></thead>
        <tbody>
          {embudos.map((e) => (
            <tr key={e.id} className={entra(e.id) ? undefined : 'ac-no'}>
              <th scope="row"><span><Icono nombre={e.id} size={14} />{e.nombre}</span></th>
              {!agencia && (
                <td>
                  <input
                    type="checkbox" name="embudos" value={e.id} aria-label={`Entra a ${e.nombre}`}
                    checked={entra(e.id)} disabled={todos} onChange={() => setVe(alternar(ve, e.id))}
                  />
                </td>
              )}
              <td>
                <input
                  type="checkbox" name="avisos" value={e.id} aria-label={`Recibe avisos por mail de ${e.nombre}`}
                  checked={entra(e.id) && avisos.includes(e.id)} disabled={!entra(e.id)} onChange={() => setAvisos(alternar(avisos, e.id))}
                />
              </td>
            </tr>
          ))}
        </tbody>
      </table>
    </div>
  );
}
