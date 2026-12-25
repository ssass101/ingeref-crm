// Embudos, contacto, empresa y oportunidad, y el catálogo de datos configurable.
//
// - hestia.embudos: una fila por línea de negocio (hestia.leads.linea). Cada embudo elige sus
//   datos en hestia.campos_embudo y tiene un agente (perfil). Un agente puede atender varios.
//   Las etapas todavía son las mismas para todos (ETAPAS, en leads.js).
// - hestia.empresas y hestia.contactos: una empresa tiene varios contactos; un contacto,
//   varias oportunidades. La oportunidad es la fila de hestia.leads (la que va al embudo).
// - Los datos de cada uno viven en `datos` (jsonb, una clave por campo) y de dónde salió cada
//   uno en `fuentes`: { por, autor, ts, cita, contacto, lead }. `por` es:
//     canal    vino con el mensaje (número o nombre de perfil de WhatsApp)
//     ia       lo sacó la IA de la charla; `cita` es la frase que lo respalda
//     externo  una base de datos de empresas (todavía no hay ninguna conectada)
//     equipo   lo cargó, corrigió o confirmó una persona: nadie más lo pisa
//     previo   estaba cargado antes de que existiera este registro: tampoco se pisa
// - hestia.contactos.rechazos: los datos que la persona no quiso dar, { clave: fecha }. La IA los
//   avisa con el valor NO_QUISO. Si después lo da, manda el dato.
// - hestia.dato_poner(...) es la única puerta para escribir un dato: valida, respeta esas
//   prioridades y copia lo que usan los listados a las columnas de hestia.leads. Esas
//   columnas (nombre, telefono, empresa, monto...) son un reflejo: no se escriben a mano.

import { CATALOGO, PLANTILLAS, EMBUDOS_INICIALES } from './campos';

