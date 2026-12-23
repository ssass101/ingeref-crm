import { Suspense } from 'react';
import Link from 'next/link';
import { requireAdmin } from '@/lib/auth';
import { q } from '@/lib/db';
import { listarEmbudos, camposConModo } from '@/lib/embudos';
import { extractorActivo } from '@/lib/extractor';
import Icono from '../../../Icono';
import Ayuda from '../../Ayuda';
import Encabezado from '../../Encabezado';
import { AYUDA } from '@/lib/ayudas';
import { Conexion, Buscando } from '../../Conexion';
import { FormCampos, NuevoCampo, CampoPropio, FormEmbudo, NuevoEmbudo } from './Forms';

export const dynamic = 'force-dynamic';

export default async function Embudos({ searchParams }) {
  await requireAdmin();
  const sp = await searchParams;
  const [embudos, agentes] = await Promise.all([
    listarEmbudos({ inactivos: true }),
    q('SELECT perfil, nombre FROM hestia.perfiles ORDER BY perfil'),
  ]);
  const nuevo = sp?.e === 'nuevo';
  const embudo = nuevo ? null : embudos.find((e) => e.id === sp?.e) || embudos[0];
  const campos = embudo ? await camposConModo(embudo.id) : [];
  const propios = campos.filter((c) => c.propio);

  return (
    <div className="vt">
      <Encabezado icono="embudos" titulo="Embudos y datos">
        Cada línea de negocio tiene su embudo y elige qué datos usa. La IA los completa leyendo la charla, también cuando
        contesta una persona, y el equipo solo corrige.
      </Encabezado>
      {!extractorActivo() && (
        <p className="aviso-em" role="status">
          La lectura de charlas está apagada: falta la clave de Claude (ANTHROPIC_API_KEY) en el servidor. Mientras tanto,
          los datos los anota solo el agente cuando contesta.
        </p>
      )}

      <nav className="em-tabs" aria-label="Embudos">
        {embudos.map((e) => (
          <Link key={e.id} href={`/admin/embudos?e=${e.id}`} className={`chip${e.id === embudo?.id ? ' activo' : ''}`} aria-current={e.id === embudo?.id ? 'page' : undefined}>
            <Icono nombre={e.id} size={14} />{e.nombre}{!e.activo && ' (apagado)'}
          </Link>
        ))}
        <Link href="/admin/embudos?e=nuevo" className={`chip${nuevo ? ' activo' : ''}`} aria-current={nuevo ? 'page' : undefined}>
          <Icono nombre="mas" size={14} />Nuevo embudo
        </Link>
      </nav>

      {nuevo ? (
        <div className="card" style={{ maxWidth: 720 }}><NuevoEmbudo agentes={agentes} /></div>
      ) : (
        <>
          <h2 className="bloque con-icono"><Icono nombre="mensaje" size={17} />Canales conectados a {embudo.nombre}<Ayuda tema="los canales conectados" texto={AYUDA.conexion} /></h2>
          <Suspense key={`c-${embudo.id}`} fallback={<Buscando />}><Conexion embudos={embudos} embudo={embudo} /></Suspense>

          <h2 className="bloque con-icono"><Icono nombre="datos" size={17} />Datos de {embudo.nombre}<Ayuda tema="quién completa cada dato" texto={AYUDA.modoCampo} /></h2>
          <FormCampos key={embudo.id} embudo={embudo.id} campos={campos} />

          <h2 className="bloque con-icono"><Icono nombre="mas" size={17} />Campos propios</h2>
          <p className="sub">Para lo que no está en la lista: frigorías, metros cuadrados, marca del equipo. Al crearlo se prende en {embudo.nombre}; en los demás embudos aparece apagado.</p>
          <div className="em-propios">
            {propios.map((c) => <CampoPropio key={c.clave} campo={c} />)}
            <NuevoCampo key={embudo.id} embudo={embudo.id} />
          </div>

          <h2 className="bloque con-icono"><Icono nombre="embudo" size={17} />Configuración del embudo</h2>
          <div className="card" style={{ maxWidth: 720 }}><FormEmbudo key={embudo.id} embudo={embudo} /></div>
        </>
      )}
    </div>
  );
}
