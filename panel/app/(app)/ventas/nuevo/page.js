import Link from 'next/link';
import { requireEquipo } from '@/lib/auth';
import { ETAPAS } from '@/lib/leads';
import { embudosDe, camposPorEmbudo } from '@/lib/embudos';
import { FormNuevoLead } from '../Datos';
import Encabezado from '../../Encabezado';

export const dynamic = 'force-dynamic';

export default async function NuevoLead() {
  const user = await requireEquipo();
  const [embudos, campos] = await Promise.all([embudosDe(user), camposPorEmbudo(user)]);
  return (
    <>
      <p style={{ margin: '0 0 8px' }}><Link href="/ventas">← Embudo</Link></p>
      <Encabezado icono="agregar" titulo="Cargar contacto">Para alguien que llegó por otro lado: mail, llamada o recomendación. Elegí la línea de negocio y aparecen los datos que usa. Queda asignado a vos. Si el celular ya existe, se suma como otra oportunidad de ese contacto.</Encabezado>
      <FormNuevoLead etapas={ETAPAS} embudos={embudos} campos={campos} />
    </>
  );
}
