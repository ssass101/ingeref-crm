import Link from 'next/link';
import { requireUser, falta2fa, getPausaGlobal, tutorialPendiente } from '@/lib/auth';
import { logout, pausarTodo, reanudarTodo } from '@/lib/actions';
import ThemeSelect from '../ThemeSelect';
import PieLegal from '../PieLegal';
import NavLink from './NavLink';
import Icono from '../Icono';
import GloboAyuda from './GloboAyuda';
import Tutorial from './Tutorial';
import { AYUDA } from '@/lib/ayudas';
import { contarTareasHoy } from '@/lib/leads';
import PausarBoton from './PausarBoton';
import Seguridad2FA from './cuenta/Seguridad2FA';

export const dynamic = 'force-dynamic';

export default async function AppLayout({ children }) {
  const user = await requireUser();
  const esAdmin = user.rol === 'admin';
  // Sin la verificacion en dos pasos que le corresponde a su rol, no ve el CRM hasta configurarla.
  if (falta2fa(user)) {
    return (
      <div className="login-wrap">
        <div className="card login-card" style={{ maxWidth: 520 }}>
          <h1 style={{ marginTop: 0 }}>Activá la verificación en dos pasos</h1>
          <p className="sub">Tu usuario necesita este segundo paso para entrar al CRM. Se configura una sola vez, en un minuto.</p>
          <Seguridad2FA activo={false} obligatorio />
          <form action={logout} style={{ marginTop: 16 }}><button className="small">Salir</button></form>
        </div>
      </div>
    );
  }
  const pausaGlobal = await getPausaGlobal();
  const fmt = (d) => new Date(d).toLocaleString('es-AR', { timeZone: 'America/Argentina/Buenos_Aires', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' });
  // Aviso de tareas para hoy o vencidas (si falla, el menu sigue andando).
  const tareasHoy = await contarTareasHoy(user).catch(() => 0);

  const verTutorial = await tutorialPendiente(user.id);

  return (
    <div className="shell">
      <link rel="stylesheet" href="https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap" precedence="default" />
      <aside className="sidebar" aria-label="Navegación principal">
        <Link href="/" className="marca"><img src="/ingeref-logo-blanco.png" alt="Ingeref Termomecánica" width={401} height={191} /></Link>
        <nav className="side-nav">
          <NavLink href="/ventas/bandeja" tour="bandeja" icono="bandeja" ayuda={AYUDA.bandeja}>Bandeja</NavLink>
          <NavLink href="/ventas" exclude={['/ventas/bandeja', '/ventas/contactos', '/ventas/tareas']} tour="embudo" icono="embudo" ayuda={AYUDA.embudo}>Embudo</NavLink>
          <NavLink href="/ventas/contactos" tour="contactos" icono="contactos" ayuda={AYUDA.contactos}>Contactos</NavLink>
          <NavLink href="/ventas/tareas" tour="tareas" icono="tareas" ayuda={AYUDA.tareas}>Tareas{tareasHoy > 0 && <span className="nav-badge">{tareasHoy}</span>}</NavLink>
          {esAdmin && (
            <>
              <div className="side-label">Administración</div>
              <NavLink href="/admin/usuarios" tour="usuarios" icono="usuarios" ayuda={AYUDA.usuarios}>Usuarios</NavLink>
              <NavLink href="/admin/embudos" tour="embudos" icono="embudos" ayuda={AYUDA.embudos}>Embudos y datos</NavLink>
              <NavLink href="/admin/agente" tour="agente" icono="agente" ayuda={AYUDA.pantallaAgente}>Agente</NavLink>
            </>
          )}
        </nav>
        <div className="pie-lateral">
          <Tutorial abrirAlInicio={verTutorial} />
          <PieLegal />
        </div>
      </aside>
      <div className="main">
        <header className="topbar">
          <div className="topbar-in">
            <div className="userbox">
              {esAdmin && !pausaGlobal && (
                <PausarBoton
                  action={pausarTodo}
                  label="Pausar agentes"
                  ayuda={AYUDA.pausarAgentes}
                  pregunta="¿Pausar todos los agentes?"
                  confirmar="Sí"
                  cancelar="No"
                />
              )}
              <ThemeSelect />
              <span className="sep" aria-hidden="true" />
              <Link href="/cuenta" className="who" data-ayuda={AYUDA.cuenta}><Icono nombre="cuenta" size={15} />{user.nombre || user.email}</Link>
              <form action={logout}>
                <button className="small"><Icono nombre="salir" size={14} />Salir</button>
              </form>
            </div>
          </div>
        </header>
        {pausaGlobal && (
          <div className="pausa-banner" role="alert">
            <div>
              <strong>Agentes en pausa.</strong>{' '}
              Los pausó {pausaGlobal.por || 'la agencia'} el {fmt(pausaGlobal.en)}. Los mensajes que lleguen no se contestan solos: hay que responderlos desde la bandeja.
            </div>
            {esAdmin && (
              <form action={reanudarTodo}>
                <button className="small"><Icono nombre="reanudar" size={14} />Reanudar</button>
              </form>
            )}
          </div>
        )}
        <main className="content"><div className="container">{children}</div></main>
      </div>
      <GloboAyuda />
    </div>
  );
}
