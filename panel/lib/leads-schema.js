// Tablas y funcion del CRM de Ingeref (heredadas del CRM de ventas de Hestia). Se crean al arrancar el servidor (instrumentation.js).
//
// - hestia.leads: una oportunidad: algo que un contacto quiere, con su linea (embudo) y su
//   etapa. Una charla puede tener varias a lo largo del tiempo; la `vigente` es la que recibe
//   los mensajes nuevos. Los datos del contacto y la empresa viven aparte (campos-schema.js).
// - hestia.lead_notas: notas escritas a mano.
// - hestia.lead_eventos: historial (alta, cambios de etapa, notas, y mas adelante CAPI y alertas).
// - hestia.ventas_registrar(...): la unica puerta de entrada desde n8n. Guarda el mensaje en
//   hestia.mensajes, crea o actualiza el lead y aplica las marcas del agente (etapa, linea y
//   ficha). La logica vive aca y no en n8n.

export const ETAPAS_SQL = "'nuevo','calificado','visita','presupuesto','ganado','perdido'";

export async function migrarLeads(q) {
  await q(`CREATE TABLE IF NOT EXISTS hestia.leads (
    id serial PRIMARY KEY,
    account_id text NOT NULL,
    conversation_id text NOT NULL,
    telefono text,
    nombre text,
    empresa text,
    cargo text,
    email text,
    ciudad text,
    direccion text,
    linea text,
    segmento text,
    asignado_a integer REFERENCES hestia.usuarios(id) ON DELETE SET NULL,
    ficha jsonb NOT NULL DEFAULT '{}'::jsonb,
    monto numeric(14, 2),
    etapa text NOT NULL DEFAULT 'nuevo' CHECK (etapa IN (${ETAPAS_SQL})),
    etapa_desde timestamptz NOT NULL DEFAULT now(),
    motivo_perdida text,
    origen text NOT NULL DEFAULT 'whatsapp',
    creado_en timestamptz NOT NULL DEFAULT now(),
    actualizado_en timestamptz NOT NULL DEFAULT now()
  )`);
  // Oportunidades: contacto, datos propios y cual es la vigente de cada charla.
  // desde_mensaje: los mensajes anteriores son de la oportunidad previa. extraido_*: hasta que
  // mensaje leyo la IA (extractor.js).
  await q(`ALTER TABLE hestia.leads
    ADD COLUMN IF NOT EXISTS contacto_id integer REFERENCES hestia.contactos(id),
    ADD COLUMN IF NOT EXISTS datos jsonb NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS fuentes jsonb NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS vigente boolean NOT NULL DEFAULT true,
    ADD COLUMN IF NOT EXISTS desde_mensaje bigint NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS extraido_hasta bigint NOT NULL DEFAULT 0,
    ADD COLUMN IF NOT EXISTS extraido_intentos smallint NOT NULL DEFAULT 0`);
  await q('ALTER TABLE hestia.leads DROP CONSTRAINT IF EXISTS leads_account_id_conversation_id_key');
  await q('CREATE UNIQUE INDEX IF NOT EXISTS leads_vigente_idx ON hestia.leads (account_id, conversation_id) WHERE vigente');
  await q('CREATE INDEX IF NOT EXISTS leads_contacto_idx ON hestia.leads (contacto_id)');
  // Las lineas son filas de hestia.embudos: sumar una no requiere tocar el esquema.
  await q('ALTER TABLE hestia.leads DROP CONSTRAINT IF EXISTS leads_linea_check');
  await q(`DO $$ BEGIN
    IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'leads_linea_fkey' AND conrelid = 'hestia.leads'::regclass) THEN
      ALTER TABLE hestia.leads ADD CONSTRAINT leads_linea_fkey FOREIGN KEY (linea) REFERENCES hestia.embudos(id);
    END IF;
  END $$`);
  await q('CREATE INDEX IF NOT EXISTS leads_etapa_idx ON hestia.leads (etapa, actualizado_en DESC)');
  await q('CREATE INDEX IF NOT EXISTS leads_telefono_idx ON hestia.leads (telefono)');
  await q('CREATE INDEX IF NOT EXISTS leads_asignado_idx ON hestia.leads (asignado_a)');
  await q('CREATE INDEX IF NOT EXISTS leads_linea_idx ON hestia.leads (linea)');

  await q(`CREATE TABLE IF NOT EXISTS hestia.lead_notas (
    id serial PRIMARY KEY,
    lead_id integer NOT NULL REFERENCES hestia.leads(id) ON DELETE CASCADE,
    usuario_id integer,
    autor text,
    texto text NOT NULL,
    ts timestamptz NOT NULL DEFAULT now()
  )`);
  await q('CREATE INDEX IF NOT EXISTS lead_notas_lead_idx ON hestia.lead_notas (lead_id, ts DESC)');

  await q(`CREATE TABLE IF NOT EXISTS hestia.lead_eventos (
    id serial PRIMARY KEY,
    lead_id integer NOT NULL REFERENCES hestia.leads(id) ON DELETE CASCADE,
    tipo text NOT NULL,
    de text,
    a text,
    detalle text,
    autor text,
    usuario_id integer,
    ts timestamptz NOT NULL DEFAULT now()
  )`);
  await q('CREATE INDEX IF NOT EXISTS lead_eventos_lead_idx ON hestia.lead_eventos (lead_id, ts DESC)');

  // Mensaje del cliente que no dice nada propio: el texto precargado del anuncio (lo manda
  // cualquiera que toca el anuncio; las frases de los anuncios de Ingeref van abajo), un
  // saludo, un "quiero info" o un aviso del sistema como "[Unsupported message]". Sirve para
  // que la marca de Calificado del agente no cuente si la persona todavía no escribió nada
  // suyo: Calificado manda el evento a Meta (CAPI) y un lead falso le enseña mal a la campaña.
  await q(String.raw`CREATE OR REPLACE FUNCTION hestia.ventas_texto_vacio(t text)
    RETURNS boolean LANGUAGE plpgsql IMMUTABLE AS $fn$
    DECLARE
      n text;
    BEGIN
      IF t IS NULL OR btrim(t) = '' OR btrim(t) ~ '^\[[^\]]*\]$' THEN
        RETURN true;
      END IF;
      n := translate(lower(t), 'áéíóúüñ', 'aeiouun');
      n := regexp_replace(n, '[^a-z ]', ' ', 'g');
      n := ' ' || regexp_replace(btrim(n), '\s+', ' ', 'g') || ' ';
      n := replace(n, ' quiero un presupuesto de instalacion ', ' ');
      n := replace(n, ' quiero mas informacion ', ' ');
      n := regexp_replace(n, ' (hola|holas|buenas|buen dia|buenos dias|buenas tardes|buenas noches|que tal|como estas|como va|quiero|queria|saber|mas|info|informacion|de|sobre|ingeref|por favor|gracias|ok|y|presupuesto|consulta)(?= )', ' ', 'g');
      RETURN btrim(n) = '';
    END
    $fn$`);

  // Entrada desde n8n. Una llamada por mensaje (entrante o del agente).
  //   p_direccion: 'entrante' | 'saliente'
  //   p_event_id:  id del mensaje en Meta (evita duplicados si n8n reintenta)
  //   p_marca:     '' | 'calificado' | 'perdido' | 'corte_insulto' | 'corte_no_cliente'
  //   p_canal:     'whatsapp' | 'instagram'
  //   p_linea:     '' o el id de un embudo activo (marca [[LINEA:...]] del agente)
  //   p_datos:     lo que anoto el agente ([[DATOS:{...}]]): las claves de hestia.campos van a
  //                su dato, si ese embudo lo tiene prendido; las demas (datos tecnicos), a ficha
  //   p_media_*:   adjunto del mensaje: tipo, id de Meta (o URL, en Instagram), mime y nombre
  // Corte: el agente mando su ultima respuesta a alguien que insulta o que claramente no es
  // cliente. El lead pasa a Perdido con el motivo y la charla queda en pausa para siempre.
  // Se deshace con "Retomar agente" en la bandeja.
  // El agente solo mueve leads que estan en Nuevo o Calificado. Si ya lo movio una persona
  // a otra etapa, no lo toca. Tampoco pisa datos que el equipo cargo o corrigio (dato_poner);
  // en lo demas gana lo ultimo que dijo el cliente.
  await q('DROP FUNCTION IF EXISTS hestia.ventas_registrar(text, text, text, text, text, text, text, text)');
  // Al sumar un parametro cambia la firma: la anterior se borra en la misma transaccion (dos
  // funciones que acepten la misma llamada la harian ambigua).
  await q(`DROP FUNCTION IF EXISTS hestia.ventas_registrar(text, text, text, text, text, text, text, text, text, text, jsonb, text, text, text);
    CREATE OR REPLACE FUNCTION hestia.ventas_registrar(
      p_account text, p_conv text, p_direccion text, p_texto text,
      p_nombre text, p_tel text, p_event_id text, p_marca text,
      p_canal text DEFAULT 'whatsapp', p_linea text DEFAULT '', p_datos jsonb DEFAULT '{}'::jsonb,
      p_media_tipo text DEFAULT NULL, p_media_id text DEFAULT NULL, p_media_mime text DEFAULT NULL,
      p_media_nombre text DEFAULT NULL
    ) RETURNS integer LANGUAGE plpgsql AS $fn$
    DECLARE
      v_id integer;
      v_etapa text;
      v_nuevo boolean;
      v_marca text := lower(btrim(coalesce(p_marca, '')));
      v_linea text := lower(btrim(coalesce(p_linea, '')));
      v_datos jsonb := coalesce(p_datos, '{}'::jsonb);
      v_nombre text := nullif(btrim(coalesce(p_nombre, '')), '');
      v_tel text := nullif(btrim(coalesce(p_tel, '')), '');
      v_canal text := CASE WHEN p_canal = 'instagram' THEN 'instagram' ELSE 'whatsapp' END;
      v_motivo text;
      v_contacto integer;
      v_clave text;
      v_valor text;
      v_modo text;
    BEGIN
      IF coalesce(p_account, '') = '' OR coalesce(p_conv, '') = '' THEN
        RETURN NULL;
      END IF;
      IF jsonb_typeof(v_datos) <> 'object' THEN
        v_datos := '{}'::jsonb;
      END IF;

      IF (btrim(coalesce(p_texto, '')) <> '' OR nullif(p_media_id, '') IS NOT NULL)
         AND (coalesce(p_event_id, '') = ''
              OR NOT EXISTS (SELECT 1 FROM hestia.mensajes
                              WHERE account_id = p_account AND event_id = p_event_id)) THEN
        INSERT INTO hestia.mensajes
          (ts, account_id, conversation_id, canal, direccion, texto, lead_nombre, lead_tel,
           event_id, respuesta_automatica, media_tipo, media_id, media_mime, media_nombre)
        VALUES
          (now(), p_account, p_conv, v_canal,
           CASE WHEN p_direccion = 'saliente' THEN 'saliente' ELSE 'entrante' END,
           nullif(btrim(coalesce(p_texto, '')), ''), v_nombre, v_tel, nullif(p_event_id, ''),
           p_direccion = 'saliente', nullif(p_media_tipo, ''), nullif(p_media_id, ''), nullif(p_media_mime, ''), nullif(left(p_media_nombre, 200), ''));
      END IF;

      -- Dos mensajes casi juntos de alguien nuevo no tienen que crear dos contactos.
      PERFORM pg_advisory_xact_lock(hashtext(p_account || '/' || p_conv));
      UPDATE hestia.leads SET actualizado_en = now()
       WHERE account_id = p_account AND conversation_id = p_conv AND vigente
       RETURNING id, etapa INTO v_id, v_etapa;
      v_nuevo := v_id IS NULL;
      IF v_nuevo THEN
        v_contacto := hestia.contacto_para(CASE WHEN v_canal = 'whatsapp' THEN coalesce(v_tel, p_conv) END);
        -- Si el agente de esta cuenta de WhatsApp atiende un solo embudo, ya se sabe cual es.
        INSERT INTO hestia.leads (account_id, conversation_id, contacto_id, origen, linea)
        VALUES (p_account, p_conv, v_contacto, v_canal,
                (SELECT min(e.id) FROM hestia.embudos e JOIN hestia.cuentas c ON c.perfil = e.perfil
                  WHERE c.account_id = p_account AND c.canal = 'whatsapp' AND e.activo HAVING count(*) = 1))
        RETURNING id, etapa INTO v_id, v_etapa;
        INSERT INTO hestia.lead_eventos (lead_id, tipo, a, autor) VALUES (v_id, 'alta', 'nuevo', 'agente');
        INSERT INTO hestia.lead_eventos (lead_id, tipo, a, autor)
        SELECT v_id, 'linea', linea, 'sistema' FROM hestia.leads WHERE id = v_id AND linea IS NOT NULL;
        PERFORM hestia.leads_reflejar(v_contacto);
      END IF;
      PERFORM hestia.dato_poner(v_id, 'telefono', v_tel, 'canal');
      PERFORM hestia.dato_poner(v_id, 'nombre', v_nombre, 'canal');

      -- Linea: la pone el agente una vez, o corrige la que se puso sola; si el equipo la
      -- cambio, se respeta.
      IF EXISTS (SELECT 1 FROM hestia.embudos WHERE id = v_linea AND activo) THEN
        UPDATE hestia.leads l SET linea = v_linea
         WHERE l.id = v_id AND l.linea IS DISTINCT FROM v_linea
           AND (l.linea IS NULL
                OR (SELECT e.autor FROM hestia.lead_eventos e WHERE e.lead_id = l.id AND e.tipo = 'linea'
                     ORDER BY e.id DESC LIMIT 1) = 'sistema');
        IF FOUND THEN
          INSERT INTO hestia.lead_eventos (lead_id, tipo, a, autor) VALUES (v_id, 'linea', v_linea, 'agente');
        END IF;
      END IF;

      -- Datos: cada uno a su lugar. "empresa" va primero, para que el resto de los datos de la
      -- empresa caigan en la que corresponde.
      FOR v_clave, v_valor IN
        SELECT CASE key WHEN 'segmento' THEN 'rubro' ELSE key END, value FROM jsonb_each_text(v_datos)
         ORDER BY (key = 'empresa') DESC, key
      LOOP
        IF EXISTS (SELECT 1 FROM hestia.campos WHERE clave = v_clave) THEN
          SELECT modo INTO v_modo FROM hestia.lead_campos(v_id) WHERE clave = v_clave;
          IF v_modo IN ('pregunta', 'ia') AND v_clave <> 'permiso' THEN
            PERFORM hestia.dato_poner(v_id, v_clave, v_valor, 'ia', 'agente');
          END IF;
        ELSIF btrim(coalesce(v_valor, '')) <> '' THEN
          UPDATE hestia.leads SET ficha = ficha || jsonb_build_object(v_clave, left(v_valor, 500)) WHERE id = v_id;
        END IF;
      END LOOP;

      IF v_marca = 'interesado' THEN
        v_marca := 'calificado';
      END IF;

      -- Calificado solo cuenta si el cliente ya escribio algo propio (no el texto del anuncio).
      IF v_marca = 'calificado' AND v_etapa = 'nuevo'
         AND NOT EXISTS (SELECT 1 FROM hestia.mensajes
                          WHERE account_id = p_account AND conversation_id = p_conv
                            AND direccion = 'entrante' AND NOT hestia.ventas_texto_vacio(texto)) THEN
        INSERT INTO hestia.lead_eventos (lead_id, tipo, detalle, autor)
        VALUES (v_id, 'marca_ignorada',
                'El agente lo marcó Calificado solo con el texto del anuncio: no se tomó', 'sistema');
        v_marca := '';
      END IF;

      IF v_marca IN ('corte_insulto', 'corte_no_cliente') THEN
        v_motivo := CASE WHEN v_marca = 'corte_insulto' THEN 'Insulto' ELSE 'No es cliente' END;
        INSERT INTO hestia.conversacion_pausa (account_id, conversation_id, hasta, motivo)
        VALUES (p_account, p_conv, 'infinity', 'corte: ' || lower(v_motivo))
        ON CONFLICT (account_id, conversation_id) DO UPDATE
          SET hasta = 'infinity', motivo = EXCLUDED.motivo, usuario_id = NULL, actualizado_en = now();
        IF v_etapa IN ('nuevo', 'calificado') THEN
          UPDATE hestia.leads
             SET etapa = 'perdido', etapa_desde = now(), actualizado_en = now(), motivo_perdida = v_motivo
           WHERE id = v_id;
          INSERT INTO hestia.lead_eventos (lead_id, tipo, de, a, detalle, autor)
          VALUES (v_id, 'etapa', v_etapa, 'perdido', v_motivo, 'agente');
        END IF;
        RETURN v_id;
      END IF;

      IF (v_marca = 'calificado' AND v_etapa = 'nuevo')
         OR (v_marca = 'perdido' AND v_etapa IN ('nuevo', 'calificado')) THEN
        UPDATE hestia.leads
           SET etapa = v_marca, etapa_desde = now(), actualizado_en = now(),
               motivo_perdida = CASE WHEN v_marca = 'perdido' THEN 'Fuera de perfil' ELSE motivo_perdida END
         WHERE id = v_id;
        INSERT INTO hestia.lead_eventos (lead_id, tipo, de, a, detalle, autor)
        VALUES (v_id, 'etapa', v_etapa, v_marca,
                CASE WHEN v_marca = 'perdido' THEN 'Fuera de perfil' END, 'agente');
      END IF;

      RETURN v_id;
    END
    $fn$`);

  // ---- Bandeja (etapa 2) ----
  // Quien leyo la charla hasta cuando (para los "sin leer").
  await q('ALTER TABLE hestia.leads ADD COLUMN IF NOT EXISTS leido_hasta timestamptz');

  // Pausa del agente por charla. La escribe el panel (al contestar a mano, o con el boton) y
  // la consulta n8n antes de responder, con hestia.ventas_pausada(). hasta = 'infinity' es
  // "hasta que la retome". Vive aca y no en n8n para que sobreviva el cambio de proveedor.
  await q(`CREATE TABLE IF NOT EXISTS hestia.conversacion_pausa (
    account_id text NOT NULL,
    conversation_id text NOT NULL,
    hasta timestamptz NOT NULL,
    motivo text,
    usuario_id integer,
    actualizado_en timestamptz NOT NULL DEFAULT now(),
    PRIMARY KEY (account_id, conversation_id)
  )`);
  // n8n pregunta esto antes de responder. true = el agente no contesta: charla pausada (a mano
  // o por corte), pausa global de la agencia, o un bot del otro lado.
  await q(`CREATE OR REPLACE FUNCTION hestia.ventas_pausada(p_account text, p_conv text)
    RETURNS boolean LANGUAGE sql STABLE AS $fn$
      SELECT EXISTS (SELECT 1 FROM hestia.conversacion_pausa
                      WHERE account_id = p_account AND conversation_id = p_conv AND hasta > now())
          OR EXISTS (SELECT 1 FROM hestia.config WHERE clave = 'pausa_global' AND valor = 'true')
          OR EXISTS (SELECT 1 FROM hestia.conversaciones_bot
                      WHERE account_id = p_account AND conversation_id = p_conv AND es_bot)
    $fn$`);

  // ---- Contactos y tareas ----
  // Clave para reconocer a la misma persona aunque escriba desde otra charla o con el
  // numero escrito distinto: los ultimos 10 digitos del telefono.
  await q(`CREATE OR REPLACE FUNCTION hestia.tel_clave(t text)
    RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
      SELECT nullif(right(regexp_replace(coalesce(t, ''), '\\D', '', 'g'), 10), '')
    $fn$`);
  await q(`CREATE INDEX IF NOT EXISTS contactos_tel_idx ON hestia.contactos (hestia.tel_clave(datos->>'telefono'))`);
  await q('CREATE INDEX IF NOT EXISTS leads_tel_clave_idx ON hestia.leads (hestia.tel_clave(telefono))');

  // Tareas de seguimiento ("llamarlo el jueves"). vence es un dia (hora de Argentina).
  await q(`CREATE TABLE IF NOT EXISTS hestia.lead_tareas (
    id serial PRIMARY KEY,
    lead_id integer NOT NULL REFERENCES hestia.leads(id) ON DELETE CASCADE,
    texto text NOT NULL,
    vence date NOT NULL,
    hecha_en timestamptz,
    usuario_id integer,
    autor text,
    creado_en timestamptz NOT NULL DEFAULT now()
  )`);
  await q('CREATE INDEX IF NOT EXISTS lead_tareas_pend_idx ON hestia.lead_tareas (vence) WHERE hecha_en IS NULL');
  await q('CREATE INDEX IF NOT EXISTS lead_tareas_lead_idx ON hestia.lead_tareas (lead_id)');

  // ---- Alertas por mail y tiempo de respuesta ----
  // Un aviso por lead que califica ('calificado') y recordatorios si nadie lo contacta
  // ('sin_respuesta', uno por cada espera: desde = desde cuando espera). token: el del link
  // /r/<token>, que lleva al WhatsApp del cliente y registra el primer contacto real.
  await q(`CREATE TABLE IF NOT EXISTS hestia.lead_alertas (
    id serial PRIMARY KEY,
    lead_id integer NOT NULL REFERENCES hestia.leads(id) ON DELETE CASCADE,
    tipo text NOT NULL,
    desde timestamptz NOT NULL,
    token text NOT NULL UNIQUE,
    destino text,
    enviada_en timestamptz,
    intentos smallint NOT NULL DEFAULT 0,
    error text,
    abierta_en timestamptz,
    aperturas integer NOT NULL DEFAULT 0,
    creada_en timestamptz NOT NULL DEFAULT now(),
    UNIQUE (lead_id, tipo, desde)
  )`);
  await q('CREATE INDEX IF NOT EXISTS lead_alertas_lead_idx ON hestia.lead_alertas (lead_id, creada_en DESC)');
  await q("CREATE INDEX IF NOT EXISTS lead_eventos_tipo_idx ON hestia.lead_eventos (lead_id, tipo, ts)");

  // Leads anteriores a la separacion: se les arma su contacto y su empresa con lo que tenian.
  // Como no se sabe quien cargo cada dato, quedan como 'previo' (nadie los pisa).
  await q(`DO $$
    DECLARE
      l hestia.leads%ROWTYPE;
      v_contacto integer;
      v_empresa integer;
      v_datos jsonb;
      v_clave text;
    BEGIN
      FOR l IN SELECT * FROM hestia.leads WHERE contacto_id IS NULL ORDER BY id LOOP
        v_contacto := hestia.contacto_para(CASE l.origen WHEN 'whatsapp' THEN coalesce(l.telefono, l.conversation_id)
                                                         WHEN 'manual' THEN l.telefono END);
        v_datos := jsonb_strip_nulls(jsonb_build_object('nombre', l.nombre, 'telefono', l.telefono, 'email', l.email,
                     'cargo', l.cargo, 'zona', l.ciudad, 'direccion', l.direccion));
        UPDATE hestia.contactos
           SET datos = v_datos || datos,
               fuentes = coalesce((SELECT jsonb_object_agg(k, jsonb_build_object('lead', l.id, 'contacto', v_contacto, 'ts', l.actualizado_en, 'por',
                           CASE WHEN k = 'telefono' AND l.origen = 'whatsapp' THEN 'canal'
                                WHEN l.origen = 'manual' THEN 'equipo' ELSE 'previo' END))
                                     FROM jsonb_object_keys(v_datos) k), '{}'::jsonb) || fuentes
         WHERE id = v_contacto;

        SELECT empresa_id INTO v_empresa FROM hestia.contactos WHERE id = v_contacto;
        IF v_empresa IS NULL AND (l.empresa IS NOT NULL OR l.segmento IS NOT NULL) THEN
          SELECT id INTO v_empresa FROM hestia.empresas
           WHERE hestia.empresa_clave(datos->>'empresa') = hestia.empresa_clave(l.empresa) ORDER BY id LIMIT 1;
          IF v_empresa IS NULL THEN
            INSERT INTO hestia.empresas DEFAULT VALUES RETURNING id INTO v_empresa;
          END IF;
          UPDATE hestia.empresas
             SET datos = jsonb_strip_nulls(jsonb_build_object('empresa', l.empresa, 'rubro', l.segmento)) || datos,
                 fuentes = CASE WHEN l.segmento IS NULL THEN '{}'::jsonb
                                ELSE jsonb_build_object('rubro', jsonb_build_object('por', 'previo', 'lead', l.id, 'contacto', v_contacto, 'ts', l.actualizado_en)) END || fuentes
           WHERE id = v_empresa;
          UPDATE hestia.contactos
             SET empresa_id = v_empresa,
                 fuentes = CASE WHEN l.empresa IS NULL THEN '{}'::jsonb
                                ELSE jsonb_build_object('empresa', jsonb_build_object('por', 'previo', 'lead', l.id, 'contacto', v_contacto, 'ts', l.actualizado_en)) END || fuentes
           WHERE id = v_contacto;
        END IF;

        UPDATE hestia.leads
           SET contacto_id = v_contacto,
               datos = CASE WHEN l.monto IS NULL THEN datos ELSE datos || jsonb_build_object('monto', trim_scale(l.monto)::text) END,
               fuentes = CASE WHEN l.monto IS NULL THEN fuentes ELSE fuentes || jsonb_build_object('monto',
                           jsonb_build_object('por', 'equipo', 'lead', l.id, 'ts', l.actualizado_en)) END
         WHERE id = l.id;
        -- Datos que antes iban sueltos en la ficha y ahora tienen su lugar (el plazo, por ejemplo).
        FOR v_clave IN SELECT c.clave FROM hestia.campos c WHERE c.ambito = 'oportunidad' AND l.ficha ? c.clave LOOP
          IF hestia.dato_poner(l.id, v_clave, l.ficha->>v_clave, 'ia', 'agente') THEN
            UPDATE hestia.leads SET ficha = ficha - v_clave WHERE id = l.id;
          END IF;
        END LOOP;
        PERFORM hestia.leads_reflejar(v_contacto);
      END LOOP;
    END $$`);
}
