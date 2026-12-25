import { getUser, falta2fa } from '@/lib/auth';
import { mandarArchivo } from '@/lib/envio-archivos';
import { MAX_ARCHIVO, fmtPeso } from '@/lib/archivos-tipos';

export const dynamic = 'force-dynamic';

const no = (error, status = 400) => Response.json({ error }, { status });

// Manda un archivo desde la bandeja. Es una ruta y no una acción del servidor porque las
// acciones aceptan hasta 1 MB.
export async function POST(req) {
  const user = await getUser();
  if (!user || falta2fa(user)) return no('Tu sesión se cerró. Volvé a entrar.', 401);
  // Solo desde el propio CRM.
  const origen = req.headers.get('origin');
  const host = req.headers.get('x-forwarded-host') || req.headers.get('host');
  if (!origen || !URL.canParse(origen) || new URL(origen).host !== host) return no('Pedido no válido.', 403);
  if (!(Number(req.headers.get('content-length')) <= MAX_ARCHIVO + 64 * 1024)) {
    return no(`El archivo puede pesar hasta ${fmtPeso(MAX_ARCHIVO).replace(',0', '')}.`, 413);
  }
  try {
    const form = await req.formData();
    const archivo = form.get('archivo');
    if (!archivo || typeof archivo === 'string') return no('Elegí un archivo.');
    const campo = (k) => (typeof form.get(k) === 'string' ? form.get(k) : '');
    const r = await mandarArchivo(user, {
      leadId: campo('lead'), tipo: campo('tipo'), detalle: campo('detalle'), texto: campo('texto'),
      nombre: archivo.name || 'archivo', datos: Buffer.from(await archivo.arrayBuffer()),
    });
    return Response.json(r);
  } catch (err) {
    console.error('[panel] mandar archivo:', err.message);
    return no('No se pudo mandar el archivo. Fijate en la charla si salió antes de probar de nuevo.', 500);
  }
}
