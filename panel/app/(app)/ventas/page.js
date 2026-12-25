import { Suspense } from 'react';
import Link from 'next/link';
import { requireEquipo } from '@/lib/auth';
import { veEmbudo } from '@/lib/acceso';
import { ETAPAS, QUIETO_HORAS, NUEVOS_VISIBLES_DIAS, listarLeads, contarNuevosViejos, usuariosAsignables } from '@/lib/leads';
import { embudosDe, nombresDeEmbudos } from '@/lib/embudos';
import Icono from '../../Icono';
import Encabezado from '../Encabezado';
import { ConexionTablero, Buscando } from '../Conexion';
import Tablero from './Tablero';
import { AYUDA } from '@/lib/ayudas';
import { estadosRespuesta } from '@/lib/alertas';

export const dynamic = 'force-dynamic';

export default async function Ventas({ searchParams }) {
  const user = await requireEquipo();
  const sp = await searchParams;
  const todos = sp.todos === '1';
  const filtros = {};
  const [embudos, nombres] = await Promise.all([embudosDe(user), nombresDeEmbudos()]);
  if (nombres[sp?.linea] && veEmbudo(user, sp.linea)) filtros.linea = sp.linea;
  if (sp?.asignado) filtros.asignado = String(sp.asignado).slice(0, 10);
  const [leads, viejos, usuarios] = await Promise.all([
    listarLeads({ verNuevosViejos: todos, ...filtros, user }),
    todos ? Promise.resolve(0) : contarNuevosViejos(user),
    usuariosAsignables(),
  ]);

  const est = leads.length ? await estadosRespuesta(leads.map((l) => l.id)) : {};
  const ahora = Date.now();
  const tarjetas = leads.map((l) => ({
    id: l.id,
    nombre: l.nombre || l.telefono || 'Sin nombre',
    empresa: [l.empresa, l.linea ? nombres[l.linea] : '', l.asignado_nombre || 'sin asignar'].filter(Boolean).join(' · '),
    telefono: l.telefono || '',
    etapa: l.etapa,
    motivo: l.motivo_perdida || '',
    origen: l.origen_tipo === 'ad' ? 'anuncio' : l.origen_tipo ? 'organico' : '',
    campana: l.origen_campana || '',
    ultimoTexto: (l.ultimo_texto || '').slice(0, 90),
    sem: est[l.id]?.color ? est[l.id] : null,
    ultimoSaliente: l.ultima_direccion === 'saliente',
    ultimoTs: l.ultimo_ts ? new Date(l.ultimo_ts).toISOString() : null,
    diasEnEtapa: Math.floor((ahora - new Date(l.etapa_desde).getTime()) / 86400000),
    quieto:
      !['ganado', 'perdido'].includes(l.etapa) &&
      ahora - new Date(l.actividad).getTime() > QUIETO_HORAS * 3600000,
  }));

  return (
    <>
      <Encabezado
        icono="embudo"
        titulo="Embudo"
        acciones={<Link href="/ventas/nuevo" className="btn small primary" data-ayuda={AYUDA.cargarContacto}><Icono nombre="mas" size={14} />Cargar contacto</Link>}
      >
        Los contactos de tus líneas de negocio, por etapa. Arrastrá una tarjeta para cambiarla de etapa, o abrila para ver la charla y dejar notas.
      </Encabezado>
      <Tablero etapas={ETAPAS} tarjetas={tarjetas} filtros={filtros} usuarios={usuarios} embudos={embudos}>
        <Suspense key={filtros.linea || ''} fallback={<Buscando />}>
          <ConexionTablero embudos={embudos} linea={filtros.linea} esAdmin={user.rol === 'admin'} />
        </Suspense>
      </Tablero>

      <p className="sub" style={{ marginTop: 12, fontSize: 12 }}>
        En rojo: sin movimiento hace más de {QUIETO_HORAS / 24} días.{' '}
        {todos ? (
          <Link href="/ventas">Ocultar los Nuevos sin actividad</Link>
        ) : viejos > 0 ? (
          <>Hay {viejos} {viejos === 1 ? 'Nuevo' : 'Nuevos'} sin actividad hace más de {NUEVOS_VISIBLES_DIAS} días, ocultos. <Link href="/ventas?todos=1">Mostrarlos</Link></>
        ) : null}
      </p>
    </>
  );
}
