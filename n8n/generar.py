"""Genera los workflows de n8n de Ingeref (n8n/workflows/*.json).

Se editan aca y se regeneran con:  python3 n8n/generar.py
Asi el JSON queda consistente (ids, conexiones) y el codigo de los nodos se lee en un solo lugar.

Variables de entorno que usan los workflows (en el servicio de n8n):
  META_TOKEN          token de usuario del sistema (WhatsApp: enviar y bajar audios)
  META_PAGE_TOKEN     token de la pagina vinculada a Instagram (enviar por IG)
  META_VERIFY_TOKEN   texto que se carga en la app de Meta al suscribir el webhook
  META_APP_SECRET     secreto de la app: si esta, se valida la firma de cada webhook
  META_GRAPH_URL      opcional, por defecto https://graph.facebook.com/v24.0
  ANTHROPIC_API_KEY   clave de la API de Claude
  ANTHROPIC_MODEL     opcional, por defecto claude-sonnet-5-5
  ANTHROPIC_URL       opcional, por defecto https://api.anthropic.com/v1/messages
  GROQ_API_KEY        transcripcion de audios (si falta, el audio queda sin transcribir)
  AGENTE_ESPERA_SEG   opcional, segundos que espera para agrupar mensajes (por defecto 8)
Ademas: N8N_BLOCK_ENV_ACCESS_IN_NODE=false y NODE_FUNCTION_ALLOW_BUILTIN=crypto.
"""
import json
import os
import uuid

AQUI = os.path.dirname(os.path.abspath(__file__))
SALIDA = os.path.join(AQUI, 'workflows')
CRED_PG = {'postgres': {'id': 'INGEREF_DB', 'name': 'Ingeref DB'}}

GRAPH = "($env.META_GRAPH_URL || 'https://graph.facebook.com/v24.0')"


def uid(nombre):
    return str(uuid.uuid5(uuid.NAMESPACE_URL, 'ingeref/' + nombre))


class WF:
    def __init__(self, nombre):
        self.nombre = nombre
        self.nodes = []
        self.conn = {}

    def nodo(self, nombre, tipo, version, params, pos, **extra):
        n = {'parameters': params, 'id': uid(self.nombre + '/' + nombre), 'name': nombre,
             'type': tipo, 'typeVersion': version, 'position': pos}
        n.update(extra)
        self.nodes.append(n)
        return nombre

    def unir(self, desde, hacia, salida=0):
        outs = self.conn.setdefault(desde, {'main': []})['main']
        while len(outs) <= salida:
            outs.append([])
        outs[salida].append({'node': hacia, 'type': 'main', 'index': 0})

    def guardar(self, archivo):
        wf = {'name': self.nombre, 'nodes': self.nodes, 'connections': self.conn,
              'settings': {'executionOrder': 'v1', 'saveManualExecutions': True,
                           'callerPolicy': 'workflowsFromSameOwner'},
              'pinData': {}, 'active': False}
        with open(os.path.join(SALIDA, archivo), 'w', encoding='utf-8') as f:
            json.dump(wf, f, ensure_ascii=False, indent=2)
            f.write('\n')


def code(js, modo='runOnceForAllItems'):
    p = {'jsCode': js.strip() + '\n'}
    if modo != 'runOnceForAllItems':
        p['mode'] = modo
    return p


def sql(query, params_expr):
    return {'operation': 'executeQuery', 'query': query,
            'options': {'queryReplacement': '={{ ' + params_expr + ' }}'}}


def si(expr):
    """IF que pasa por la salida 0 cuando expr es verdadero."""
    return {'conditions': {'options': {'caseSensitive': True, 'leftValue': '', 'typeValidation': 'loose', 'version': 2},
                           'conditions': [{'id': uid(expr), 'leftValue': '={{ ' + expr + ' }}', 'rightValue': '',
                                           'operator': {'type': 'boolean', 'operation': 'true', 'singleValue': True}}],
                           'combinator': 'and'},
            'looseTypeValidation': True, 'options': {}}


