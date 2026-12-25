// Mandar un archivo desde la bandeja y dejar constancia: el mensaje, la copia del archivo y una
// línea en el historial del contacto (qué se mandó, quién y cuándo).

import { q } from './db';
import { estadoCharla, PAUSA_HORAS } from './leads';
import { autorDe, enTransaccion, leadDeCharla, ponerPausa } from './charlas';
import { enviarArchivo } from './mensajeria';
import { ENVIOS, revisarArchivo } from './archivos-tipos';

// El contenido tiene que ser lo que dice el nombre: si no, Meta acepta el envío y después no lo entrega.
const FIRMAS = {
  'image/jpeg': (b) => b[0] === 0xff && b[1] === 0xd8,
  'image/png': (b) => b.subarray(1, 4).toString('latin1') === 'PNG',
  'image/webp': (b) => b.subarray(8, 12).toString('latin1') === 'WEBP',
  'application/pdf': (b) => b.subarray(0, 1024).includes('%PDF'),
};

export async function mandarArchivo(user, { leadId, tipo, detalle, texto, nombre, datos }) {
  const lead = await leadDeCharla(user, leadId);
  if (!lead) return { error: 'Esta charla no existe o fue cargada a mano.' };
  if (!Object.hasOwn(ENVIOS, tipo)) return { error: 'Elegí si es un documento o un presupuesto.' };
  const limpio = nombre.replace(/[\x00-\x1f\x7f/\\]/g, '_').slice(-200);
  const r = revisarArchivo(lead.origen, limpio, datos.length);
  if (r.error) return r;
  if (FIRMAS[r.mime] && !FIRMAS[r.mime](datos)) {
    return { error: 'El contenido del archivo no coincide con su extensión. Abrilo y guardalo de nuevo como PDF o JPG.' };
  }
  const mensaje = texto.trim();
  if (mensaje.length > 1000) return { error: 'El mensaje que acompaña a un archivo puede tener hasta 1.000 caracteres. Acortalo o mandalo aparte.' };
  const est = await estadoCharla(lead);
  if (!est.ventanaAbierta) {
    return { error: 'Pasaron más de 24 h desde el último mensaje del cliente: Meta no deja mandar archivos.', fueraDeVentana: true };
  }

  const nota = detalle.replace(/\s+/g, ' ').trim().slice(0, 120) || null;
  const e = await enviarArchivo({
    accountId: lead.account_id, conversationId: lead.conversation_id, datos, mime: r.mime, clase: r.clase, nombre: limpio, texto: mensaje,
  });
  if (!e.ok) return e;

  // El archivo ya salió: si falla algo de acá en adelante no hay que reintentar, solo avisar.
  try {
    await enTransaccion(async (cx) => {
      const { rows: [m] } = await cx.query(
        `INSERT INTO hestia.mensajes
           (ts, account_id, conversation_id, canal, direccion, texto, event_id, respuesta_automatica, usuario_id,
            media_tipo, media_id, media_mime, media_nombre, envio_tipo, envio_detalle)
         VALUES (now(), $1, $2, $3, 'saliente', $4, $5, false, $6, $7, $8, $9, $10, $11, $12) RETURNING id`,
        [lead.account_id, lead.conversation_id, lead.origen, e.aviso ? null : mensaje || null, e.messageId, user.id,
          r.clase, e.mediaId, r.mime, limpio, tipo, nota]
      );
      await cx.query('INSERT INTO hestia.archivos (mensaje_id, mime, bytes, datos) VALUES ($1, $2, $3, $4)', [m.id, r.mime, datos.length, datos]);
      await cx.query(
        `INSERT INTO hestia.lead_eventos (lead_id, tipo, a, detalle, autor, usuario_id) VALUES ($1, 'archivo', $2, $3, $4, $5)`,
        [lead.id, tipo, `Se mandó un ${ENVIOS[tipo].toLowerCase()}: ${limpio}${nota ? ` (${nota})` : ''}`, autorDe(user), user.id]
      );
      await cx.query(
        `UPDATE hestia.leads SET actualizado_en = now(), leido_hasta = now(), asignado_a = coalesce(asignado_a, $2) WHERE id = $1`,
        [lead.id, user.id]
      );
    });
  } catch (err) {
    console.error('[panel] guardar archivo enviado:', err.message);
    e.aviso = 'El archivo se mandó, pero no se pudo registrar en el panel. Anotalo en Notas.';
  }
  try {
    await ponerPausa(lead, PAUSA_HORAS, 'respuesta manual', user);
  } catch (err) {
    console.error('[panel] pausa tras mandar un archivo:', err.message);
    e.aviso ||= 'El archivo se mandó, pero el agente no quedó en pausa. Pausalo con el botón.';
  }
  const [{ etapa }] = await q('SELECT etapa FROM hestia.leads WHERE id = $1', [lead.id]);
  return { ok: true, aviso: e.aviso, ofrecerEtapa: tipo === 'presupuesto' && ['nuevo', 'calificado', 'visita'].includes(etapa) };
}
