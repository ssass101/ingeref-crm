// Esquema base de la instancia de Ingeref. Hestia arrastraba tablas creadas a mano en su
// base (usuarios, mensajes...); aca se crean todas desde codigo, asi una base vacia de
// Railway queda lista con solo arrancar el panel. Todo es idempotente (IF NOT EXISTS).
//
// Se mantiene el esquema "hestia" a proposito: es el nombre que usan todas las consultas
// heredadas, y esta es una base aparte, asi que no se mezcla con la de Hestia.

export async function migrarBase(q) {
  await q('CREATE SCHEMA IF NOT EXISTS hestia');

  // Usuarios del CRM. rol: 'admin' (agencia) o 'equipo' (Ingeref).
  // avisos_lineas: de que lineas recibe avisos por mail (hvac, co2, hogar).
  await q(`CREATE TABLE IF NOT EXISTS hestia.usuarios (
    id serial PRIMARY KEY,
    email text NOT NULL,
    nombre text,
    password_hash text NOT NULL,
    rol text NOT NULL DEFAULT 'equipo' CHECK (rol IN ('admin', 'equipo')),
    avisos_lineas text[] NOT NULL DEFAULT '{}',
    activo boolean NOT NULL DEFAULT true,
    password_changed_at timestamptz,
    totp_secret text,
    totp_enabled boolean NOT NULL DEFAULT false,
    totp_last_step bigint,
    created_at timestamptz NOT NULL DEFAULT now()
  )`);
  // Cuándo se le mostró el tutorial. NULL = todavía no lo vio: se abre solo al entrar.
  await q('ALTER TABLE hestia.usuarios ADD COLUMN IF NOT EXISTS tutorial_visto_en timestamptz');
  // A qué embudos entra (ver acceso.js). NULL = a todos, también los que se creen después.
  await q('ALTER TABLE hestia.usuarios ADD COLUMN IF NOT EXISTS embudos text[]');
  await q('CREATE UNIQUE INDEX IF NOT EXISTS usuarios_email_idx ON hestia.usuarios (lower(email))');

  await q(`CREATE TABLE IF NOT EXISTS hestia.password_resets (
    id serial PRIMARY KEY,
    usuario_id integer NOT NULL REFERENCES hestia.usuarios(id) ON DELETE CASCADE,
    token_hash text NOT NULL UNIQUE,
    expires_at timestamptz NOT NULL,
    used_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
  )`);

  await q(`CREATE TABLE IF NOT EXISTS hestia.usuario_backup_codes (
    id serial PRIMARY KEY,
    usuario_id integer NOT NULL REFERENCES hestia.usuarios(id) ON DELETE CASCADE,
    code_hash text NOT NULL,
    used_at timestamptz,
    created_at timestamptz NOT NULL DEFAULT now()
  )`);

  await q(`CREATE TABLE IF NOT EXISTS hestia.config (
    clave text PRIMARY KEY,
    valor text,
    actualizado_por text,
    actualizado_en timestamptz NOT NULL DEFAULT now()
  )`);

  // Cuentas de mensajeria de Meta conectadas a la instancia. account_id es el id que llega
  // en el webhook: phone_number_id para WhatsApp, id de la cuenta profesional para Instagram.
  // perfil: que agente atiende esa cuenta (hestia.perfiles).
  // waba_id / page_id: ids que pide Meta para CAPI y para mandar por Instagram.
  // capi_dataset_id: dataset al que van las conversiones de esta cuenta. En WhatsApp el
  // dataset es por WABA: para tener loops separados B2B y B2C, cada numero en su WABA.
  await q(`CREATE TABLE IF NOT EXISTS hestia.cuentas (
    account_id text PRIMARY KEY,
    canal text NOT NULL CHECK (canal IN ('whatsapp', 'instagram')),
    perfil text NOT NULL,
    nombre text,
    usuario text,
    waba_id text,
    page_id text,
    capi_dataset_id text,
    activa boolean NOT NULL DEFAULT true,
    creada_en timestamptz NOT NULL DEFAULT now()
  )`);

  await q('ALTER TABLE hestia.cuentas DROP CONSTRAINT IF EXISTS cuentas_perfil_check');

  // Todos los mensajes, entrantes y salientes. Los escribe hestia.ventas_registrar (n8n) y
  // el panel cuando alguien del equipo responde desde la bandeja (usuario_id).
  // media_*: adjunto del mensaje. media_id es el id de Meta (WhatsApp) o la URL (Instagram);
  // la copia del archivo queda en hestia.archivos.
  await q(`CREATE TABLE IF NOT EXISTS hestia.mensajes (
    id bigserial PRIMARY KEY,
    ts timestamptz NOT NULL DEFAULT now(),
    account_id text NOT NULL,
    conversation_id text NOT NULL,
    canal text NOT NULL DEFAULT 'whatsapp',
    direccion text NOT NULL CHECK (direccion IN ('entrante', 'saliente')),
    texto text,
    lead_nombre text,
    lead_tel text,
    event_id text,
    respuesta_automatica boolean NOT NULL DEFAULT false,
    usuario_id integer,
    cliente_id integer,
    media_tipo text,
    media_id text,
    media_mime text
  )`);
  // media_nombre: nombre original. envio_*: que mando el equipo (documento o presupuesto) y su descripcion.
  await q(`ALTER TABLE hestia.mensajes
    ADD COLUMN IF NOT EXISTS media_nombre text,
    ADD COLUMN IF NOT EXISTS envio_tipo text,
    ADD COLUMN IF NOT EXISTS envio_detalle text`);
  // Copia de cada archivo, recibido o mandado: Meta borra los recibidos a los 7 dias.
  // datos es NULL mientras no se pudo bajar (ver archivos.js).
  await q(`CREATE TABLE IF NOT EXISTS hestia.archivos (
    mensaje_id bigint PRIMARY KEY REFERENCES hestia.mensajes(id) ON DELETE CASCADE,
    mime text,
    bytes integer,
    datos bytea,
    intentos smallint NOT NULL DEFAULT 0,
    error text,
    actualizado_en timestamptz NOT NULL DEFAULT now()
  )`);
  await q('CREATE INDEX IF NOT EXISTS mensajes_conv_idx ON hestia.mensajes (account_id, conversation_id, ts)');
  await q('CREATE UNIQUE INDEX IF NOT EXISTS mensajes_event_idx ON hestia.mensajes (account_id, event_id) WHERE event_id IS NOT NULL');

  // Origen de cada conversacion (anuncio click-to-WhatsApp, post, directo). Lo guarda n8n
  // con el "referral" del primer mensaje; ctwa_clid sirve para CAPI.
  await q(`CREATE TABLE IF NOT EXISTS hestia.conversacion_origen (
    id serial PRIMARY KEY,
    account_id text NOT NULL,
    conversation_id text NOT NULL,
    source_type text,
    source_id text,
    source_url text,
    ctwa_clid text,
    headline text,
    body text,
    media_type text,
    image_url text,
    raw_referral jsonb,
    created_at timestamptz NOT NULL DEFAULT now(),
    capi_sent_at timestamptz,
    capi_event_id text,
    capi_error text,
    UNIQUE (account_id, conversation_id)
  )`);

  // Conversaciones con un bot o contestador del otro lado: el agente no responde.
  await q(`CREATE TABLE IF NOT EXISTS hestia.conversaciones_bot (
    account_id text NOT NULL,
    conversation_id text NOT NULL,
    es_bot boolean NOT NULL DEFAULT true,
    marcado_por text,
    marcado_en timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (account_id, conversation_id)
  )`);

  // Recontacto unico sin respuesta, dentro de la ventana de 24 h de WhatsApp. Lo agenda n8n
  // cuando el agente responde y lo barre su workflow programado.
  await q(`CREATE TABLE IF NOT EXISTS hestia.recontactos (
    id serial PRIMARY KEY,
    account_id text NOT NULL,
    conversation_id text NOT NULL,
    vence_en timestamptz NOT NULL,
    enviado_en timestamptz,
    cancelado_en timestamptz,
    creado_en timestamptz NOT NULL DEFAULT now()
  )`);
  await q(`CREATE INDEX IF NOT EXISTS recontactos_pendientes_idx ON hestia.recontactos (vence_en)
             WHERE enviado_en IS NULL AND cancelado_en IS NULL`);
}