def http(metodo, url_expr, body_expr=None, headers=None, extra_opts=None):
    p = {'method': metodo, 'url': '={{ ' + url_expr + ' }}', 'options': extra_opts or {}}
    if headers:
        p['sendHeaders'] = True
        p['headerParameters'] = {'parameters': [{'name': k, 'value': v} for k, v in headers]}
    if body_expr:
        p['sendBody'] = True
        p['specifyBody'] = 'json'
        p['jsonBody'] = '={{ JSON.stringify(' + body_expr + ') }}'
    return p


# ---------------------------------------------------------------------------------------
# Codigo de los nodos

NORMALIZAR = r"""
// Una salida por mensaje del cliente, igual para WhatsApp e Instagram.
// Si META_APP_SECRET esta cargado, descarta lo que no venga firmado por Meta.
const secreto = $env.META_APP_SECRET || '';
const salida = [];
for (const it of $input.all()) {
  const b = it.json.body || {};
  if (secreto) {
    const crypto = require('crypto');
    const crudo = it.binary && it.binary.data ? Buffer.from(it.binary.data.data, 'base64') : Buffer.from(JSON.stringify(b));
    const firma = 'sha256=' + crypto.createHmac('sha256', secreto).update(crudo).digest('hex');
    const llega = String((it.json.headers || {})['x-hub-signature-256'] || '');
    if (llega.length !== firma.length || !crypto.timingSafeEqual(Buffer.from(llega), Buffer.from(firma))) continue;
  }
  if (b.object === 'whatsapp_business_account') {
    for (const e of b.entry || []) for (const ch of e.changes || []) {
      const v = ch.value || {};
      const cuenta = v.metadata && v.metadata.phone_number_id;
      const nombres = {};
      for (const c of v.contacts || []) { const n = (c.profile && c.profile.name) || ''; if (c.wa_id) nombres[c.wa_id] = n; if (c.user_id) nombres[c.user_id] = n; }
      for (const m of v.messages || []) {
        let texto = '', tipo = '', id = '', mime = '', archivo = '';
        if (m.type === 'text') texto = (m.text && m.text.body) || '';
        else if (m.type === 'interactive') { const r = m.interactive || {}; texto = (r.button_reply || r.list_reply || {}).title || ''; }
        else if (m.type === 'button') texto = (m.button && m.button.text) || '';
        else if (m.type === 'location') { const l = m.location || {}; texto = `[Ubicación] ${l.name || ''} ${l.address || ''} (${l.latitude}, ${l.longitude})`.trim(); }
        else if (['image', 'audio', 'video', 'document', 'sticker'].includes(m.type)) {
          const d = m[m.type] || {}; tipo = m.type; id = d.id || ''; mime = d.mime_type || ''; texto = d.caption || ''; archivo = d.filename || '';
        } else if ((m.errors || []).some((x) => x.code === 131052)) texto = '[Archivo de más de 100 MB: WhatsApp no lo entregó]';
        else texto = `[${m.type}]`;
        const r = m.referral || null;
        salida.push({ json: {
          canal: 'whatsapp', account: cuenta, conv: m.from || m.from_user_id, tel: m.from || '', nombre: nombres[m.from] || nombres[m.from_user_id] || '',
          event_id: m.id, texto, media_tipo: tipo, media_id: id, media_mime: mime, media_nombre: archivo, media_url: '',
          origen: r ? { source_type: r.source_type || '', source_id: r.source_id || '', source_url: r.source_url || '',
                        ctwa_clid: r.ctwa_clid || '', headline: r.headline || '', body: r.body || '',
                        media_type: r.media_type || '', image_url: r.image_url || r.thumbnail_url || '', raw: r } : null,
        } });
      }
    }
  } else if (b.object === 'instagram') {
    for (const e of b.entry || []) for (const ev of e.messaging || []) {
      const msg = ev.message;
      if (!msg || msg.is_echo || msg.is_deleted) continue;
      // Varias fotos juntas llegan en un solo evento: sale un mensaje por cada una.
      const adjuntos = msg.attachments && msg.attachments.length ? msg.attachments : [null];
      for (const [i, adj] of adjuntos.entries()) {
      let tipo = '', url = '';
      if (adj) { tipo = adj.type === 'image' ? 'image' : adj.type === 'audio' ? 'audio' : adj.type === 'video' ? 'video' : 'document'; url = (adj.payload && adj.payload.url) || ''; }
      const r = i === 0 ? msg.referral || ev.referral || null : null;
      const ad = (r && r.ads_context_data) || {};
      salida.push({ json: {
        canal: 'instagram', account: ev.recipient.id, conv: ev.sender.id, tel: '', nombre: '',
        event_id: i ? `${msg.mid}#${i}` : msg.mid, texto: i ? '' : msg.text || (msg.quick_reply && msg.quick_reply.payload) || '',
        media_tipo: tipo, media_id: url, media_mime: '', media_nombre: '', media_url: url,
        origen: r ? { source_type: r.source || 'ad', source_id: r.ad_id || '', source_url: '', ctwa_clid: '',
                      headline: ad.ad_title || '', body: '', media_type: ad.photo_url ? 'image' : '',
                      image_url: ad.photo_url || '', raw: r } : null,
      } });
      }
    }
  }
}
return salida;
"""

