// Copia de seguridad y borrado por antiguedad. Los corre un intervalo del servidor
// (instrumentation.js); cada uno se fija en hestia.config cuando corrio por ultima vez.
//
// Copia: todas las tablas del esquema hestia + los workflows y credenciales de n8n
// (estas ultimas ya vienen cifradas por n8n con N8N_ENCRYPTION_KEY). Se comprime, se
// cifra con BACKUP_KEY (AES-256-GCM) y se manda por mail como adjunto.
//   BACKUP_KEY    frase larga que solo tiene Sergio (gestor de contraseñas). Sin ella,
//                 no se manda ningun dato: llega un aviso de que falta.
//   BACKUP_EMAIL  destinatario; si no esta, va a los administradores.
//   BACKUP_HORAS  cada cuantas horas (por defecto 48).
// Los archivos de las charlas (hestia.archivos) no van: no entran en un mail.
// Para restaurar: scripts/restaurar-backup.mjs.

import { gzipSync } from 'node:zlib';
import { randomBytes, scryptSync, createCipheriv } from 'node:crypto';
import { q, pool } from './db';
import { enviarMail } from './mail';

const MAGIA = Buffer.from('HESTIABK1');
const MAX_ADJUNTO = 35 * 1024 * 1024; // Resend acepta hasta 40 MB por mail

async function leerConfig(clave) {
  const r = await q('SELECT valor FROM hestia.config WHERE clave = $1', [clave]);
  return r[0]?.valor ?? null;
}
async function guardarConfig(clave, valor) {
  await q(
    `INSERT INTO hestia.config (clave, valor, actualizado_por, actualizado_en) VALUES ($1, $2, 'sistema', now())
     ON CONFLICT (clave) DO UPDATE SET valor = EXCLUDED.valor, actualizado_por = 'sistema', actualizado_en = now()`,
    [clave, valor]
  );
}
const horasDesde = (iso) => (iso ? (Date.now() - new Date(iso).getTime()) / 36e5 : Infinity);

async function destinatarios() {
  if (process.env.BACKUP_EMAIL) return process.env.BACKUP_EMAIL.split(',').map((x) => x.trim()).filter(Boolean);
  const a = await q("SELECT email FROM hestia.usuarios WHERE rol = 'admin' AND activo = true");
  return a.map((x) => x.email);
}

// Cifra con una clave derivada de la frase (scrypt). Formato: MAGIA | sal(16) | iv(12) | tag(16) | datos.
export function cifrar(buf, frase) {
  const sal = randomBytes(16);
  const iv = randomBytes(12);
  const clave = scryptSync(frase, sal, 32);
  const c = createCipheriv('aes-256-gcm', clave, iv);
  const datos = Buffer.concat([c.update(buf), c.final()]);
  return Buffer.concat([MAGIA, sal, iv, c.getAuthTag(), datos]);
}

export async function armarCopia() {
  const tablas = await q(
    `SELECT table_name FROM information_schema.tables
      WHERE table_schema = 'hestia' AND table_type = 'BASE TABLE' AND table_name <> 'archivos' ORDER BY table_name`
  );
  const copia = { version: 1, creada: new Date().toISOString(), hestia: {}, n8n: {} };
  for (const { table_name } of tablas) {
    const r = await pool.query(`SELECT * FROM hestia."${table_name}"`);
    copia.hestia[table_name] = r.rows;
  }
  // Workflows y credenciales de n8n (misma base, esquema public). Si no estan, se sigue.
  for (const t of ['workflow_entity', 'credentials_entity']) {
    try {
      const r = await pool.query(`SELECT * FROM public."${t}"`);
      copia.n8n[t] = r.rows;
    } catch {
      copia.n8n[t] = null;
    }
  }
  return copia;
}

