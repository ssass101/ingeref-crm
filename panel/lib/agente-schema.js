// Lo que necesita n8n para correr los agentes, del lado de la base. La logica vive en
// funciones de Postgres para que el workflow quede chico: n8n recibe de Meta, llama a
// estas funciones, llama a Claude y manda la respuesta.
//
//   hestia.perfiles                    prompt y ajustes de cada agente (b2b, b2c y los que se creen)
//   hestia.agente_entrada(...)         registra el mensaje del cliente y dice si responder
//   hestia.agente_contexto(...)        prompt + ficha del lead + historial, para Claude
//   hestia.agente_ajustes(...)         estilo, respuestas fijas y temas cargados en Administración > Agente
//   hestia.agente_ultimo(...)          ¿este es el ultimo mensaje del cliente? (agrupado)
//   hestia.agente_salida(...)          registra la respuesta, aplica marcas, agenda recontacto
//   hestia.recontactos_vencidos()      toma los recontactos para mandar ahora

import { ARCHIVOS, PERFILES_INICIALES, PROMPTS_ANTERIORES, TRIAGE_INSTAGRAM } from './prompts';
import { INFORMACION_B2B } from './conocimiento';

export async function migrarAgente(q) {
  await q(`CREATE TABLE IF NOT EXISTS hestia.perfiles (
    perfil text PRIMARY KEY,
    nombre text NOT NULL,
    system_prompt text NOT NULL,
    informacion text NOT NULL DEFAULT '',
    recontacto_horas integer NOT NULL DEFAULT 3,
    recontacto_texto text NOT NULL DEFAULT '¿Pudiste ver mi último mensaje? Si querés seguimos por acá cuando te quede cómodo.',
    activo boolean NOT NULL DEFAULT true,
    actualizado_en timestamptz NOT NULL DEFAULT now()
  )`);
  await q('ALTER TABLE hestia.perfiles DROP CONSTRAINT IF EXISTS perfiles_perfil_check');
  // Lo que se carga en Administración > Agente. editado_*: último cambio hecho desde esa pantalla.
  await q(`ALTER TABLE hestia.perfiles
    ADD COLUMN IF NOT EXISTS estilo jsonb NOT NULL DEFAULT '{}'::jsonb,
    ADD COLUMN IF NOT EXISTS respuestas_fijas text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS temas_no_tratar text NOT NULL DEFAULT '',
    ADD COLUMN IF NOT EXISTS editado_en timestamptz,
    ADD COLUMN IF NOT EXISTS editado_por text`);
  for (const p of PERFILES_INICIALES) {
    await q(
      `INSERT INTO hestia.perfiles (perfil, nombre, system_prompt, recontacto_horas)
       VALUES ($1, $2, $3, $4) ON CONFLICT (perfil) DO NOTHING`,
      [p.perfil, p.nombre, p.system_prompt, p.recontacto_horas]
    );
    await q(
      `UPDATE hestia.perfiles SET system_prompt = $2, actualizado_en = now()
        WHERE perfil = $1 AND md5(system_prompt) = ANY ($3::text[])`,
      [p.perfil, p.system_prompt, PROMPTS_ANTERIORES]
    );
  }
  // Conocimiento del agente de empresas: solo si nadie cargó nada todavía
  // (si lo vaciaron desde la pantalla, queda vacío).
  await q(
    `UPDATE hestia.perfiles SET informacion = $1, actualizado_en = now()
      WHERE perfil = 'b2b' AND btrim(informacion) = '' AND editado_en IS NULL`,
    [INFORMACION_B2B]
  );

  // Entrada: registra el mensaje y devuelve que hacer. Un mensaje nuevo del cliente
  // cancela el recontacto pendiente de esa charla.
  await q(`DROP FUNCTION IF EXISTS hestia.agente_entrada(text, text, text, text, text, text, text, text, text, text);
    CREATE OR REPLACE FUNCTION hestia.agente_entrada(
      p_account text, p_conv text, p_texto text, p_nombre text, p_tel text, p_event_id text,
      p_canal text, p_media_tipo text, p_media_id text, p_media_mime text,
      p_media_nombre text DEFAULT NULL
    ) RETURNS jsonb LANGUAGE plpgsql AS $fn$
    DECLARE
      v_cuenta hestia.cuentas%ROWTYPE;
      v_dup boolean;
      v_lead integer;
    BEGIN
      SELECT * INTO v_cuenta FROM hestia.cuentas WHERE account_id = p_account;
      IF NOT FOUND THEN
        RETURN jsonb_build_object('responder', false, 'motivo', 'cuenta desconocida');
      END IF;
      v_dup := coalesce(p_event_id, '') <> '' AND EXISTS (
        SELECT 1 FROM hestia.mensajes WHERE account_id = p_account AND event_id = p_event_id);
      IF v_dup THEN
        RETURN jsonb_build_object('responder', false, 'motivo', 'duplicado');
      END IF;
      v_lead := hestia.ventas_registrar(p_account, p_conv, 'entrante', p_texto, p_nombre, p_tel,
                                        p_event_id, '', p_canal, '', '{}'::jsonb,
                                        p_media_tipo, p_media_id, p_media_mime, p_media_nombre);
      UPDATE hestia.recontactos SET cancelado_en = now()
       WHERE account_id = p_account AND conversation_id = p_conv
         AND enviado_en IS NULL AND cancelado_en IS NULL;
      RETURN jsonb_build_object(
        'responder', v_cuenta.activa
                     AND coalesce((SELECT activo FROM hestia.perfiles WHERE perfil = v_cuenta.perfil), true)
                     AND NOT hestia.ventas_pausada(p_account, p_conv),
        'motivo', CASE WHEN NOT v_cuenta.activa THEN 'cuenta inactiva'
                       WHEN hestia.ventas_pausada(p_account, p_conv) THEN 'pausada' ELSE '' END,
        'lead_id', v_lead,
        'perfil', v_cuenta.perfil,
        'canal', v_cuenta.canal,
        'page_id', v_cuenta.page_id,
        'mensaje_id', (SELECT max(id) FROM hestia.mensajes
                        WHERE account_id = p_account AND conversation_id = p_conv AND direccion = 'entrante'));
    END
    $fn$`);

  // Agrupado: si el cliente mando otro mensaje despues de este, responde la ejecucion de
  // ese otro mensaje (que ve todo el historial). Asi tres mensajes seguidos = una respuesta.
  await q(`CREATE OR REPLACE FUNCTION hestia.agente_ultimo(p_account text, p_conv text, p_mensaje_id bigint)
    RETURNS boolean LANGUAGE sql STABLE AS $fn$
      SELECT NOT EXISTS (SELECT 1 FROM hestia.mensajes
                          WHERE account_id = p_account AND conversation_id = p_conv
                            AND direccion = 'entrante' AND id > p_mensaje_id)
         AND NOT hestia.ventas_pausada(p_account, p_conv)
    $fn$`);

  // Lo cargado en Administración > Agente, para sumar al final del prompt. Sin nada cargado
  // devuelve '' y el prompt queda igual.
  await q(`CREATE OR REPLACE FUNCTION hestia.agente_ajustes(p_estilo jsonb, p_fijas text, p_temas text)
    RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
      SELECT coalesce(E'\\n\\nCÓMO HABLÁS (manda sobre cualquier otra indicación de estilo que aparezca antes)\\n' || nullif(concat_ws(E'\\n',
               '- Tono: ' || lower(nullif(p_estilo->>'tono', '')) || '.',
               '- Trato: ' || CASE p_estilo->>'trato' WHEN 'Usted' THEN 'tratá siempre de usted.' WHEN 'Vos' THEN 'tratá siempre de vos.' END,
               '- Emojis: ' || lower(nullif(p_estilo->>'emojis', '')) || '.',
               '- Largo de las respuestas: ' || lower(nullif(p_estilo->>'largo', '')) || ', siempre sin markdown.'), ''), '')
          || CASE WHEN btrim(p_fijas) <> ''
                  THEN E'\\n\\nRESPUESTAS FIJAS (hechos confirmados: cuando pregunten por esto, respondé con estos datos tal cual, sin cambiarlos ni derivar)\\n' || p_fijas ELSE '' END
          || CASE WHEN btrim(p_temas) <> ''
                  THEN E'\\n\\nTEMAS QUE NO TRATÁS (si preguntan por esto, decí con amabilidad que lo ve una persona del equipo)\\n' || p_temas ELSE '' END
    $fn$`);

  // Contexto para Claude: prompt del perfil + informacion del negocio + lo que ya se sabe
  // del lead + los ultimos 40 mensajes en formato de la API de Anthropic (roles alternados).
  await q(`CREATE OR REPLACE FUNCTION hestia.agente_contexto(p_account text, p_conv text)
    RETURNS jsonb LANGUAGE plpgsql STABLE AS $fn$
    DECLARE
      v_perfil hestia.perfiles%ROWTYPE;
      v_cuenta hestia.cuentas%ROWTYPE;
      v_lead hestia.leads%ROWTYPE;
      v_anuncio text;
      v_triage boolean;
      v_hist jsonb;
      v_ficha text;
      v_lineas text;
    BEGIN
      SELECT * INTO v_cuenta FROM hestia.cuentas WHERE account_id = p_account;
      SELECT * INTO v_lead FROM hestia.leads WHERE account_id = p_account AND conversation_id = p_conv AND vigente;
      SELECT concat_ws(' / ', nullif(headline, ''), nullif(body, '')) INTO v_anuncio
        FROM hestia.conversacion_origen WHERE account_id = p_account AND conversation_id = p_conv;
      -- Instagram es una sola bandeja para empresas y hogares: el agente se elige por la
      -- linea del lead. Mientras no hay linea, atiende el de empresas con la consigna de
      -- clasificar primero (ver TRIAGE_INSTAGRAM en prompts.js).
      v_triage := v_cuenta.canal = 'instagram' AND v_cuenta.perfil = 'b2b' AND v_lead.linea IS NULL;
      SELECT p.* INTO v_perfil FROM hestia.perfiles p
       WHERE p.perfil = coalesce(CASE WHEN v_cuenta.canal = 'instagram'
                                      THEN (SELECT e.perfil FROM hestia.embudos e WHERE e.id = v_lead.linea) END,
                                 v_cuenta.perfil);
      SELECT 'LÍNEAS QUE ATENDÉS' || E'\\n' || string_agg('- [[LINEA:' || e.id || ']] ' || e.nombre || '. ' || e.descripcion, E'\\n' ORDER BY e.creado_en, e.id)
        INTO v_lineas FROM hestia.embudos e WHERE e.perfil = v_perfil.perfil AND e.activo;
      -- Mensajes consecutivos del mismo lado se juntan en uno (la API pide roles alternados).
      WITH ult AS (
        SELECT id, ts, direccion,
               CASE WHEN direccion = 'saliente' THEN texto ELSE
                 concat_ws(E'\\n', CASE media_tipo
                     WHEN 'image' THEN '[Foto recibida]'
                     WHEN 'video' THEN '[Video recibido]'
                     WHEN 'sticker' THEN '[Sticker]'
                     WHEN 'audio' THEN CASE WHEN texto IS NULL THEN '[Audio sin transcribir]' END
                     WHEN 'document' THEN '[Documento recibido' || coalesce(': ' || nullif(translate(media_nombre, E'[]\\n\\r', ''), ''), '') || ']'
                     ELSE CASE WHEN texto IS NULL THEN '[Adjunto]' END END, texto) END AS texto
          FROM hestia.mensajes
         WHERE account_id = p_account AND conversation_id = p_conv
           -- Un archivo que mando el equipo sin texto va en el estado, no como si lo dijera el agente.
           AND (direccion = 'entrante' OR texto IS NOT NULL)
         ORDER BY ts DESC, id DESC LIMIT 40
      ), ord AS (
        SELECT *, CASE WHEN direccion = 'entrante' THEN 'user' ELSE 'assistant' END AS rol,
               row_number() OVER (ORDER BY ts, id) AS n
          FROM ult
      ), grupos AS (
        SELECT *, n - row_number() OVER (PARTITION BY rol ORDER BY n) AS g FROM ord
      ), juntos AS (
        SELECT rol, min(n) AS n, string_agg(texto, E'\\n' ORDER BY n) AS texto
          FROM grupos GROUP BY rol, g
      )
      SELECT coalesce(jsonb_agg(jsonb_build_object('role', rol, 'content', texto) ORDER BY n), '[]'::jsonb)
        INTO v_hist FROM juntos;
      -- La API pide que el primero sea del usuario.
      WHILE jsonb_array_length(v_hist) > 0 AND v_hist->0->>'role' <> 'user' LOOP
        v_hist := v_hist - 0;
      END LOOP;

      v_ficha := concat_ws(E'\\n',
        'Canal: ' || CASE WHEN v_lead.origen = 'instagram' THEN 'Instagram' ELSE 'WhatsApp' END,
        'Llegó desde el anuncio: ' || v_anuncio,
        'Etapa: ' || coalesce(v_lead.etapa, 'nuevo'),
        'Línea: ' || coalesce(v_lead.linea, 'sin definir'),
        -- Lo que se carga solo a mano es interno, y el monto y el rol en la compra también: el
        -- agente no los ve. De la empresa, solo ve lo que contó este mismo contacto.
        (SELECT string_agg(x.nombre || ': ' || x.valor
                || CASE WHEN x.clave = 'nombre' AND x.por = 'canal' THEN ' (es el de su perfil: si no está completo, pedile nombre y apellido)' ELSE '' END, E'\\n' ORDER BY x.orden, x.clave) FROM (
           SELECT c.orden, c.clave, c.nombre, ct.fuentes->c.clave->>'por' AS por,
                  CASE c.ambito WHEN 'contacto' THEN ct.datos->>c.clave
                                WHEN 'oportunidad' THEN v_lead.datos->>c.clave
                                ELSE CASE WHEN c.clave = 'empresa' OR (em.fuentes->c.clave->>'contacto')::int = ct.id
                                          THEN em.datos->>c.clave END END AS valor
             FROM hestia.lead_campos(v_lead.id) a
             JOIN hestia.campos c ON c.clave = a.clave
             JOIN hestia.contactos ct ON ct.id = v_lead.contacto_id
             LEFT JOIN hestia.empresas em ON em.id = ct.empresa_id
            WHERE a.modo IN ('pregunta', 'ia') AND c.clave NOT IN ('monto', 'rol_compra', 'permiso')) x
          WHERE x.valor IS NOT NULL),
        (SELECT 'No quiso dar (no se lo vuelvas a pedir): ' || string_agg(c.nombre, ', ' ORDER BY c.orden, c.clave)
           FROM hestia.contactos ct JOIN hestia.campos c ON ct.rechazos ? c.clave
           LEFT JOIN hestia.empresas em ON em.id = ct.empresa_id
          WHERE ct.id = v_lead.contacto_id
            AND (c.clave = 'nombre' AND ct.fuentes->'nombre'->>'por' = 'canal'
                 OR coalesce(ct.datos->>c.clave, em.datos->>c.clave, v_lead.datos->>c.clave) IS NULL)),
        (SELECT 'Archivos que ya le mandó el equipo por este chat: ' || string_agg(x.d, '; ' ORDER BY x.id) FROM (
           SELECT m.id, concat_ws(' ', CASE m.envio_tipo WHEN 'presupuesto' THEN 'presupuesto' ELSE 'documento' END,
                    '«' || translate(m.media_nombre, E'[]\\n\\r', '') || '»',
                    'el ' || to_char(m.ts AT TIME ZONE 'America/Argentina/Buenos_Aires', 'DD/MM')) AS d
             FROM hestia.mensajes m
            WHERE m.account_id = p_account AND m.conversation_id = p_conv AND m.envio_tipo IS NOT NULL
            ORDER BY m.id DESC LIMIT 10) x),
        CASE WHEN v_lead.ficha IS NOT NULL AND v_lead.ficha <> '{}'::jsonb THEN 'Datos técnicos: ' || v_lead.ficha::text END);

      RETURN jsonb_build_object(
        'perfil', v_perfil.perfil,
        'system', CASE WHEN v_triage THEN $tri$${TRIAGE_INSTAGRAM}$tri$ || E'\\n\\n' ELSE '' END
                  || v_perfil.system_prompt
                  || E'\\n\\n' || $arch$${ARCHIVOS}$arch$
                  || coalesce(E'\\n\\n' || v_lineas, '')
                  || E'\\n\\n' || hestia.campos_prompt(v_lead.linea, v_perfil.perfil)
                  || CASE WHEN btrim(v_perfil.informacion) <> ''
                          THEN E'\\n\\nINFORMACIÓN DEL NEGOCIO (usala para responder; no inventes nada que no esté acá)\\n' || v_perfil.informacion
                          ELSE E'\\n\\nINFORMACIÓN DEL NEGOCIO: todavía no está cargada. Ante preguntas puntuales (precios, zonas, plazos), decí que lo confirma el equipo.' END
                  || hestia.agente_ajustes(v_perfil.estilo, v_perfil.respuestas_fijas, v_perfil.temas_no_tratar),
        'estado', E'LO QUE YA SABEMOS DE ESTE CONTACTO (no lo vuelvas a preguntar)\\n' || v_ficha
                  || CASE WHEN v_lead.etapa IN ('calificado', 'visita', 'presupuesto', 'ganado')
                          THEN E'\\nYa se le pasó al equipo: no vuelvas a marcar [[CALIFICADO]]. Respondé dudas simples y recordale que el equipo lo contacta.'
                          ELSE '' END,
        'mensajes', v_hist);
    END
    $fn$`);

  // Salida: registra lo que mando el agente (con sus marcas) y agenda el recontacto si la
  // charla sigue en Nuevo. Marca de bot: silencia la charla sin registrar respuesta.
  await q(`CREATE OR REPLACE FUNCTION hestia.agente_salida(
      p_account text, p_conv text, p_texto text, p_event_id text, p_canal text,
      p_marca text, p_linea text, p_datos jsonb
    ) RETURNS integer LANGUAGE plpgsql AS $fn$
    DECLARE
      v_lead integer;
      v_etapa text;
      v_horas integer;
    BEGIN
      IF p_marca = 'bot' THEN
        INSERT INTO hestia.conversaciones_bot (account_id, conversation_id, es_bot, marcado_por)
        VALUES (p_account, p_conv, true, 'agente')
        ON CONFLICT (account_id, conversation_id) DO NOTHING;
        RETURN NULL;
      END IF;
      v_lead := hestia.ventas_registrar(p_account, p_conv, 'saliente', p_texto, '', '', p_event_id,
                                        p_marca, p_canal, p_linea, coalesce(p_datos, '{}'::jsonb));
      SELECT etapa INTO v_etapa FROM hestia.leads WHERE id = v_lead;
      SELECT p.recontacto_horas INTO v_horas FROM hestia.perfiles p
        JOIN hestia.cuentas c ON c.perfil = p.perfil WHERE c.account_id = p_account;
      IF v_etapa = 'nuevo' AND coalesce(v_horas, 0) > 0 AND coalesce(btrim(p_texto), '') <> ''
         AND NOT EXISTS (SELECT 1 FROM hestia.recontactos
                          WHERE account_id = p_account AND conversation_id = p_conv) THEN
        INSERT INTO hestia.recontactos (account_id, conversation_id, vence_en)
        VALUES (p_account, p_conv, now() + make_interval(hours => v_horas));
      END IF;
      RETURN v_lead;
    END
    $fn$`);

  // Recontactos a mandar ahora: vencidos, sin respuesta del cliente desde que se agendaron,
  // dentro de la ventana de 24 h, charla sin pausa y lead todavia en Nuevo. Los marca como
  // enviados al tomarlos (si el envio falla, queda en el log de n8n y no se reintenta: un
  // recontacto de mas molesta mas que uno de menos).
  await q(`CREATE OR REPLACE FUNCTION hestia.recontactos_vencidos()
    RETURNS TABLE (account_id text, conversation_id text, canal text, page_id text, texto text)
    LANGUAGE plpgsql AS $fn$
    BEGIN
      RETURN QUERY
      WITH tomados AS (
        UPDATE hestia.recontactos r SET enviado_en = now()
         WHERE r.id IN (
           SELECT r2.id FROM hestia.recontactos r2
             JOIN hestia.leads l ON l.account_id = r2.account_id AND l.conversation_id = r2.conversation_id AND l.vigente
            WHERE r2.enviado_en IS NULL AND r2.cancelado_en IS NULL AND r2.vence_en <= now()
              AND l.etapa = 'nuevo'
              AND NOT hestia.ventas_pausada(r2.account_id, r2.conversation_id)
              AND (SELECT max(m.ts) FROM hestia.mensajes m
                    WHERE m.account_id = r2.account_id AND m.conversation_id = r2.conversation_id
                      AND m.direccion = 'entrante') > now() - interval '23 hours'
            FOR UPDATE OF r2 SKIP LOCKED)
        RETURNING r.account_id, r.conversation_id)
      SELECT t.account_id, t.conversation_id, c.canal, c.page_id, p.recontacto_texto
        FROM tomados t
        JOIN hestia.cuentas c ON c.account_id = t.account_id
        JOIN hestia.perfiles p ON p.perfil = c.perfil;
      -- Los vencidos que no califican (respondio, se pauso, cerro la ventana) se cancelan.
      UPDATE hestia.recontactos SET cancelado_en = now()
       WHERE enviado_en IS NULL AND cancelado_en IS NULL AND vence_en <= now();
    END
    $fn$`);
}
