// Envio de mails transaccionales por Resend (API REST, sin dependencias).
// Variables de entorno:
//   RESEND_API_KEY  clave de Resend (obligatoria para enviar)
//   MAIL_FROM       remitente, por ejemplo "Ingeref CRM <avisos@crm.ingeref.com.ar>"
//                   (el dominio tiene que estar verificado en Resend)

const FROM = () => process.env.MAIL_FROM || 'Ingeref CRM <avisos@localhost>';

// attachments: [{ filename, content (base64) }] opcional.
export async function enviarMail({ to, subject, html, text, attachments }) {
  const key = process.env.RESEND_API_KEY;
  if (!key) throw new Error('Falta RESEND_API_KEY');
  const res = await fetch('https://api.resend.com/emails', {
    method: 'POST',
    headers: { Authorization: `Bearer ${key}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ from: FROM(), to: Array.isArray(to) ? to : [to], subject, html, text, ...(attachments ? { attachments } : {}) }),
  });
  if (!res.ok) {
    const body = await res.text().catch(() => '');
    throw new Error(`Resend ${res.status}: ${body.slice(0, 200)}`);
  }
}

const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c]));

export function mailRecuperacion({ nombre, url }) {
  const saludo = nombre ? `Hola ${nombre},` : 'Hola,';
  const text =
    `${saludo}\n\nRecibimos un pedido para restablecer tu contraseña del CRM de Ingeref.\n` +
    `Entrá a este link (vale 1 hora y se puede usar una sola vez):\n${url}\n\n` +
    `Si no lo pediste vos, ignorá este mail: tu contraseña no cambia.\n`;
  const html =
    `<div style="font-family:Arial,sans-serif;font-size:15px;line-height:1.5;color:#222;max-width:480px">` +
    `<p>${esc(saludo)}</p>` +
    `<p>Recibimos un pedido para restablecer tu contraseña del CRM de Ingeref.</p>` +
    `<p><a href="${esc(url)}" style="display:inline-block;background:#111;color:#fff;padding:10px 18px;border-radius:6px;text-decoration:none">Elegir nueva contraseña</a></p>` +
    `<p style="font-size:13px;color:#666">El link vale 1 hora y se puede usar una sola vez. ` +
    `Si no lo pediste vos, ignorá este mail: tu contraseña no cambia.</p></div>`;
  return { subject: 'Restablecer tu contraseña del CRM de Ingeref', html, text };
}
