import { requireAdmin } from '@/lib/auth';
import { q } from '@/lib/db';
import { pruebaActiva } from '@/lib/agente-prueba';
import { fmtFecha } from '@/lib/format';
import Encabezado from '../../Encabezado';
import Pantalla from './Pantalla';

export const dynamic = 'force-dynamic';

export default async function Agente({ searchParams }) {
  await requireAdmin();
  const sp = await searchParams;
  const agentes = await q(
    `SELECT perfil, nombre, estilo, informacion, respuestas_fijas, temas_no_tratar, system_prompt,
            recontacto_horas, recontacto_texto, editado_en, editado_por
       FROM hestia.perfiles ORDER BY perfil`
  );
  const { editado_en, editado_por, perfil, nombre, ...ajustes } = agentes.find((a) => a.perfil === sp?.a) || agentes[0];

  return (
    <div className="vt">
      <Encabezado icono="agente" titulo="Agente">
        Cómo habla, qué sabe y un chat para probarlo antes de guardar. Lo que guardás rige desde el próximo mensaje.
      </Encabezado>
      <Pantalla
        key={perfil}
        perfil={perfil}
        inicial={{ ...ajustes, recontacto_horas: String(ajustes.recontacto_horas) }}
        agentes={agentes.map((a) => ({ perfil: a.perfil, nombre: a.nombre }))}
        cambio={editado_en ? `Último cambio: ${editado_por}, ${fmtFecha(editado_en)}.` : ''}
        prueba={pruebaActiva()}
      />
    </div>
  );
}
