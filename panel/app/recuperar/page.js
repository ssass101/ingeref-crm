import { redirect } from 'next/navigation';
import { getUser } from '@/lib/auth';
import RecuperarForm from './RecuperarForm';

export const dynamic = 'force-dynamic';

export default async function RecuperarPage() {
  const user = await getUser();
  if (user) redirect('/cuenta');
  return (
    <div className="login-wrap">
      <div className="card login-card">
        <h1 style={{ marginTop: 0 }}>Ingeref · CRM</h1>
        <p className="sub">Ingresá tu email y te enviamos un link para elegir una nueva contraseña.</p>
        <RecuperarForm />
      </div>
    </div>
  );
}
