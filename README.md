# Ingeref · CRM y agentes de IA

Instancia propia de Ingeref, hecha a partir del código de Hestia (repo `Agente-AI-Inmobiliaria`).
No comparte base, servidores ni configuración con Hestia.

- **panel/**: CRM en Next.js (bandeja, embudo, contactos, tareas, usuarios). Crea su propio
  esquema de base al arrancar.
- **n8n/**: workflows de los agentes (B2B y B2C) que reciben los mensajes de Meta, responden
  con Claude y registran todo con `hestia.ventas_registrar(...)`.

## Qué cambió respecto de Hestia

| | Hestia | Ingeref |
|---|---|---|
| Mensajería | Zernio | Graph API de Meta directo (WhatsApp Cloud API + Instagram) |
| Usuarios | admin / cliente (inmobiliaria) | `admin` (agencia, Canvas) / `equipo` (Ingeref) |
| Embudo | Nuevo, Calificado, Demo, Prueba, Cliente, Perdido | Nuevo, Calificado, Visita o reunión, Presupuesto enviado, Ganado, Perdido |
| Lead | inmobiliaria, asesores, Tokko | contacto, empresa y oportunidad por separado; los datos se eligen por embudo (ver abajo) |
| Avisos por mail | un destinatario | se elige de qué embudos recibe cada usuario |
| CAPI | vía Zernio | directo: QualifiedLead, Schedule (visita), Purchase (ganado) |
| Fuera | — | landing, registro, Mercado Pago, demo, onboarding, Tokko, ingreso con Google, multi-cliente |

El esquema de Postgres se sigue llamando `hestia` a propósito: todas las consultas heredadas
lo usan y esta es una base aparte.

## Embudos y datos

Cada línea de negocio es una fila de `hestia.embudos` y elige qué datos usa. Se administra en
**Administración > Embudos y datos** (solo la agencia), sin tocar código: prender o apagar datos,
crear campos propios y sumar embudos. Las etapas son las mismas para todos.

- `hestia.contactos` (la persona), `hestia.empresas` (opcional, con varios contactos) y
  `hestia.leads` (la oportunidad: una fila por pedido, con su etapa). Las columnas de `leads` con
  datos del contacto son un reflejo: se escribe siempre con `hestia.dato_poner(...)`.
- Cada dato guarda de dónde salió. Lo que carga, corrige o confirma el equipo no lo pisa la IA.
- `panel/lib/extractor.js` lee cada minuto las charlas con mensajes nuevos y completa lo que
  falta. Cada dato necesita la frase textual que lo respalda; si no está en la charla, se descarta.
- El monto que leyó la IA es una estimación: a Meta se informa solo si lo cargó o confirmó el equipo.
- Un embudo con agente nuevo crea su fila en `hestia.perfiles`. Para que conteste falta cargar su
  número en `hestia.cuentas` con ese `perfil`.

## Acceso por embudo

En **Administración > Usuarios** la agencia elige a qué embudos entra cada persona del equipo
(`hestia.usuarios.embudos`; `NULL` = todos, también los que se creen después). La agencia ve todo.

- La regla está en `panel/lib/acceso.js` y se aplica en el servidor: pantallas, acciones, rutas de
  `/api`, exportación y avisos. Una consulta nueva de contactos tiene que usar `sqlVe` o `puedeVer`.
- Un contacto **sin embudo** lo ve todo el equipo hasta que se clasifica.
- Una persona con oportunidades en **varios embudos**: cada usuario ve solo las de los suyos. La
  charla es una sola, así que quien ve alguna de sus oportunidades la lee entera.
- El link `/r/<token>` de los avisos no pide login: quien ya recibió ese mail lo puede seguir abriendo.

## Archivos de las charlas

- **Recibidos:** Meta los borra a los 7 días. `panel/lib/archivos.js` guarda una copia en
  `hestia.archivos` cada minuto. Los de más de 25 MB no se guardan: se abren desde Meta mientras estén.
- **Mandados:** desde la bandeja, como Documento o Presupuesto, con una descripción opcional. Quedan en
  la sección Archivos de la ficha y en el historial, con autor y fecha. Formatos y tamaños en
  `panel/lib/archivos-tipos.js`.
- **El agente** sabe que llegó un archivo, pero no lo ve. La regla (`ARCHIVOS` en `prompts.js`) va fija
  en todos los agentes, aunque se haya editado su prompt.
- Los archivos no van en la copia de seguridad por mail (no entran). Se borran con la charla, a los 12 meses.
- **Orden al publicar:** primero el panel (crea las columnas y funciones) y después el workflow de n8n.

## Variables de entorno (panel)

| Variable | Para qué |
|---|---|
| `DATABASE_URL` | Postgres de Railway. `DATABASE_SSL=true` si hace falta. |
| `SESSION_SECRET` | 32+ caracteres al azar. |
| `TOTP_KEY` | Clave para cifrar los secretos de 2FA. |
| `ADMIN_EMAIL`, `ADMIN_PASSWORD` | Crea el primer usuario de la agencia si no hay ninguno. Borrar la contraseña después. |
| `APP_URL` | `https://crm.<dominio de Ingeref>` (links de los mails). |
| `META_TOKEN` | Token de usuario del sistema del BM de Canvas con los activos de Ingeref. Permisos: `whatsapp_business_messaging`, `whatsapp_business_management`, `whatsapp_business_manage_events`, `pages_messaging`, `instagram_manage_messages`, `instagram_manage_events`, `ads_read`. |
| `META_GRAPH_VERSION` | Opcional (por defecto `v24.0`). |
| `ANTHROPIC_API_KEY` | La misma clave de Claude que usa n8n. La usan la lectura de charlas y el chat de prueba del agente; sin ella quedan apagados. Si n8n define `ANTHROPIC_MODEL`, repetirlo en el panel. |
| `EXTRACTOR_MODEL`, `EXTRACTOR=off` | Opcionales: modelo de la lectura de charlas (por defecto `claude-haiku-5-5`) y apagarla. |
| `RESEND_API_KEY`, `MAIL_FROM` | Avisos al equipo, desde el subdominio del CRM verificado en Resend. |
| `VENTAS_ALERTAS_MAIL` | Respaldo si ningún usuario marcó líneas de aviso. |
| `BACKUP_EMAIL`, `BACKUP_KEY` | Copia cifrada cada 48 h por mail. |
| `PRIVACIDAD_MAIL` | Contacto que muestra `/privacidad` (URL de privacidad de la app de Meta). |
| `FORZAR_2FA_ADMIN=0` | Apaga la 2FA obligatoria de la agencia (solo emergencia). |
| `FORZAR_2FA_EQUIPO=1` | Exige 2FA también al equipo de Ingeref. |
| `CAPI_VENTAS=off`, `CAPI_VENTAS_TEST_CODE` | Apagar CAPI o mandarlo a eventos de prueba. |

## Cuentas de Meta

Cada número de WhatsApp y la cuenta de Instagram se cargan en `hestia.cuentas`:

```sql
INSERT INTO hestia.cuentas (account_id, canal, perfil, nombre, waba_id, page_id, capi_dataset_id) VALUES
  ('<phone_number_id empresas>', 'whatsapp', 'b2b', 'WhatsApp empresas', '<waba_id>', '<page_id>', '<dataset>'),
  ('<phone_number_id hogares>',  'whatsapp', 'b2c', 'WhatsApp hogares',  '<waba_id>', '<page_id>', '<dataset>'),
  ('<ig_user_id>',               'instagram', 'b2b', 'Instagram Ingeref', NULL,       '<page_id>', '<dataset IG>');
```

En WhatsApp el dataset de CAPI es por WABA: para que las campañas B2B y B2C aprendan por
separado, cada número tiene que estar en su propia WABA (dentro del mismo BM).

El panel muestra en «Embudo» y en «Embudos y datos» qué número o Instagram atiende cada embudo.
El estado sale de Meta (`panel/lib/conexiones.js`): que el número esté conectado y que la app esté
suscripta a sus mensajes. Para comprobar esto último en Instagram, `META_TOKEN` necesita además
`pages_manage_metadata` y `pages_show_list`; sin ellos figura «Sin comprobar».

## Agentes en n8n

`n8n/workflows/` tiene tres workflows. Se generan con `python3 n8n/generar.py` (editar ahí, no el JSON).

- **agente.json** (Ingeref - Agente): webhook único de Meta en `/webhook/meta` para WhatsApp e
  Instagram. Valida la firma, transcribe audios (Groq), registra el mensaje, espera unos segundos
  para agrupar mensajes seguidos, arma el contexto, llama a Claude, manda la respuesta y aplica las
  marcas (línea, datos, calificado, perdido, cortes, bot).
- **recontactos.json** (Ingeref - Recontactos): cada 5 minutos manda el recontacto a quien quedó
  sin responder en etapa Nuevo, dentro de la ventana de 24 h.
- **alerta-de-errores.json**: aviso por mail cuando falla un workflow (configurarlo como
  "Error workflow" de los otros dos).

Qué agente responde: cada número de WhatsApp tiene su perfil en `hestia.cuentas` (b2b, b2c o el de un embudo creado en el panel).
Instagram es una sola bandeja: mientras el lead no tiene línea, el agente clasifica por contenido
(CO2 y refrigeración van a empresas sin preguntar; solo pregunta en el caso gris); con la línea
definida, atiende el prompt que corresponde. Tono, información y prompt se editan en
**Administración > Agente** (tabla `hestia.perfiles`), sin tocar código. Ahí también hay un chat de
prueba (`panel/lib/agente-prueba.js`): usa las mismas funciones de la base que n8n dentro de una
transacción que siempre se deshace, así que no guarda nada ni manda mensajes. La lectura de marcas
está repetida en `PROCESAR` (`n8n/generar.py`): si cambia una, cambiar la otra.

Lo que el agente de empresas sabe de Ingeref, climatización, refrigeración, gases y normativa sale de
`panel/lib/conocimiento.js`. Se carga en `informacion` solo si está vacía: una vez cargado, los
cambios se hacen en esa pantalla.

Variables del servicio de n8n:

| Variable | Para qué |
|---|---|
| `META_TOKEN` | token de usuario del sistema del BM (WhatsApp: enviar y bajar audios) |
| `META_PAGE_TOKEN` | token de la página vinculada al Instagram (enviar por IG) |
| `META_VERIFY_TOKEN` | texto que se carga en la app de Meta al suscribir el webhook |
| `META_APP_SECRET` | secreto de la app; si está, descarta webhooks sin firma válida |
| `ANTHROPIC_API_KEY` | API de Claude (`ANTHROPIC_MODEL` opcional, por defecto `claude-sonnet-5-5`) |
| `GROQ_API_KEY` | transcripción de audios |
| `AGENTE_ESPERA_SEG` | opcional, segundos para agrupar mensajes (por defecto 8) |
| `N8N_BLOCK_ENV_ACCESS_IN_NODE=false` | los workflows leen las variables de arriba |
| `NODE_FUNCTION_ALLOW_BUILTIN=crypto` | validación de firma |

Credencial de Postgres: al importar, asignar la credencial "Ingeref DB" (la misma base del panel).

## Despliegue en Railway

Ver [docs/railway.md](docs/railway.md): servicios, variables y orden.

## Probar en local

```bash
cd panel && npm ci
DATABASE_URL=postgresql://postgres@localhost:5432/ingeref SESSION_SECRET=... \
ADMIN_EMAIL=yo@ejemplo.com ADMIN_PASSWORD=unaclavelarga FORZAR_2FA_ADMIN=0 npm run dev
```
