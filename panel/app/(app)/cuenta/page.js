import { requireUser, exige2fa } from '@/lib/auth';
import CambiarPasswordForm from './CambiarPasswordForm';
import Seguridad2FA from './Seguridad2FA';

export const dynamic = 'force-dynamic';

export default async function Cuenta() {
  const user = await requireUser();
  return (
    <>
      <h1>Mi cuenta</h1>
      <p className="sub">{user.nombre ? `${user.nombre} · ` : ''}{user.email}</p>
      <div className="card">
        <h2 style={{ marginTop: 0 }}>Cambiar contraseña</h2>
        <CambiarPasswordForm />
      </div>
      <div className="card" style={{ marginTop: 16 }}>
        <h2 style={{ marginTop: 0 }}>Verificación en dos pasos</h2>
        <Seguridad2FA activo={Boolean(user.totp_enabled)} puedeDesactivar={!exige2fa(user)} />
      </div>
    </>
  );
}
