import Anthropic from '@anthropic-ai/sdk';
import { getUser, falta2fa } from '@/lib/auth';
import { PRUEBA, validarAjustes } from '@/lib/agente';
import { probarAgente, pruebaActiva } from '@/lib/agente-prueba';

export const dynamic = 'force-dynamic';

const error = (texto, status) => Response.json({ error: texto }, { status });
const MARCAS = ['', 'calificado', 'perdido'];

// Un mensaje del chat de prueba. La charla vive en el navegador y viaja entera cada vez.
export async function POST(req) {
  const user = await getUser();
  if (!user || user.rol !== 'admin' || falta2fa(user)) return error('Sin acceso.', 401);
  if (!pruebaActiva()) return error('Falta la clave de Claude (ANTHROPIC_API_KEY) en el servidor.', 503);

  const body = await req.json().catch(() => null);
  const { error: malo, valores } = validarAjustes(body?.ajustes);
  if (malo) return error(malo, 400);
  const charla = Array.isArray(body.mensajes) ? body.mensajes : [];
  if (charla.length > PRUEBA.mensajes) return error('La prueba llegó al máximo de mensajes. Tocá «Empezar de nuevo».', 400);
  const mensajes = charla.map((m) => {
    const texto = String(m?.texto || '').trim();
    if (m?.rol === 'cliente') return { rol: 'cliente', texto: texto.slice(0, PRUEBA.largo) };
    return {
      rol: 'agente', texto, marca: MARCAS.includes(m?.marca) ? m.marca : '', linea: String(m?.linea || ''),
      datos: m?.datos && typeof m.datos === 'object' && !Array.isArray(m.datos) ? m.datos : {},
    };
  });
  if (mensajes.at(-1)?.rol !== 'cliente' || mensajes.some((m) => !m.texto)) return error('Escribí un mensaje.', 400);

  try {
    const r = await probarAgente(String(body.perfil || ''), valores, mensajes);
    return r ? Response.json(r) : error('Ese agente ya no existe.', 404);
  } catch (err) {
    console.error('[panel] prueba del agente:', err.message);
    if (err instanceof Anthropic.APIError) {
      return error(/credit balance/i.test(err.message)
        ? 'La cuenta de Claude se quedó sin saldo. El agente en vivo tampoco puede contestar.'
        : 'Claude no respondió. Probá de nuevo en un momento.', 502);
    }
    return error('No se pudo hacer la prueba. Probá de nuevo.', 500);
  }
}