export async function hacerCopia({ forzar = false } = {}) {
  const cada = Number(process.env.BACKUP_HORAS) || 48;
  if (!forzar && horasDesde(await leerConfig('backup_ultimo')) < cada) return null;

  const para = await destinatarios();
  const frase = process.env.BACKUP_KEY || '';
  const fecha = new Date().toISOString().slice(0, 10);

  if (frase.length < 20) {
    // No se manda nada sin cifrar. Se avisa una vez por ciclo.
    for (const to of para) {
      await enviarMail({
        to,
        subject: 'Ingeref CRM: la copia de seguridad no se hizo (falta BACKUP_KEY)',
        text: 'Para que se haga la copia de seguridad automática hay que cargar en Railway la variable BACKUP_KEY (una frase de al menos 20 caracteres, guardada en tu gestor de contraseñas).',
      });
    }
    await guardarConfig('backup_ultimo', new Date().toISOString());
    return { ok: false, motivo: 'sin_clave' };
  }

  const copia = await armarCopia();
  const cuenta = Object.fromEntries(Object.entries(copia.hestia).map(([t, r]) => [t, r.length]));
  const comprimido = gzipSync(Buffer.from(JSON.stringify(copia)));
  const archivo = cifrar(comprimido, frase);
  const resumen =
    Object.entries(cuenta).map(([t, n]) => `${t}: ${n}`).join('\n') +
    `\n\nWorkflows de n8n: ${copia.n8n.workflow_entity ? copia.n8n.workflow_entity.length : 'no incluidos'}` +
    `\nTamaño: ${(archivo.length / 1024).toFixed(0)} KB`;

  if (archivo.length > MAX_ADJUNTO) {
    for (const to of para) {
      await enviarMail({
        to,
        subject: 'Ingeref CRM: la copia de seguridad es demasiado grande para mandarla por mail',
        text: `La copia pesa ${(archivo.length / 1048576).toFixed(1)} MB y el límite es 35 MB. Hay que pasar a otro destino (Railway Pro o un bucket).\n\n${resumen}`,
      });
    }
    await guardarConfig('backup_ultimo', new Date().toISOString());
    return { ok: false, motivo: 'grande' };
  }

  for (const to of para) {
    await enviarMail({
      to,
      subject: `Ingeref CRM: copia de seguridad ${fecha}`,
      text:
        `Adjunta va la copia de seguridad del CRM de Ingeref, cifrada con tu BACKUP_KEY.\n` +
        `Guardá este mail (o el adjunto) fuera de Railway. Sin la frase no se puede abrir.\n\n` +
        `Para restaurar: scripts/restaurar-backup.mjs en el repositorio.\n\n${resumen}`,
      attachments: [{ filename: `ingeref-backup-${fecha}.bin`, content: archivo.toString('base64') }],
    });
  }
  await guardarConfig('backup_ultimo', new Date().toISOString());
  return { ok: true, bytes: archivo.length, cuenta };
}

// ---- Borrado por antiguedad (politica de privacidad: 12 meses desde el ultimo mensaje) ----
const TABLAS_CONVERSACION = ['mensajes', 'conversacion_origen', 'recontactos', 'conversaciones_bot'];

export async function borrarAntiguos({ forzar = false } = {}) {
  if (!forzar && horasDesde(await leerConfig('retencion_ultimo')) < 24) return null;
  const meses = Number(process.env.RETENCION_MESES) || 12;
  const cx = await pool.connect();
  const borrado = {};
  try {
    await cx.query('BEGIN');
    // Conversaciones cuyo ultimo mensaje tiene mas de N meses.
    await cx.query(
      `CREATE TEMP TABLE viejas ON COMMIT DROP AS
         SELECT account_id, conversation_id FROM hestia.mensajes
          GROUP BY account_id, conversation_id
         HAVING max(ts) < now() - make_interval(months => $1)`,
      [meses]
    );
    for (const t of TABLAS_CONVERSACION) {
      const r = await cx.query(
        `DELETE FROM hestia.${t} x USING viejas v
          WHERE x.account_id = v.account_id AND x.conversation_id = v.conversation_id`
      );
      borrado[t] = r.rowCount;
    }
    // La ficha se conserva, pero sin las frases de la charla que respaldaban cada dato.
    const ids = (await cx.query(
      `SELECT coalesce(array_agg(l.id), '{}') AS ids FROM hestia.leads l JOIN viejas v
           ON v.account_id = l.account_id AND v.conversation_id = l.conversation_id`
    )).rows[0].ids;
    for (const t of ['leads', 'contactos', 'empresas']) {
      await cx.query(`UPDATE hestia.${t} SET fuentes = hestia.fuentes_sin_citas(fuentes, $1) WHERE fuentes::text LIKE '%"cita"%'`, [ids]);
    }
    // Tokens de un solo uso ya vencidos hace mas de 30 dias: no sirven para nada.
    borrado.password_resets = (await cx.query(
      `DELETE FROM hestia.password_resets WHERE expires_at < now() - interval '30 days'`
    )).rowCount;
    await cx.query('COMMIT');
  } catch (err) {
    await cx.query('ROLLBACK').catch(() => {});
    throw err;
  } finally {
    cx.release();
  }
  await guardarConfig('retencion_ultimo', new Date().toISOString());
  return borrado;
}
