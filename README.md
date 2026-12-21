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
| Lead | inmobiliaria, asesores, Tokko | línea (hvac, co2, hogar), segmento, cargo, email, dirección, monto, asignado, ficha técnica (JSON) |
| Avisos por mail | un destinatario | cada usuario elige de qué líneas recibe |
| CAPI | vía Zernio | directo: QualifiedLead, Schedule (visita), Purchase (ganado) |
| Fuera | — | landing, registro, Mercado Pago, demo, onboarding, Tokko, ingreso con Google, multi-cliente |

El esquema de Postgres se sigue llamando `hestia` a propósito: todas las consultas heredadas
lo usan y esta es una base aparte.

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

## Probar en local

```bash
cd panel && npm ci
DATABASE_URL=postgresql://postgres@localhost:5432/ingeref SESSION_SECRET=... \
ADMIN_EMAIL=yo@ejemplo.com ADMIN_PASSWORD=unaclavelarga FORZAR_2FA_ADMIN=0 npm run dev
```
