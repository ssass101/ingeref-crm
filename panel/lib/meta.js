// Cliente minimo de la Graph API de Meta: WhatsApp Cloud API e Instagram (via Pagina).
// Es la unica pieza del panel que habla con Meta. n8n tiene su propia copia de estas
// llamadas en el workflow del agente.
//
// Variables de entorno:
//   META_TOKEN          token de usuario del sistema del BM de Canvas, con los activos de
//                       Ingeref asignados (WABA, Pagina, Instagram). Permisos:
//                       whatsapp_business_messaging, whatsapp_business_management,
//                       whatsapp_business_manage_events, pages_messaging,
//                       instagram_manage_messages, instagram_manage_events.
//   META_GRAPH_VERSION  opcional, por defecto v24.0.

import { q } from './db';

const VERSION = () => process.env.META_GRAPH_VERSION || 'v24.0';
export const GRAPH = () => `https://graph.facebook.com/${VERSION()}`;
export const metaConfigurado = () => Boolean(process.env.META_TOKEN);

export async function graph(path, { method = 'GET', body, token = process.env.META_TOKEN, timeout = 15000 } = {}) {
  const res = await fetch(`${GRAPH()}${path}`, {
    method,
    // Un FormData (subida de archivos) lleva su propio Content-Type.
    headers: { Authorization: `Bearer ${token}`, ...(body && !(body instanceof FormData) ? { 'Content-Type': 'application/json' } : {}) },
    body: body instanceof FormData ? body : body ? JSON.stringify(body) : undefined,
    signal: AbortSignal.timeout(timeout),
  });
  const json = await res.json().catch(() => ({}));
  return { res, json, error: json?.error || null };
}

// Cuenta conectada (fila de hestia.cuentas): canal, perfil, ids de Meta.
export async function cuentaDe(accountId) {
  const rows = await q('SELECT * FROM hestia.cuentas WHERE account_id = $1', [accountId]);
  return rows[0] ?? null;
}

// Token de la Pagina vinculada a Instagram (los mensajes de IG salen por la Pagina).
// Se pide con el token del sistema y se guarda en memoria una hora.
const tokensPagina = new Map();
export async function tokenDePagina(pageId) {
  const c = tokensPagina.get(pageId);
  if (c && c.vence > Date.now()) return c.token;
  const { res, json } = await graph(`/${encodeURIComponent(pageId)}?fields=access_token`);
  if (!res.ok || !json.access_token) throw new Error(`Meta no devolvió el token de la página ${pageId}`);
  tokensPagina.set(pageId, { token: json.access_token, vence: Date.now() + 60 * 60 * 1000 });
  return json.access_token;
}