URL_AUDIO = r"""
// WhatsApp da un id: la URL real (temporal) sale de la Graph API.
return { json: { ...$('Normalizar').item.json, media_url: $json.url || '' } };
"""

TEXTO_AUDIO = r"""
const base = $('Normalizar').item.json;
const t = ($json.text || '').trim();
return { json: { ...base, texto: [base.texto, t ? `[Audio] ${t}` : '[Audio sin transcribir]'].filter(Boolean).join('\n') } };
"""

PROCESAR = r"""
// Separa el mensaje de las marcas del agente ([[...]]) y arma lo que se manda y se registra.
const n = $('Normalizar').item.json;
const crudo = (($json.content || []).filter(b => b.type === 'text').map(b => b.text).join('\n')).trim();
let linea = '', marca = '';
const datos = {};
const l = crudo.match(/\[\[LINEA:\s*([a-z0-9_]+)\s*\]\]/i);
if (l) linea = l[1].toLowerCase();
for (const d of crudo.matchAll(/\[\[DATOS:\s*(\{[\s\S]*?\})\s*\]\]/g)) {
  try { Object.assign(datos, JSON.parse(d[1])); } catch (e) { /* JSON roto: se ignora */ }
}
if (/\[\[BOT\]\]/i.test(crudo)) marca = 'bot';
else if (/\[\[CORTE_INSULTO\]\]/i.test(crudo)) marca = 'corte_insulto';
else if (/\[\[CORTE_NO_CLIENTE\]\]/i.test(crudo)) marca = 'corte_no_cliente';
else if (/\[\[PERDIDO\]\]/i.test(crudo)) marca = 'perdido';
else if (/\[\[CALIFICADO\]\]/i.test(crudo)) marca = 'calificado';
// Si la respuesta se cortó a mitad de una marca, ese resto tampoco le llega al cliente.
let texto = crudo.replace(/\[\[[\s\S]*?\]\]/g, '').replace(/\[\[[A-Z_]*(\]|:[\s\S]*)?$|\[$/, '').replace(/\n{3,}/g, '\n\n').trim();
if (marca === 'bot') texto = '';
else if (!texto) texto = 'Gracias por escribirnos. En breve te respondemos por acá.';
if (n.canal === 'instagram' && texto.length > 1000) texto = texto.slice(0, 990).trim() + '…';
return { json: { canal: n.canal, account: n.account, conv: n.conv, page_id: $('Registrar entrada').item.json.r.page_id || '',
                 texto, marca, linea, datos } };
"""

# ---------------------------------------------------------------------------------------
# Agente


