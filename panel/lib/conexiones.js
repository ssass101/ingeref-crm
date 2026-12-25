import { q } from './db';
import { graph, metaConfigurado, tokenDePagina } from './meta';

// Qué WhatsApp o Instagram atiende cada embudo y si funciona de verdad. Que la cuenta esté
// cargada en hestia.cuentas no alcanza: el estado se le pregunta a Meta y se recuerda unos
// minutos para no demorar las pantallas.

const VIGENCIA = 5 * 60 * 1000;
const VIGENCIA_ERROR = 30 * 1000;
const ESPERA = 6000;
const estados = new Map();
// Último número o usuario que informó Meta de cada cuenta: no cambia, así que no vence.
const numeros = new Map();

const ESTADO_NUMERO = {
  PENDING: 'Meta todavía no terminó de activar el número.',
  DISCONNECTED: 'El número está desconectado en Meta.',
  UNVERIFIED: 'Falta verificar el número en Meta.',
  BANNED: 'Meta bloqueó el número.',
  RESTRICTED: 'Meta restringió el número.',
  FLAGGED: 'Meta marcó el número por baja calidad.',
};

const falla = (detalle, extra) => ({ estado: 'error', detalle, ...extra });

// Meta responde 5xx, códigos 1 y 2 o de límite de uso cuando el problema es pasajero suyo.
const pasajero = (res, error) => res.status >= 500 || [1, 2, 4, 17, 32, 613, 80007].includes(error?.code);

function errorDeMeta(res, error) {
  if (pasajero(res, error)) return { estado: 'sin_verificar', detalle: 'Meta no pudo responder ahora.' };
  if (error?.code === 190) return falla('Venció el permiso para usar la cuenta de Meta.');
  return falla('Meta no reconoce esta cuenta o falta darle permiso al CRM.');
}

async function consultarWhatsapp(c) {
  const { res, json, error } = await graph(
    `/${encodeURIComponent(c.account_id)}?fields=display_phone_number,status,health_status`, { timeout: ESPERA }
  );
  if (!res.ok) return errorDeMeta(res, error);
  const numero = json.display_phone_number || null;
  if (json.status !== 'CONNECTED') return falla(ESTADO_NUMERO[json.status] || 'El número no figura conectado en Meta.', { numero });
  let aviso = '';
  if (json.health_status?.can_send_message === 'BLOCKED') {
    // 141006 = la cuenta de WhatsApp no tiene forma de pago. Meta lo informa como bloqueo, pero
    // solo impide iniciar conversaciones: contestarle a quien escribe sigue andando.
    const errores = (json.health_status.entities || []).filter((x) => x.can_send_message === 'BLOCKED').flatMap((x) => x.errors || []);
    if (!errores.length || errores.some((e) => e.error_code !== 141006)) return falla('Meta no deja enviar mensajes desde este número.', { numero });
    aviso = 'Falta la forma de pago en Meta: contesta a quien escribe, pero no puede iniciar conversaciones.';
  }
  // Sin esta suscripción el número anda, pero los mensajes no llegan al CRM.
  if (!c.waba_id) return { estado: 'sin_verificar', detalle: ['Falta cargar la cuenta de WhatsApp para comprobar si los mensajes llegan al CRM.', aviso].filter(Boolean).join(' '), numero };
  const apps = await graph(`/${encodeURIComponent(c.waba_id)}/subscribed_apps`, { timeout: ESPERA });
  if (!apps.res.ok) return { ...errorDeMeta(apps.res, apps.error), numero };
  const app = json.health_status?.entities?.find((x) => x.entity_type === 'APP')?.id;
  const recibe = apps.json.data?.some((a) => !app || a.whatsapp_business_api_data?.id === app);
  if (!recibe) return falla('El número funciona, pero sus mensajes no están llegando al CRM.', { numero });
  return { estado: 'conectado', numero, detalle: aviso };
}

