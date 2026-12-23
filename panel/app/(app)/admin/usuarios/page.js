import { requireAdmin } from '@/lib/auth';
import { q } from '@/lib/db';
import { alternarUsuario, resetear2FA } from '@/lib/actions';
import { ROL_LABEL } from '@/lib/auth';
import { listarEmbudos } from '@/lib/embudos';
import { fmtFecha } from '@/lib/format';
import { NuevoUsuarioForm, CambiarPasswordForm, LineasForm } from './Forms';
import Ayuda from '../../Ayuda';
import Icono from '../../../Icono';
import Encabezado from '../../Encabezado';
import { Avatar } from '../../ventas/Pastillas';
import { AYUDA } from '@/lib/ayudas';

export const dynamic = 'force-dynamic';

const Th = ({ icono, children }) => <th><span className="th-icono"><Icono nombre={icono} size={13} />{children}</span></th>;

export default async function Usuarios() {
  const yo = await requireAdmin();
  const embudos = await listarEmbudos();
  const usuarios = await q(
    `SELECT id, email, nombre, rol, activo, created_at, totp_enabled, avisos_lineas
       FROM hestia.usuarios ORDER BY rol, email`
  );

  return (
    <div className="vt">
      <Encabezado icono="usuarios" titulo="Usuarios">Quién entra al CRM. El equipo de Ingeref ve todos los contactos; la agencia además administra usuarios y pausa los agentes. Los avisos por mail (contacto calificado, sin respuesta, resumen diario) le llegan a cada usuario según las líneas de negocio marcadas.</Encabezado>

      <div className="card table-wrap" style={{ padding: 0 }}>
        <table className="tabla-usuarios">
          <thead>
            <tr>
              <Th icono="cuenta">Usuario</Th>
              <Th icono="usuarios">Rol<Ayuda tema="el rol" texto={AYUDA.rol} /></Th>
              <Th icono="mail">Avisos de<Ayuda tema="la columna Avisos" texto={AYUDA.avisos} /></Th>
              <Th icono="listo">Estado<Ayuda tema="la columna Estado" texto={AYUDA.estadoUsuario} /></Th>
              <Th icono="proximas">Alta</Th>
              <Th icono="escudo">2FA<Ayuda tema="la verificación en dos pasos" texto={AYUDA.dosPasos} /></Th>
              <Th icono="clave">Contraseña<Ayuda tema="el cambio de contraseña" texto={AYUDA.cambiarClave} /></Th>
            </tr>
          </thead>
          <tbody>
            {usuarios.map((u) => (
              <tr key={u.id}>
                <td>
                  <div className="quien">
                    <Avatar nombre={u.nombre || u.email} />
                    <div>
                      <strong>{u.nombre || 'Sin nombre'}</strong>{u.id === yo.id && <span className="nota-meta"> · vos</span>}
                      <div className="nota-meta">{u.email}</div>
                    </div>
                  </div>
                </td>
                <td><span className={`pastilla rol-${u.rol}`}><Icono nombre={u.rol === 'admin' ? 'escudo' : 'contactos'} size={13} />{ROL_LABEL[u.rol] || u.rol}</span></td>
                <td><LineasForm id={u.id} lineas={u.avisos_lineas || []} embudos={embudos} /></td>
                <td>
                  {u.activo ? <span className="badge ok">Activo</span> : <span className="badge">Inactivo</span>}
                  {u.id !== yo.id && (
                    <form action={alternarUsuario} style={{ marginTop: 6 }}>
                      <input type="hidden" name="id" value={u.id} />
                      <button className="small">{u.activo ? 'Desactivar' : 'Activar'}</button>
                    </form>
                  )}
                </td>
                <td>{fmtFecha(u.created_at).slice(0, 8)}</td>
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
              </tr>
            ))}
          </tbody>
        </table>
      </div>

      <h2 className="bloque con-icono"><Icono nombre="agregar" size={17} />Nuevo usuario</h2>
      <div className="card" style={{ maxWidth: 720 }}>
        <NuevoUsuarioForm embudos={embudos} />
      </div>
    </div>
  );
}
