// Envio de mensajes desde el panel (respuesta manual en la bandeja), por WhatsApp Cloud API
// o Instagram, segun la cuenta de la charla. Usa la Graph API de Meta directo (sin Zernio).

import { graph, cuentaDe, tokenDePagina, metaConfigurado } from './meta';

export const mensajeriaConfigurada = () => metaConfigurado();

// Errores de Meta que significan "fuera de la ventana de 24 h".
// WhatsApp: 131047 (re-engagement). Instagram/Messenger: 10 con subcodigo 2018278, o 551.
const fueraDeVentana = (e) =>
  e && (e.code === 131047 || (e.code === 10 && e.error_subcode === 2018278) || e.code === 551);

// Devuelve { ok: true, messageId } o { error, fueraDeVentana? }.
export async function enviarTexto({ accountId, conversationId, texto }) {
  if (!metaConfigurado()) return { error: 'Falta configurar META_TOKEN en Railway.' };
  const cuenta = await cuentaDe(accountId);
  if (!cuenta) return { error: 'La cuenta de esta charla no está dada de alta en el CRM.' };

  let r;
  try {
    if (cuenta.canal === 'whatsapp') {
      r = await graph(`/${encodeURIComponent(accountId)}/messages`, {
        method: 'POST',
        body: { messaging_product: 'whatsapp', recipient_type: 'individual', to: conversationId, type: 'text', text: { body: texto } },
      });
    } else {
      if (!cuenta.page_id) return { error: 'Falta la página de Facebook vinculada a esta cuenta de Instagram.' };
      const token = await tokenDePagina(cuenta.page_id);
      r = await graph(`/${encodeURIComponent(cuenta.page_id)}/messages`, {
        method: 'POST',
        token,
        body: { recipient: { id: conversationId }, messaging_type: 'RESPONSE', message: { text: texto } },
      });
    }
  } catch (err) {
    console.error('[panel] envio Meta:', err.message);
    return { error: 'No se pudo conectar con Meta. Probá de nuevo.' };
  }

  return resultado(r);
}

function resultado({ res, json, error }) {
  if (res.ok && !error) {
    return { ok: true, messageId: json?.messages?.[0]?.id || json?.message_id || null };
  }
  console.error('[panel] envio Meta: HTTP', res.status, error?.code, error?.error_subcode || '', error?.message || '');
  if (fueraDeVentana(error)) {
    return { error: 'Pasaron más de 24 h desde el último mensaje del cliente: Meta no deja escribir libre.', fueraDeVentana: true };
  }
  if (error?.code === 190) return { error: 'Meta rechazó el token. Revisá META_TOKEN.' };
  if (error?.code === 131056 || error?.code === 4 || error?.code === 80007) {
    return { error: 'Demasiados mensajes seguidos a este contacto. Esperá un minuto.' };
  }
  return { error: 'Meta no pudo mandar el mensaje. Probá de nuevo en un rato.' };
}

// Manda un archivo con un texto opcional. En WhatsApp primero se sube (ahi Meta revisa formato
// y tamaño) y despues se manda; en Instagram va todo junto y el texto sale en otro mensaje.
// Devuelve { ok: true, messageId, mediaId, textoId?, aviso? } o { error, fueraDeVentana? }.
export async function enviarArchivo({ accountId, conversationId, datos, mime, clase, nombre, texto }) {
  if (!metaConfigurado()) return { error: 'Falta configurar META_TOKEN en Railway.' };
  const cuenta = await cuentaDe(accountId);
  if (!cuenta) return { error: 'La cuenta de esta charla no está dada de alta en el CRM.' };
  const blob = new Blob([datos], { type: mime });
  const form = new FormData();
  try {
    if (cuenta.canal === 'whatsapp') {
      form.set('messaging_product', 'whatsapp');
      form.set('type', mime);
      form.set('file', blob, nombre);
      const sub = await graph(`/${encodeURIComponent(accountId)}/media`, { method: 'POST', body: form, timeout: 90000 });
      if (!sub.res.ok || !sub.json.id) {
        console.error('[panel] subir archivo a Meta: HTTP', sub.res.status, sub.error?.code, sub.error?.message || '');
        if (sub.error?.code === 190) return { error: 'Meta rechazó el token. Revisá META_TOKEN.' };
        return { error: 'WhatsApp no aceptó el archivo. Fijate que no esté dañado o probá en PDF.' };
      }
      const media = { id: sub.json.id, ...(texto ? { caption: texto } : {}), ...(clase === 'document' ? { filename: nombre } : {}) };
      const r = resultado(await graph(`/${encodeURIComponent(accountId)}/messages`, {
        method: 'POST',
        body: { messaging_product: 'whatsapp', recipient_type: 'individual', to: conversationId, type: clase, [clase]: media },
      }));
      return r.ok ? { ...r, mediaId: sub.json.id } : r;
    }

    if (!cuenta.page_id) return { error: 'Falta la página de Facebook vinculada a esta cuenta de Instagram.' };
    const token = await tokenDePagina(cuenta.page_id);
    form.set('recipient', JSON.stringify({ id: conversationId }));
    form.set('messaging_type', 'RESPONSE');
    form.set('message', JSON.stringify({ attachment: { type: clase === 'document' ? 'file' : clase, payload: {} } }));
    // Instagram no acepta nombres con acentos ni otros simbolos.
    form.set('filedata', blob, nombre.normalize('NFD').replace(/[^\x20-\x7e]/g, '') || 'archivo');
    const r = resultado(await graph(`/${encodeURIComponent(cuenta.page_id)}/messages`, { method: 'POST', token, body: form, timeout: 90000 }));
    if (!r.ok) return r;
    const envio = { ...r, mediaId: r.messageId || 'enviado' };
    if (!texto) return envio;
    const t = await enviarTexto({ accountId, conversationId, texto });
    return t.ok ? { ...envio, textoId: t.messageId } : { ...envio, aviso: 'El archivo salió, pero el texto no. Mandalo aparte.' };
  } catch (err) {
    console.error('[panel] envio de archivo a Meta:', err.message);
    return { error: 'No se pudo conectar con Meta. Fijate si el archivo le llegó antes de probar de nuevo.' };
  }
}