def agente():
    w = WF('Ingeref - Agente')
    v = w.nodo('Webhook verificar', 'n8n-nodes-base.webhook', 2,
               {'path': 'meta', 'responseMode': 'responseNode', 'options': {}}, [0, -300],
               webhookId=uid('wh-get'))
    r = w.nodo('Responder verificación', 'n8n-nodes-base.respondToWebhook', 1.1,
               {'respondWith': 'text',
                'responseBody': "={{ $json.query['hub.verify_token'] === $env.META_VERIFY_TOKEN ? $json.query['hub.challenge'] : 'token incorrecto' }}",
                'options': {}}, [220, -300])
    w.unir(v, r)

    wh = w.nodo('Webhook Meta', 'n8n-nodes-base.webhook', 2,
                {'httpMethod': 'POST', 'path': 'meta', 'options': {'rawBody': True}}, [0, 0],
                webhookId=uid('wh-post'))
    nor = w.nodo('Normalizar', 'n8n-nodes-base.code', 2, code(NORMALIZAR), [220, 0])
    w.unir(wh, nor)

    # Origen del anuncio (para el panel y CAPI)
    hay_ad = w.nodo('¿Viene de anuncio?', 'n8n-nodes-base.if', 2.2, si('!!$json.origen'), [440, -220])
    orig = w.nodo('Guardar origen', 'n8n-nodes-base.postgres', 2.5, sql(
        """INSERT INTO hestia.conversacion_origen
  (account_id, conversation_id, source_type, source_id, source_url, ctwa_clid, headline, body, media_type, image_url, raw_referral)
VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11::jsonb)
ON CONFLICT (account_id, conversation_id) DO NOTHING""",
        "[$json.account, $json.conv, $json.origen.source_type, $json.origen.source_id, $json.origen.source_url, "
        "$json.origen.ctwa_clid, $json.origen.headline, $json.origen.body, $json.origen.media_type, "
        "$json.origen.image_url, JSON.stringify($json.origen.raw)]"),
        [660, -220], credentials=CRED_PG, continueOnFail=True)
    w.unir(nor, hay_ad)
    w.unir(hay_ad, orig, 0)

    # Audios: se transcriben con Groq antes de registrarse
    es_audio = w.nodo('¿Es audio?', 'n8n-nodes-base.if', 2.2, si("$json.media_tipo === 'audio'"), [440, 40])
    w.unir(nor, es_audio)
    es_wa = w.nodo('¿Audio de WhatsApp?', 'n8n-nodes-base.if', 2.2, si("$json.canal === 'whatsapp'"), [660, -40])
    w.unir(es_audio, es_wa, 0)
    ubicar = w.nodo('Ubicar audio', 'n8n-nodes-base.httpRequest', 4.2,
                    http('GET', GRAPH + " + '/' + $json.media_id",
                         headers=[('Authorization', '=Bearer {{ $env.META_TOKEN }}')]),
                    [880, -100], continueOnFail=True)
    w.unir(es_wa, ubicar, 0)
    url = w.nodo('URL del audio', 'n8n-nodes-base.code', 2, code(URL_AUDIO, 'runOnceForEachItem'), [1100, -100])
    w.unir(ubicar, url)
    bajar = w.nodo('Bajar audio', 'n8n-nodes-base.httpRequest', 4.2,
                   http('GET', '$json.media_url',
                        headers=[('Authorization', "={{ $json.canal === 'whatsapp' ? 'Bearer ' + $env.META_TOKEN : '' }}")],
                        extra_opts={'response': {'response': {'responseFormat': 'file'}}}),
                   [1320, -40], continueOnFail=True)
    w.unir(url, bajar)
    w.unir(es_wa, bajar, 1)
    groq = w.nodo('Transcribir', 'n8n-nodes-base.httpRequest', 4.2, {
        'method': 'POST', 'url': 'https://api.groq.com/openai/v1/audio/transcriptions',
        'sendHeaders': True,
        'headerParameters': {'parameters': [{'name': 'Authorization', 'value': '=Bearer {{ $env.GROQ_API_KEY }}'}]},
        'sendBody': True, 'contentType': 'multipart-form-data',
        'bodyParameters': {'parameters': [
            {'parameterType': 'formBinaryData', 'name': 'file', 'inputDataFieldName': 'data'},
            {'name': 'model', 'value': 'whisper-large-v3'},
            {'name': 'language', 'value': 'es'}]},
        'options': {}}, [1540, -40], continueOnFail=True)
    w.unir(bajar, groq)
    txt = w.nodo('Texto del audio', 'n8n-nodes-base.code', 2, code(TEXTO_AUDIO, 'runOnceForEachItem'), [1760, -40])
    w.unir(groq, txt)

    reg = w.nodo('Registrar entrada', 'n8n-nodes-base.postgres', 2.5, sql(
        'SELECT hestia.agente_entrada($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11) AS r',
        "[$json.account, $json.conv, $json.texto, $json.nombre, $json.tel, $json.event_id, $json.canal, "
        "$json.media_tipo, $json.media_id, $json.media_mime, $json.media_nombre]"),
        [1980, 120], credentials=CRED_PG)
    w.unir(es_audio, reg, 1)
    w.unir(txt, reg)

    resp = w.nodo('¿Responder?', 'n8n-nodes-base.if', 2.2, si('$json.r.responder === true'), [2200, 120])
    w.unir(reg, resp)

    escribiendo = w.nodo('Escribiendo', 'n8n-nodes-base.httpRequest', 4.2, http(
        'POST',
        "$('Normalizar').item.json.canal === 'whatsapp' ? " + GRAPH + " + '/' + $('Normalizar').item.json.account + '/messages' : "
        + GRAPH + " + '/' + $json.r.page_id + '/messages'",
        "$('Normalizar').item.json.canal === 'whatsapp' ? "
        "{ messaging_product: 'whatsapp', status: 'read', message_id: $('Normalizar').item.json.event_id, typing_indicator: { type: 'text' } } : "
        "{ recipient: { id: $('Normalizar').item.json.conv }, sender_action: 'typing_on' }",
        headers=[('Authorization', "={{ 'Bearer ' + ($('Normalizar').item.json.canal === 'whatsapp' ? $env.META_TOKEN : $env.META_PAGE_TOKEN) }}")]),
        [2420, 100], continueOnFail=True)
    w.unir(resp, escribiendo, 0)

    espera = w.nodo('Agrupar mensajes', 'n8n-nodes-base.wait', 1.1,
                    {'amount': '={{ Number($env.AGENTE_ESPERA_SEG || 8) }}'}, [2640, 100], webhookId=uid('wait'))
    w.unir(escribiendo, espera)

    ult = w.nodo('¿Es el último?', 'n8n-nodes-base.postgres', 2.5, sql(
        'SELECT hestia.agente_ultimo($1, $2, $3::bigint) AS ultimo',
        "[$('Normalizar').item.json.account, $('Normalizar').item.json.conv, $('Registrar entrada').item.json.r.mensaje_id]"),
        [2860, 100], credentials=CRED_PG)
    w.unir(espera, ult)
    sigue = w.nodo('¿Sigue?', 'n8n-nodes-base.if', 2.2, si('$json.ultimo === true'), [3080, 100])
    w.unir(ult, sigue)

    ctx = w.nodo('Contexto', 'n8n-nodes-base.postgres', 2.5, sql(
        'SELECT hestia.agente_contexto($1, $2) AS c',
        "[$('Normalizar').item.json.account, $('Normalizar').item.json.conv]"),
        [3300, 80], credentials=CRED_PG)
    w.unir(sigue, ctx, 0)

    claude = w.nodo('Claude', 'n8n-nodes-base.httpRequest', 4.2, http(
        'POST', "$env.ANTHROPIC_URL || 'https://api.anthropic.com/v1/messages'",
        "{ model: $env.ANTHROPIC_MODEL || 'claude-sonnet-5-5', max_tokens: 4000, "
        "system: [ { type: 'text', text: $json.c.system, cache_control: { type: 'ephemeral' } }, { type: 'text', text: $json.c.estado } ], "
        "messages: $json.c.mensajes }",
        headers=[('x-api-key', '={{ $env.ANTHROPIC_API_KEY }}'), ('anthropic-version', '2023-06-01')],
        extra_opts={'timeout': 60000}),
        [3520, 80], retryOnFail=True, maxTries=3, waitBetweenTries=3000)
    w.unir(ctx, claude)

    proc = w.nodo('Procesar respuesta', 'n8n-nodes-base.code', 2, code(PROCESAR, 'runOnceForEachItem'), [3740, 80])
    w.unir(claude, proc)
    hay = w.nodo('¿Hay mensaje?', 'n8n-nodes-base.if', 2.2, si("$json.texto !== ''"), [3960, 80])
    w.unir(proc, hay)

    enviar = w.nodo('Enviar a Meta', 'n8n-nodes-base.httpRequest', 4.2, http(
        'POST',
        "$json.canal === 'whatsapp' ? " + GRAPH + " + '/' + $json.account + '/messages' : " + GRAPH + " + '/' + $json.page_id + '/messages'",
        "$json.canal === 'whatsapp' ? "
        "{ messaging_product: 'whatsapp', recipient_type: 'individual', to: $json.conv, type: 'text', text: { preview_url: false, body: $json.texto } } : "
        "{ recipient: { id: $json.conv }, messaging_type: 'RESPONSE', message: { text: $json.texto } }",
        headers=[('Authorization', "={{ 'Bearer ' + ($json.canal === 'whatsapp' ? $env.META_TOKEN : $env.META_PAGE_TOKEN) }}")]),
        [4180, 0], retryOnFail=True, maxTries=2, waitBetweenTries=2000)
    w.unir(hay, enviar, 0)

    salida = w.nodo('Registrar salida', 'n8n-nodes-base.postgres', 2.5, sql(
        'SELECT hestia.agente_salida($1, $2, $3, $4, $5, $6, $7, $8::jsonb) AS lead_id',
        "[$('Procesar respuesta').item.json.account, $('Procesar respuesta').item.json.conv, "
        "$('Procesar respuesta').item.json.texto, "
        "($json.messages && $json.messages[0] && $json.messages[0].id) || $json.message_id || '', "
        "$('Procesar respuesta').item.json.canal, $('Procesar respuesta').item.json.marca, "
        "$('Procesar respuesta').item.json.linea, JSON.stringify($('Procesar respuesta').item.json.datos)]"),
        [4400, 80], credentials=CRED_PG)
    w.unir(enviar, salida)
    w.unir(hay, salida, 1)
    w.guardar('agente.json')


