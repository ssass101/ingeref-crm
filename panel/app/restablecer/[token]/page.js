import Link from 'next/link';
import { tokenRecuperacionValido } from '@/lib/auth';
import RestablecerForm from './RestablecerForm';

export const dynamic = 'force-dynamic';

export default async function RestablecerPage({ params }) {
  const { token } = await params;
  const valido = await tokenRecuperacionValido(token);
  return (
    <div className="login-wrap">
      <div className="card login-card">
        <h1 style={{ marginTop: 0 }}>Ingeref · CRM</h1>
        {valido ? (
          <>
            <p className="sub">Elegí tu nueva contraseña.</p>
            <RestablecerForm token={token} />
          </>
        ) : (
          <div className="stack">
            <div className="msg-error">El link venció o ya fue usado.</div>
            <p><Link href="/recuperar">Pedir un link nuevo</Link></p>
          </div>
        )}
      </div>
    </div>
  );
}
