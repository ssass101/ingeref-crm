import { q } from './db';

// Nombres de campaña, conjunto y anuncio de Meta para los leads que llegan de un anuncio.
//
// Cuando alguien escribe desde un anuncio que abre WhatsApp, Meta manda en el primer mensaje
// solo el id del anuncio (n8n lo guarda en hestia.conversacion_origen.source_id). Para ver de
// que campaña vino, el panel le pregunta a la API de Meta por ese id y guarda los nombres en
// hestia.meta_anuncios. Corre solo cada 10 minutos (instrumentation.js).
//
// Necesita META_ADS_TOKEN: token de un usuario del sistema del portfolio comercial (BM de Canvas)
// con permiso ads_read sobre la cuenta publicitaria. Sin el token no hace nada y el panel
// muestra "Anuncio" sin nombres.

const VERSION = process.env.META_GRAPH_VERSION || 'v24.0';
const POR_LLAMADA = 50; // la API acepta hasta 50 ids juntos
const REFRESCAR_HORAS = 24; // para tomar cambios de nombre
const REINTENTAR_HORAS = 6; // si Meta dio error con ese id

const TOKEN = () => process.env.META_ADS_TOKEN || process.env.META_TOKEN;
export const metaAnunciosConfigurado = () => Boolean(TOKEN());

export async function migrarMetaAnuncios(qq = q) {
  await qq(`CREATE TABLE IF NOT EXISTS hestia.meta_anuncios (
    ad_id text PRIMARY KEY,
    anuncio text,
    conjunto_id text,
    conjunto text,
    campana_id text,
    campana text,
    error text,
    actualizado_en timestamptz NOT NULL DEFAULT now()
  )`);
}

// Ids de anuncio que faltan, o que hay que refrescar.
async function pendientes() {
  const filas = await q(
    `SELECT DISTINCT co.source_id AS id
       FROM hestia.conversacion_origen co
       LEFT JOIN hestia.meta_anuncios ma ON ma.ad_id = co.source_id
      WHERE co.source_type = 'ad' AND co.source_id ~ '^[0-9]+$'
        AND (ma.ad_id IS NULL
             OR (ma.error IS NULL AND ma.actualizado_en < now() - ($1 || ' hours')::interval)
             OR (ma.error IS NOT NULL AND ma.actualizado_en < now() - ($2 || ' hours')::interval))
      LIMIT 500`,
    [String(REFRESCAR_HORAS), String(REINTENTAR_HORAS)]
  );
  return filas.map((f) => f.id);
}

async function consultar(ids) {
  const url = `https://graph.facebook.com/${VERSION}/?ids=${ids.join(',')}` +
    '&fields=' + encodeURIComponent('name,adset{id,name},campaign{id,name}');
  const r = await fetch(url, {
    headers: { Authorization: `Bearer ${TOKEN()}` },
    signal: AbortSignal.timeout(20000),
  });
  const json = await r.json().catch(() => ({}));
  if (!r.ok) {
    const msg = json?.error?.message || `HTTP ${r.status}`;
    // Con varios ids, un id malo hace fallar todo el pedido: se prueba de a uno.
    if (ids.length > 1) {
      const res = {};
      for (const id of ids) Object.assign(res, await consultar([id]));
      return res;
    }
    return { [ids[0]]: { error: msg.slice(0, 300) } };
  }
  return json;
}

async function guardar(id, d) {
  if (!d || d.error) {
    await q(
      `INSERT INTO hestia.meta_anuncios (ad_id, error, actualizado_en) VALUES ($1, $2, now())
       ON CONFLICT (ad_id) DO UPDATE SET error = EXCLUDED.error, actualizado_en = now()`,
      [id, d?.error || 'Meta no devolvió el anuncio']
    );
    return;
  }
  await q(
    `INSERT INTO hestia.meta_anuncios (ad_id, anuncio, conjunto_id, conjunto, campana_id, campana, error, actualizado_en)
     VALUES ($1, $2, $3, $4, $5, $6, NULL, now())
     ON CONFLICT (ad_id) DO UPDATE SET anuncio = EXCLUDED.anuncio, conjunto_id = EXCLUDED.conjunto_id,
       conjunto = EXCLUDED.conjunto, campana_id = EXCLUDED.campana_id, campana = EXCLUDED.campana,
       error = NULL, actualizado_en = now()`,
    [id, d.name || null, d.adset?.id || null, d.adset?.name || null, d.campaign?.id || null, d.campaign?.name || null]
  );
}

// Completa los nombres que falten. Devuelve cuantos anuncios reviso.
export async function resolverAnuncios() {
  if (!metaAnunciosConfigurado()) return 0;
  const ids = await pendientes();
  for (let i = 0; i < ids.length; i += POR_LLAMADA) {
    const tanda = ids.slice(i, i + POR_LLAMADA);
    const res = await consultar(tanda);
    for (const id of tanda) await guardar(id, res[id]);
  }
  return ids.length;
}
