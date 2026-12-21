import Link from 'next/link';
import { requireEquipo } from '@/lib/auth';
import { ETAPAS } from '@/lib/leads';
import { FormNuevoLead } from '../Formularios';

export const dynamic = 'force-dynamic';

export default async function NuevoLead() {
  await requireEquipo();
  return (
    <>
      <p style={{ margin: '0 0 8px' }}><Link href="/ventas">← Ventas</Link></p>
      <h1>Cargar lead</h1>
      <p className="sub">Para un lead que llegó por otro lado: mail, llamada o recomendación.</p>
      <FormNuevoLead etapas={ETAPAS} />
    </>
  );
}
