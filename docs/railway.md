# Despliegue en Railway

Un proyecto de Railway ("Ingeref CRM") con tres servicios, todos desde este repo:

| Servicio | Origen | Dominio |
|---|---|---|
| Postgres | plantilla Postgres de Railway | interno |
| panel | repo, carpeta raíz `panel` (usa `panel/railway.json`) | `crm.<dominio de Ingeref>` |
| n8n | repo, carpeta raíz `n8n` (usa `n8n/Dockerfile` y `n8n/railway.json`) | `n8n.<dominio de Ingeref>` |

Una sola base: el CRM usa el esquema `hestia` y n8n el esquema `n8n`.

## Variables del panel

```
DATABASE_URL=${{Postgres.DATABASE_URL}}
SESSION_SECRET=<64 caracteres al azar>
TOTP_KEY=<32 caracteres al azar>
ADMIN_EMAIL=<mail del admin de Canvas>
ADMIN_PASSWORD=<clave inicial, se cambia al entrar>
APP_URL=https://crm.<dominio>
META_TOKEN=<token de usuario del sistema del BM>
ANTHROPIC_API_KEY=<clave de Claude, la misma de n8n; completa los datos leyendo las charlas>
RESEND_API_KEY=<clave de Resend>
MAIL_FROM=Ingeref CRM <avisos@canvasde.com>
VENTAS_ALERTAS_MAIL=<mail que recibe avisos si nadie tiene líneas asignadas>
PRIVACIDAD_MAIL=<mail de contacto para privacidad>
BACKUP_KEY=<clave para cifrar las copias de seguridad; guardarla aparte>
BACKUP_EMAIL=<mail que recibe la copia diaria; necesita Resend>
```

## Variables de n8n

```
DB_TYPE=postgresdb
DB_POSTGRESDB_HOST=${{Postgres.PGHOST}}
DB_POSTGRESDB_PORT=${{Postgres.PGPORT}}
DB_POSTGRESDB_DATABASE=${{Postgres.PGDATABASE}}
DB_POSTGRESDB_USER=${{Postgres.PGUSER}}
DB_POSTGRESDB_PASSWORD=${{Postgres.PGPASSWORD}}
DB_POSTGRESDB_SCHEMA=n8n
CRM_PGHOST=${{Postgres.PGHOST}}
CRM_PGPORT=${{Postgres.PGPORT}}
CRM_PGDATABASE=${{Postgres.PGDATABASE}}
CRM_PGUSER=${{Postgres.PGUSER}}
CRM_PGPASSWORD=${{Postgres.PGPASSWORD}}
N8N_ENCRYPTION_KEY=<32 caracteres al azar; no cambiarla nunca>
N8N_HOST=n8n.<dominio>
N8N_PROTOCOL=https
WEBHOOK_URL=https://n8n.<dominio>/
GENERIC_TIMEZONE=America/Argentina/Buenos_Aires
N8N_BLOCK_ENV_ACCESS_IN_NODE=false
NODE_FUNCTION_ALLOW_BUILTIN=crypto
N8N_DIAGNOSTICS_ENABLED=false
META_TOKEN=<igual que en el panel>
META_PAGE_TOKEN=<token de la página vinculada al Instagram>
META_VERIFY_TOKEN=<texto al azar, se repite en la app de Meta>
META_APP_SECRET=<secreto de la app de Meta>
ANTHROPIC_API_KEY=<clave de Claude>
GROQ_API_KEY=<clave de Groq>
```

La primera vez, `n8n/arranque.sh` carga la credencial "Ingeref DB" e importa los tres workflows.
Quedan sin publicar hasta que estén cargadas las cuentas de Meta.

## Orden

1. Postgres.
2. panel: al arrancar crea el esquema y el usuario admin.
3. n8n: crea su esquema, la credencial y los workflows.
4. DNS: CNAME de `crm` y `n8n` hacia lo que indique Railway en cada servicio.
5. Meta: cargar `hestia.cuentas` (ver README), suscribir el webhook
   `https://n8n.<dominio>/webhook/meta` con `META_VERIFY_TOKEN`, publicar los workflows.
