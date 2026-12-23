import Link from 'next/link';
import { requireEquipo } from '@/lib/auth';
import { ETAPAS } from '@/lib/leads';
import { FormNuevoLead } from '../Formularios';
import Encabezado from '../../Encabezado';

export const dynamic = 'force-dynamic';

export default async function NuevoLead() {
  await requireEquipo();
  return (
    <>
      <p style={{ margin: '0 0 8px' }}><Link href="/ventas">← Embudo</Link></p>
      <Encabezado icono="agregar" titulo="Cargar contacto">Para alguien que llegó por otro lado: mail, llamada o recomendación. Queda asignado a vos.</Encabezado>
      <FormNuevoLead etapas={ETAPAS} />
    </>
  );
}