def recontactos():
    w = WF('Ingeref - Recontactos')
    cron = w.nodo('Cada 5 minutos', 'n8n-nodes-base.scheduleTrigger', 1.2,
                  {'rule': {'interval': [{'field': 'minutes', 'minutesInterval': 5}]}}, [0, 0])
    venc = w.nodo('Vencidos', 'n8n-nodes-base.postgres', 2.5,
                  {'operation': 'executeQuery', 'query': 'SELECT * FROM hestia.recontactos_vencidos()', 'options': {}},
                  [220, 0], credentials=CRED_PG, alwaysOutputData=False)
    w.unir(cron, venc)
    enviar = w.nodo('Enviar a Meta', 'n8n-nodes-base.httpRequest', 4.2, http(
        'POST',
        "$json.canal === 'whatsapp' ? " + GRAPH + " + '/' + $json.account_id + '/messages' : " + GRAPH + " + '/' + $json.page_id + '/messages'",
        "$json.canal === 'whatsapp' ? "
        "{ messaging_product: 'whatsapp', recipient_type: 'individual', to: $json.conversation_id, type: 'text', text: { preview_url: false, body: $json.texto } } : "
        "{ recipient: { id: $json.conversation_id }, messaging_type: 'RESPONSE', message: { text: $json.texto } }",
        headers=[('Authorization', "={{ 'Bearer ' + ($json.canal === 'whatsapp' ? $env.META_TOKEN : $env.META_PAGE_TOKEN) }}")]),
        [440, 0], continueOnFail=True)
    w.unir(venc, enviar)
    ok = w.nodo('¿Salió?', 'n8n-nodes-base.if', 2.2, si('!$json.error'), [660, 0])
    w.unir(enviar, ok)
    reg = w.nodo('Registrar', 'n8n-nodes-base.postgres', 2.5, sql(
        "SELECT hestia.ventas_registrar($1, $2, 'saliente', $3, '', '', $4, '', $5) AS lead_id",
        "[$('Vencidos').item.json.account_id, $('Vencidos').item.json.conversation_id, $('Vencidos').item.json.texto, "
        "($json.messages && $json.messages[0] && $json.messages[0].id) || $json.message_id || '', $('Vencidos').item.json.canal]"),
        [880, -20], credentials=CRED_PG)
    w.unir(ok, reg, 0)
    w.guardar('recontactos.json')


if __name__ == '__main__':
    os.makedirs(SALIDA, exist_ok=True)
    agente()
    recontactos()
    print('ok')