export async function migrarCampos(q) {
  await q(`CREATE TABLE IF NOT EXISTS hestia.empresas (
    id serial PRIMARY KEY,
    datos jsonb NOT NULL DEFAULT '{}'::jsonb,
    fuentes jsonb NOT NULL DEFAULT '{}'::jsonb,
    creado_en timestamptz NOT NULL DEFAULT now(),
    actualizado_en timestamptz NOT NULL DEFAULT now()
  )`);
  await q(`CREATE TABLE IF NOT EXISTS hestia.contactos (
    id serial PRIMARY KEY,
    empresa_id integer REFERENCES hestia.empresas(id) ON DELETE SET NULL,
    datos jsonb NOT NULL DEFAULT '{}'::jsonb,
    fuentes jsonb NOT NULL DEFAULT '{}'::jsonb,
    rechazos jsonb NOT NULL DEFAULT '{}'::jsonb,
    creado_en timestamptz NOT NULL DEFAULT now(),
    actualizado_en timestamptz NOT NULL DEFAULT now()
  )`);
  await q('CREATE INDEX IF NOT EXISTS contactos_empresa_idx ON hestia.contactos (empresa_id)');

  await q(`CREATE TABLE IF NOT EXISTS hestia.campos (
    clave text PRIMARY KEY,
    nombre text NOT NULL,
    ambito text NOT NULL CHECK (ambito IN ('contacto', 'empresa', 'oportunidad')),
    tipo text NOT NULL CHECK (tipo IN ('texto', 'numero', 'fecha', 'lista')),
    opciones text[] NOT NULL DEFAULT '{}',
    instruccion text NOT NULL DEFAULT '',
    fijo boolean NOT NULL DEFAULT false,
    propio boolean NOT NULL DEFAULT false,
    orden integer NOT NULL DEFAULT 1000,
    creado_en timestamptz NOT NULL DEFAULT now()
  )`);
  await q(`CREATE TABLE IF NOT EXISTS hestia.embudos (
    id text PRIMARY KEY,
    nombre text NOT NULL,
    descripcion text NOT NULL DEFAULT '',
    perfil text NOT NULL,
    activo boolean NOT NULL DEFAULT true,
    creado_en timestamptz NOT NULL DEFAULT now()
  )`);
  await q(`CREATE TABLE IF NOT EXISTS hestia.campos_embudo (
    embudo text NOT NULL REFERENCES hestia.embudos(id) ON DELETE CASCADE,
    clave text NOT NULL REFERENCES hestia.campos(clave) ON DELETE CASCADE,
    modo text NOT NULL CHECK (modo IN ('pregunta', 'ia', 'equipo', 'apagado')),
    PRIMARY KEY (embudo, clave)
  )`);

  for (const [i, c] of CATALOGO.entries()) {
    await q(
      `INSERT INTO hestia.campos (clave, nombre, ambito, tipo, opciones, instruccion, fijo, orden)
       VALUES ($1, $2, $3, $4, $5, $6, $7, $8)
       ON CONFLICT (clave) DO UPDATE
         SET nombre = EXCLUDED.nombre, ambito = EXCLUDED.ambito, tipo = EXCLUDED.tipo, opciones = EXCLUDED.opciones,
             instruccion = EXCLUDED.instruccion, fijo = EXCLUDED.fijo, orden = EXCLUDED.orden
         WHERE NOT hestia.campos.propio`,
      [c.clave, c.nombre, c.ambito, c.tipo, c.opciones || [], c.instruccion, Boolean(c.fijo), i + 1]
    );
  }
  // Configuración inicial de cada embudo. Lo que ya eligió el administrador no se toca.
  for (const e of EMBUDOS_INICIALES) {
    await q(
      `INSERT INTO hestia.embudos (id, nombre, descripcion, perfil) VALUES ($1, $2, $3, $4) ON CONFLICT DO NOTHING`,
      [e.id, e.nombre, e.descripcion, e.perfil]
    );
    for (const c of CATALOGO) {
      await q(
        `INSERT INTO hestia.campos_embudo (embudo, clave, modo) VALUES ($1, $2, $3) ON CONFLICT DO NOTHING`,
        [e.id, c.clave, PLANTILLAS[e.plantilla].modos[c.clave] || 'apagado']
      );
    }
  }

  // Texto sin mayúsculas, acentos ni signos, para comparar nombres y opciones.
  await q(String.raw`CREATE OR REPLACE FUNCTION hestia.texto_clave(t text)
    RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
      SELECT nullif(btrim(regexp_replace(translate(lower(coalesce(t, '')), 'áéíóúüñ', 'aeiouun'), '[^a-z0-9]+', ' ', 'g')), '')
    $fn$`);
  // Lo mismo para el nombre de una empresa, sin la forma legal: "ACME S.A." y "Acme" son la misma.
  await q(String.raw`CREATE OR REPLACE FUNCTION hestia.empresa_clave(t text)
    RETURNS text LANGUAGE sql IMMUTABLE AS $fn$
      SELECT regexp_replace(hestia.texto_clave(replace(t, '.', '')), '( (sa|srl|sas|saic|sacif|sacifia|sh|scs))+$', '')
    $fn$`);
  await q(`CREATE INDEX IF NOT EXISTS empresas_nombre_idx ON hestia.empresas (hestia.empresa_clave(datos->>'empresa'))`);

  // Valor listo para guardar según el tipo del campo, o NULL si no sirve.
  await q(String.raw`CREATE OR REPLACE FUNCTION hestia.dato_valido(p_clave text, p_valor text)
    RETURNS text LANGUAGE plpgsql STABLE AS $fn$
    DECLARE
      c hestia.campos%ROWTYPE;
      v text := left(btrim(regexp_replace(coalesce(p_valor, ''), '\s+', ' ', 'g')), 500);
      d text;
      s integer := 0;
    BEGIN
      SELECT * INTO c FROM hestia.campos WHERE clave = p_clave;
      IF NOT FOUND OR v = '' THEN RETURN NULL; END IF;
      IF c.tipo = 'numero' THEN
        v := regexp_replace(v, '^(ARS|AR\$|\$)\s*', '', 'i');
        v := replace(v, ' ', '');
        IF v ~ '^-?\d{1,3}(\.\d{3})+(,\d+)?$' THEN v := replace(v, '.', ''); END IF;
        v := replace(v, ',', '.');
        IF v !~ '^-?\d{1,11}(\.\d+)?$' THEN RETURN NULL; END IF;
        RETURN trim_scale(round(v::numeric, 2))::text;
      ELSIF c.tipo = 'fecha' THEN
        IF v !~ '^\d{4}-\d{2}-\d{2}$' THEN RETURN NULL; END IF;
        BEGIN
          RETURN to_char(v::date, 'YYYY-MM-DD');
        EXCEPTION WHEN others THEN
          RETURN NULL;
        END;
      ELSIF c.tipo = 'lista' THEN
        RETURN (SELECT o FROM unnest(c.opciones) o WHERE hestia.texto_clave(o) = hestia.texto_clave(v) LIMIT 1);
      ELSIF p_clave = 'email' THEN
        RETURN CASE WHEN v ~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' THEN lower(v) END;
      ELSIF p_clave IN ('telefono', 'telefono_fijo') THEN
        RETURN CASE WHEN length(regexp_replace(v, '\D', '', 'g')) >= 6 THEN v END;
      ELSIF p_clave = 'cuit' THEN
        -- 11 números con dígito verificador: descarta los mal copiados.
        d := regexp_replace(v, '\D', '', 'g');
        IF length(d) <> 11 THEN RETURN NULL; END IF;
        FOR i IN 1..10 LOOP
          s := s + substr(d, i, 1)::int * substr('5432765432', i, 1)::int;
        END LOOP;
        IF (11 - s % 11) % 11 <> substr(d, 11, 1)::int THEN RETURN NULL; END IF;
        RETURN substr(d, 1, 2) || '-' || substr(d, 3, 8) || '-' || substr(d, 11, 1);
      END IF;
      RETURN v;
    END
    $fn$`);

  // Datos encendidos en un embudo. Si todavía no se sabe el embudo (p_embudo NULL), junta los
  // de todos los que atiende ese agente: pregunta solo lo que preguntan todos, y el resto lo
  // anota si aparece. Así a uno de CO2 no se le piden datos propios de climatización.
  await q(`CREATE OR REPLACE FUNCTION hestia.campos_activos(p_embudo text, p_perfil text)
    RETURNS TABLE (clave text, modo text) LANGUAGE sql STABLE AS $fn$
      WITH e AS (
        SELECT id FROM hestia.embudos
         WHERE CASE WHEN p_embudo IS NOT NULL THEN id = p_embudo ELSE perfil = p_perfil AND activo END
      ), m AS (
        SELECT ce.clave, ce.modo FROM hestia.campos_embudo ce JOIN e ON e.id = ce.embudo WHERE ce.modo <> 'apagado'
      )
      SELECT m.clave,
             CASE WHEN count(*) FILTER (WHERE m.modo = 'pregunta') = (SELECT count(*) FROM e) THEN 'pregunta'
                  WHEN bool_or(m.modo IN ('pregunta', 'ia')) THEN 'ia' ELSE 'equipo' END
        FROM m GROUP BY m.clave
    $fn$`);
  await q(`CREATE OR REPLACE FUNCTION hestia.lead_campos(p_lead integer)
    RETURNS TABLE (clave text, modo text) LANGUAGE plpgsql STABLE AS $fn$
    BEGIN
      RETURN QUERY
        SELECT a.clave, a.modo FROM hestia.leads l
          LEFT JOIN hestia.cuentas cu ON cu.account_id = l.account_id
          CROSS JOIN LATERAL hestia.campos_activos(l.linea, coalesce(cu.perfil, 'b2b')) a
         WHERE l.id = p_lead;
    END
    $fn$`);

  // Copia los datos a las columnas de hestia.leads que usan los listados, avisos y CAPI.
  await q(`CREATE OR REPLACE FUNCTION hestia.leads_reflejar(p_contacto integer)
    RETURNS void LANGUAGE plpgsql AS $fn$
    BEGIN
      UPDATE hestia.leads l
         SET nombre = c.datos->>'nombre', telefono = c.datos->>'telefono', email = c.datos->>'email',
             cargo = c.datos->>'cargo', ciudad = c.datos->>'zona', direccion = c.datos->>'direccion',
             empresa = e.datos->>'empresa', segmento = e.datos->>'rubro', monto = (l.datos->>'monto')::numeric
        FROM hestia.contactos c LEFT JOIN hestia.empresas e ON e.id = c.empresa_id
       WHERE l.contacto_id = c.id
         AND (c.id = p_contacto
              OR c.empresa_id = (SELECT empresa_id FROM hestia.contactos WHERE id = p_contacto));
    END
    $fn$`);

  // Contactos que son la misma persona. 'unidos': las oportunidades de otro_id (leads) pasaron a
  // contacto_id; otro_id queda sin oportunidades, tal cual estaba, para poder deshacerlo. tenia y
  // tenia_empresa: qué datos tenía contacto_id antes de recibir los del otro. 'distintos': el
  // equipo dijo que no son la misma persona, y no se vuelve a sugerir.
  await q(`CREATE TABLE IF NOT EXISTS hestia.contactos_repetidos (
    id serial PRIMARY KEY,
    contacto_id integer NOT NULL REFERENCES hestia.contactos(id) ON DELETE CASCADE,
    otro_id integer NOT NULL REFERENCES hestia.contactos(id) ON DELETE CASCADE,
    decision text NOT NULL CHECK (decision IN ('unidos', 'distintos')),
    leads integer[] NOT NULL DEFAULT '{}',
    tenia text[] NOT NULL DEFAULT '{}',
    tenia_empresa boolean NOT NULL DEFAULT false,
    autor text,
    usuario_id integer,
    ts timestamptz NOT NULL DEFAULT now(),
    deshecho_en timestamptz
  )`);
  await q("CREATE UNIQUE INDEX IF NOT EXISTS contactos_unidos_idx ON hestia.contactos_repetidos (otro_id) WHERE decision = 'unidos' AND deshecho_en IS NULL");
  await q('CREATE INDEX IF NOT EXISTS contactos_repetidos_idx ON hestia.contactos_repetidos (contacto_id) WHERE deshecho_en IS NULL');

  // Contacto de alguien que escribe o que se carga a mano. Solo se reconoce por un teléfono
  // seguro (el del propio WhatsApp o uno cargado por el equipo), nunca por uno que alguien
  // dijo en una charla: si no, un desconocido podría quedar unido a los datos de otra persona.
  await q(`CREATE OR REPLACE FUNCTION hestia.contacto_para(p_tel text)
    RETURNS integer LANGUAGE plpgsql AS $fn$
    DECLARE v_id integer; v_unido integer;
    BEGIN
      SELECT id INTO v_id FROM hestia.contactos
       WHERE hestia.tel_clave(p_tel) IS NOT NULL
         AND hestia.tel_clave(datos->>'telefono') = hestia.tel_clave(p_tel)
         AND fuentes->'telefono'->>'por' IN ('canal', 'equipo')
       ORDER BY id LIMIT 1;
      -- Si se unió a otro contacto, es ese (que a su vez pudo unirse a otro).
      LOOP
        SELECT contacto_id INTO v_unido FROM hestia.contactos_repetidos
         WHERE otro_id = v_id AND decision = 'unidos' AND deshecho_en IS NULL;
        EXIT WHEN NOT FOUND;
        v_id := v_unido;
      END LOOP;
      IF v_id IS NULL THEN
        INSERT INTO hestia.contactos DEFAULT VALUES RETURNING id INTO v_id;
      END IF;
      RETURN v_id;
    END
    $fn$`);

  // Escribe un dato. Devuelve true si cambió algo. p_valor vacío lo borra (solo el equipo).
  await q(`CREATE OR REPLACE FUNCTION hestia.dato_poner(
      p_lead integer, p_clave text, p_valor text, p_por text, p_autor text DEFAULT NULL, p_cita text DEFAULT NULL
    ) RETURNS boolean LANGUAGE plpgsql AS $fn$
    DECLARE
      c hestia.campos%ROWTYPE;
      v text := hestia.dato_valido(p_clave, p_valor);
      v_contacto integer;
      v_empresa integer;
      v_destino integer;
      v_sola boolean;
      v_actual text;
      v_fuente jsonb;
      v_act text;
      v_nueva jsonb;
      v_rechazo boolean := p_por = 'ia' AND upper(btrim(coalesce(p_valor, ''))) = 'NO_QUISO';
    BEGIN
      IF p_por NOT IN ('canal', 'ia', 'externo', 'equipo') THEN
        RAISE EXCEPTION 'dato_poner: origen no válido (%)', p_por;
      END IF;
      SELECT * INTO c FROM hestia.campos WHERE clave = p_clave;
      IF NOT FOUND THEN RETURN false; END IF;
      IF v IS NULL AND NOT v_rechazo AND (p_por <> 'equipo' OR btrim(coalesce(p_valor, '')) <> '') THEN RETURN false; END IF;

      SELECT contacto_id INTO v_contacto FROM hestia.leads WHERE id = p_lead FOR UPDATE;
      IF v_contacto IS NULL THEN RETURN false; END IF;
      SELECT empresa_id INTO v_empresa FROM hestia.contactos WHERE id = v_contacto FOR UPDATE;

      IF p_clave = 'empresa' THEN
        SELECT (SELECT datos->>'empresa' FROM hestia.empresas WHERE id = v_empresa), fuentes->'empresa'
          INTO v_actual, v_fuente FROM hestia.contactos WHERE id = v_contacto;
      ELSIF c.ambito = 'contacto' THEN
        SELECT datos->>p_clave, fuentes->p_clave INTO v_actual, v_fuente FROM hestia.contactos WHERE id = v_contacto;
      ELSIF c.ambito = 'empresa' THEN
        SELECT datos->>p_clave, fuentes->p_clave INTO v_actual, v_fuente FROM hestia.empresas WHERE id = v_empresa FOR UPDATE;
      ELSE
        SELECT datos->>p_clave, fuentes->p_clave INTO v_actual, v_fuente FROM hestia.leads WHERE id = p_lead;
      END IF;
      v_act := v_fuente->>'por';

      IF v_rechazo THEN
        IF v_actual IS NULL OR (p_clave = 'nombre' AND v_act = 'canal') THEN
          UPDATE hestia.contactos SET rechazos = jsonb_build_object(p_clave, now()) || rechazos WHERE id = v_contacto;
        END IF;
        RETURN false;
      END IF;

      -- Prioridades (ver el encabezado del archivo).
      IF p_por = 'ia' AND (
           v_act IN ('equipo', 'previo')
           OR (v_act = 'canal' AND p_clave <> 'nombre')
           -- Un dato de la empresa que contó otro contacto no lo cambia este.
           OR (c.ambito = 'empresa' AND p_clave <> 'empresa' AND v_actual IS NOT NULL
               AND (v_fuente->>'contacto')::int IS DISTINCT FROM v_contacto)) THEN
        RETURN false;
      ELSIF p_por IN ('canal', 'externo') AND (v_actual IS NOT NULL OR v_act IN ('equipo', 'previo')) THEN
        RETURN false;
      END IF;
      IF v_actual IS NOT DISTINCT FROM v
         AND (p_por <> 'equipo' OR v_act = 'equipo' OR v IS NULL)
         AND (p_por <> 'ia' OR p_cita IS NULL OR v_fuente->>'cita' IS NOT NULL) THEN
        RETURN false;
      END IF;

      v_nueva := jsonb_strip_nulls(jsonb_build_object('por', p_por, 'autor', p_autor, 'ts', now(),
        'cita', left(p_cita, 300), 'contacto', v_contacto, 'lead', p_lead));

      IF p_clave = 'empresa' THEN
        v_sola := v_empresa IS NOT NULL
                  AND NOT EXISTS (SELECT 1 FROM hestia.contactos WHERE empresa_id = v_empresa AND id <> v_contacto);
        IF v IS NULL THEN
          v_destino := NULL;
        ELSE
          SELECT id INTO v_destino FROM hestia.empresas
           WHERE hestia.empresa_clave(datos->>'empresa') = hestia.empresa_clave(v)
           ORDER BY (id = v_empresa) DESC NULLS LAST, id LIMIT 1;
          IF v_destino IS NULL AND v_sola THEN
            v_destino := v_empresa;
          ELSIF v_destino IS NULL THEN
            INSERT INTO hestia.empresas DEFAULT VALUES RETURNING id INTO v_destino;
          END IF;
          -- El nombre se escribe si es nueva, si es solo de este contacto o si lo corrige el equipo.
          UPDATE hestia.empresas SET datos = datos || jsonb_build_object('empresa', v), actualizado_en = now()
           WHERE id = v_destino AND (datos->>'empresa' IS NULL OR p_por = 'equipo' OR (v_sola AND id = v_empresa));
          IF v_sola AND v_destino <> v_empresa THEN
            -- Se sabía algo de la empresa antes que el nombre (el CUIT, por ejemplo): pasa a la ficha que ya existía.
            IF v_actual IS NULL THEN
              UPDATE hestia.empresas d SET datos = o.datos || d.datos, fuentes = o.fuentes || d.fuentes
                FROM hestia.empresas o WHERE d.id = v_destino AND o.id = v_empresa;
            END IF;
          END IF;
        END IF;
        UPDATE hestia.contactos
           SET empresa_id = v_destino, fuentes = fuentes || jsonb_build_object('empresa', v_nueva), actualizado_en = now()
         WHERE id = v_contacto;
        -- Una empresa que quedó sin contactos y sin nombre propio no le sirve a nadie.
        IF v_sola AND v_actual IS NULL AND v_destino IS DISTINCT FROM v_empresa THEN
          DELETE FROM hestia.empresas WHERE id = v_empresa;
        END IF;
      ELSIF c.ambito = 'contacto' THEN
        UPDATE hestia.contactos
           SET datos = CASE WHEN v IS NULL THEN datos - p_clave ELSE datos || jsonb_build_object(p_clave, v) END,
               fuentes = fuentes || jsonb_build_object(p_clave, v_nueva), actualizado_en = now()
         WHERE id = v_contacto;
      ELSIF c.ambito = 'empresa' THEN
        IF v_empresa IS NULL THEN
          INSERT INTO hestia.empresas DEFAULT VALUES RETURNING id INTO v_empresa;
          UPDATE hestia.contactos SET empresa_id = v_empresa WHERE id = v_contacto;
        END IF;
        UPDATE hestia.empresas
           SET datos = CASE WHEN v IS NULL THEN datos - p_clave ELSE datos || jsonb_build_object(p_clave, v) END,
               fuentes = fuentes || jsonb_build_object(p_clave, v_nueva), actualizado_en = now()
         WHERE id = v_empresa;
      ELSE
        UPDATE hestia.leads
           SET datos = CASE WHEN v IS NULL THEN datos - p_clave ELSE datos || jsonb_build_object(p_clave, v) END,
               fuentes = fuentes || jsonb_build_object(p_clave, v_nueva)
         WHERE id = p_lead;
      END IF;
      PERFORM hestia.leads_reflejar(v_contacto);
      RETURN true;
    END
    $fn$`);

  // Qué datos busca el agente en un embudo. Va al final de su prompt.
  await q(String.raw`CREATE OR REPLACE FUNCTION hestia.campos_prompt(p_embudo text, p_perfil text)
    RETURNS text LANGUAGE sql STABLE AS $fn$
      WITH f AS (
        SELECT ce.modo, c.orden, c.clave, c.fijo AND c.ambito = 'contacto' AS obligatorio,
               '- ' || c.clave || ': ' || c.nombre || '. ' || c.instruccion
               || CASE c.tipo WHEN 'lista' THEN ' Usá solo una de estas opciones: ' || array_to_string(c.opciones, ' / ') || '.'
                              WHEN 'fecha' THEN ' Formato AAAA-MM-DD.'
                              WHEN 'numero' THEN ' Solo el número.' ELSE '' END AS linea
          FROM hestia.campos_activos(p_embudo, p_perfil) ce JOIN hestia.campos c ON c.clave = ce.clave
         -- El permiso solo lo carga el lector de charlas, que exige la frase textual.
         WHERE ce.modo IN ('pregunta', 'ia') AND c.clave <> 'permiso'
      )
      SELECT E'DATOS DEL CONTACTO\nEstas son las claves para [[DATOS:...]]. Esta lista manda sobre cualquier otra que aparezca antes.\n'
             || E'Averigualos en la charla, de a poco, si todavía no los sabemos:\n'
             || coalesce((SELECT string_agg(linea, E'\n' ORDER BY orden, clave) FROM f WHERE modo = 'pregunta' AND NOT obligatorio), '- (ninguno)')
             || E'\nEstos pedilos siempre, cuando ya entendiste qué necesita y antes de pasarlo al equipo, si todavía no los sabemos:\n'
             || (SELECT string_agg(linea, E'\n' ORDER BY orden, clave) FROM f WHERE obligatorio)
             || E'\nPedí cada uno una sola vez y con un motivo (por ejemplo, a qué correo le mandan el presupuesto). Si el cliente no quiere darlo o no contesta esa pregunta, seguí la charla con naturalidad y no insistas. Si dice que no lo quiere dar, anotalo con el valor NO_QUISO, por ejemplo [[DATOS:{"email":"NO_QUISO"}]]. Que falte el correo no impide marcar [[CALIFICADO]].'
             || coalesce(E'\nEstos no los preguntes; anotalos solo si el cliente los menciona:\n'
                         || (SELECT string_agg(linea, E'\n' ORDER BY orden, clave) FROM f WHERE modo = 'ia'), '')
             || E'\nAnotá solo lo que el cliente dijo. No deduzcas ni completes nada por tu cuenta. No pidas otros datos personales ni de la empresa.'
    $fn$`);

  // Saca las frases textuales guardadas como respaldo, cuando se borra la charla de donde salieron.
  await q(`CREATE OR REPLACE FUNCTION hestia.fuentes_sin_citas(p_fuentes jsonb, p_leads integer[])
    RETURNS jsonb LANGUAGE sql IMMUTABLE AS $fn$
      SELECT coalesce(jsonb_object_agg(k, CASE WHEN (v->>'lead')::int = ANY (p_leads) THEN v - 'cita' ELSE v END), '{}'::jsonb)
        FROM jsonb_each(p_fuentes) AS e(k, v)
    $fn$`);
}