async function consultarInstagram(c) {
  if (!c.page_id) return falla('Falta vincular la página de Facebook de esta cuenta.');
  const pagina = await graph(`/${encodeURIComponent(c.page_id)}?fields=instagram_business_account{id,username}`, { timeout: ESPERA });
  if (!pagina.res.ok) return errorDeMeta(pagina.res, pagina.error);
  const ig = pagina.json.instagram_business_account;
  if (ig?.id !== c.account_id) return falla('La página de Facebook no está vinculada a esta cuenta de Instagram.');
  const numero = ig.username ? `@${ig.username}` : null;
  const token = await tokenDePagina(c.page_id);
  const apps = await graph(`/${encodeURIComponent(c.page_id)}/subscribed_apps`, { token, timeout: ESPERA });
  if (!apps.res.ok) {
    return { estado: 'sin_verificar', detalle: 'La cuenta existe, pero no se pudo comprobar si sus mensajes llegan al CRM.', numero };
  }
  const recibe = apps.json.data?.some((a) => a.subscribed_fields?.includes('messages'));
  return recibe ? { estado: 'conectado', numero } : falla('La cuenta existe, pero sus mensajes no están llegando al CRM.', { numero });
}

async function estadoDe(c) {
  if (!c.activa) return { estado: 'pausado', detalle: 'La agencia apagó esta cuenta: el agente no contesta.' };
  if (!metaConfigurado()) return { estado: 'sin_verificar', detalle: 'Falta la clave de Meta en el servidor para comprobarlo.' };
  const previo = estados.get(c.account_id);
  if (previo && previo.vence > Date.now()) return previo.valor;
  let valor;
  try {
    valor = await (c.canal === 'instagram' ? consultarInstagram(c) : consultarWhatsapp(c));
  } catch (err) {
    console.error('[panel] estado de la cuenta de Meta:', err.message);
    valor = { estado: 'sin_verificar', detalle: 'Meta no respondió a tiempo.' };
  }
  if (valor.numero) numeros.set(c.account_id, valor.numero);
  estados.set(c.account_id, { valor, vence: Date.now() + (valor.estado === 'conectado' ? VIGENCIA : VIGENCIA_ERROR) });
  return valor;
}

// { idCuenta: { canal, nombre, numero } } para mostrar por dónde entró cada charla. El número lo
// sabe Meta: si todavía no se consultó se lo espera un momento, y si no llega va solo el nombre
// (la bandeja lo pide de nuevo cada pocos segundos).
export async function cuentasDeCharlas() {
  const filas = await q('SELECT account_id, canal, perfil, nombre, usuario, waba_id, page_id, activa FROM hestia.cuentas');
  const faltan = filas.filter((c) => !numeros.has(c.account_id));
  if (faltan.length) {
    await Promise.race([Promise.all(faltan.map(estadoDe)), new Promise((r) => { setTimeout(r, 1500); })]);
  }
  return Object.fromEntries(filas.map((c) => [c.account_id, {
    canal: c.canal,
    perfil: c.perfil,
    // El canal ya se ve en el logo: «WhatsApp empresas» queda «Empresas».
    nombre: (c.nombre || '').replace(/^(whatsapp|instagram)\s+/i, '').replace(/^./, (x) => x.toUpperCase()),
    numero: numeros.get(c.account_id) || c.usuario || '',
  }]));
}

// ¿Esta cuenta atiende a este embudo? Un número atiende a todos los embudos de su agente; el
// Instagram del agente de empresas también recibe consultas de hogares: las reparte por lo que
// dice la charla (ver TRIAGE_INSTAGRAM en prompts.js).
export const atiende = (c, e) => c.perfil === e.perfil || (c.canal === 'instagram' && c.perfil === 'b2b' && e.perfil === 'b2c');

// { idEmbudo: [cuenta] } de los embudos dados.
export async function conexionesDe(embudos) {
  const filas = await q(
    `SELECT c.account_id, c.canal, c.perfil, c.nombre, c.usuario, c.waba_id, c.page_id, c.activa,
            (SELECT max(m.ts) FROM hestia.mensajes m
              WHERE m.account_id = c.account_id AND m.direccion = 'entrante') AS ultimo
       FROM hestia.cuentas c ORDER BY c.canal DESC, c.creada_en, c.account_id`
  );
  const cuentas = await Promise.all(filas.map(async (c) => ({ ...c, ...(await estadoDe(c)) })));
  return Object.fromEntries(embudos.map((e) => [e.id, cuentas.filter((c) => atiende(c, e)).map((c) => ({
    id: c.account_id,
    canal: c.canal,
    numero: c.numero || c.usuario || c.nombre || (c.canal === 'instagram' ? 'Instagram' : 'WhatsApp'),
    estado: c.estado,
    detalle: c.detalle || '',
    ultimo: c.ultimo,
    compartido: embudos.filter((x) => x.id !== e.id && x.activo && atiende(c, x)).map((x) => x.nombre),
  }))]));
}
