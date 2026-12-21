import { redirect } from 'next/navigation';
import { requireEquipo } from '@/lib/auth';

export const dynamic = 'force-dynamic';

// La ficha del lead ahora vive en la bandeja (charla + etapa + notas en una pantalla).
export default async function FichaLead({ params }) {
  await requireEquipo();
  const { id } = await params;
  redirect(`/ventas/bandeja?lead=${encodeURIComponent(id)}`);
}
