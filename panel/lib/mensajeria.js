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

  const { res, json, error } = r;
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
