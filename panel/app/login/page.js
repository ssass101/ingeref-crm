import { redirect } from 'next/navigation';
import { getUser } from '@/lib/auth';
import LoginForm from './LoginForm';

export const dynamic = 'force-dynamic';

const FUENTE = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap';

export default async function LoginPage({ searchParams }) {
  const { restablecida } = await searchParams;
  const user = await getUser();
  if (user) redirect('/');
  return (
    <div className="login-wrap">
      <link rel="stylesheet" href={FUENTE} precedence="default" />
      <div className="card login-card">
        <div className="login-marca"><img src="/ingeref-logo-blanco.png" alt="Ingeref Termomecánica" width={401} height={191} /></div>
        <h1>Ingresá al CRM</h1>
        <p className="sub">Conversaciones y contactos de WhatsApp e Instagram.</p>
        {restablecida && <div className="msg-ok">Listo, ya podés ingresar con tu nueva contraseña.</div>}
        <LoginForm />
      </div>
    </div>
  );
}
