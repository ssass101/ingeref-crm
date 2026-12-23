import { requireAdmin } from '@/lib/auth';
import { q } from '@/lib/db';
import { alternarUsuario, resetear2FA } from '@/lib/actions';
import { ROL_LABEL } from '@/lib/auth';
import { listarEmbudos } from '@/lib/embudos';
import { fmtFecha } from '@/lib/format';
import { NuevoUsuarioForm, CambiarPasswordForm, LineasForm } from './Forms';
import Ayuda from '../../Ayuda';
import { AYUDA } from '@/lib/ayudas';

export const dynamic = 'force-dynamic';

export default async function Usuarios() {
  const yo = await requireAdmin();
  const embudos = await listarEmbudos();
  const usuarios = await q(
    `SELECT id, email, nombre, rol, activo, created_at, totp_enabled, avisos_lineas
       FROM hestia.usuarios ORDER BY rol, email`
  );

  return (
    <>
      <h1>Usuarios</h1>
      <p className="sub">Quién entra al CRM. El equipo de Ingeref ve todos los contactos; la agencia además administra usuarios y pausa los agentes. Los avisos por mail (contacto calificado, sin respuesta, resumen diario) le llegan a cada usuario según las líneas de negocio marcadas.</p>

      <div className="card table-wrap" style={{ padding: 0 }}>
        <table>
          <thead>
            <tr>
              <th>Usuario</th>
              <th>Rol<Ayuda tema="el rol" texto={AYUDA.rol} /></th>
              <th>Avisos de<Ayuda tema="la columna Avisos" texto={AYUDA.avisos} /></th>
              <th>Estado</th>
              <th>Alta</th>
              <th>2FA<Ayuda tema="la verificación en dos pasos" texto={AYUDA.dosPasos} /></th>
              <th>Contraseña</th>
              <th></th>
            </tr>
          </thead>
          <tbody>
            {usuarios.map((u) => (
              <tr key={u.id}>
                <td>
                  {u.nombre || '—'}
                  <div className="sub" style={{ margin: 0 }}>{u.email}</div>
                </td>
                <td>{ROL_LABEL[u.rol] || u.rol}</td>
                <td><LineasForm id={u.id} lineas={u.avisos_lineas || []} embudos={embudos} /></td>
                <td>{u.activo ? <span className="badge ok">Activo</span> : <span className="badge">Inactivo</span>}</td>
                <td>{fmtFecha(u.created_at)}</td>
                <td>
                  {u.totp_enabled ? (
                    <>
                      <span className="badge ok">Activa</span>
                      <form action={resetear2FA} style={{ marginTop: 6 }}>
                        <input type="hidden" name="id" value={u.id} />
                        <button className="small">Resetear</button>
                      </form>
                    </>
                  ) : <span className="badge">No</span>}
                </td>
                <td><CambiarPasswordForm id={u.id} /></td>
                <td>
                  {u.id !== yo.id && (
                    <form action={alternarUsuario}>
                      <input type="hidden" name="id" value={u.id} />
                      <button className="small">{u.activo ? 'Desactivar' : 'Activar'}</button>
                    </form>
                  )}
                </td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2>Nuevo usuario</h2>
      <div className="card" style={{ maxWidth: 720 }}>
        <NuevoUsuarioForm embudos={embudos} />
      </div>
    </>
  );
}
