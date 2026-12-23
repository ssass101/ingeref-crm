// Restaurar una copia de seguridad de Hestia (el adjunto .bin que llega por mail).
//
//   Ver que contiene (no toca la base):
//     BACKUP_KEY="tu frase" node scripts/restaurar-backup.mjs hestia-backup-AAAA-MM-DD.bin
//   Guardar el contenido descifrado como JSON:
//     BACKUP_KEY="tu frase" node scripts/restaurar-backup.mjs archivo.bin --json salida.json
//   Cargar en una base (que ya tenga las tablas: alcanza con levantar el panel una vez):
//     BACKUP_KEY="tu frase" DATABASE_URL="postgres://..." node scripts/restaurar-backup.mjs archivo.bin --cargar
//   Las filas que ya existan no se pisan (ON CONFLICT DO NOTHING). Los workflows y
//   credenciales de n8n se cargan solo con --n8n; las credenciales necesitan la misma
//   N8N_ENCRYPTION_KEY que tenia n8n.

import { readFileSync, writeFileSync } from 'node:fs';
import { gunzipSync } from 'node:zlib';
import { scryptSync, createDecipheriv } from 'node:crypto';

const [archivo, ...resto] = process.argv.slice(2);
const frase = process.env.BACKUP_KEY;
if (!archivo || !frase) {
  console.error('Uso: BACKUP_KEY="..." node scripts/restaurar-backup.mjs archivo.bin [--json salida.json] [--cargar] [--n8n]');
  process.exit(1);
}

const buf = readFileSync(archivo);
if (buf.subarray(0, 9).toString() !== 'HESTIABK1') throw new Error('No es una copia de Hestia');
const sal = buf.subarray(9, 25), iv = buf.subarray(25, 37), tag = buf.subarray(37, 53), datos = buf.subarray(53);
const d = createDecipheriv('aes-256-gcm', scryptSync(frase, sal, 32), iv);
d.setAuthTag(tag);
let plano;
try {
  plano = Buffer.concat([d.update(datos), d.final()]);
} catch {
  console.error('La frase no corresponde a esta copia (o el archivo está dañado).');
  process.exit(1);
}
const copia = JSON.parse(gunzipSync(plano).toString());

console.log('Copia del', copia.creada);
for (const [t, filas] of Object.entries(copia.hestia)) console.log(`  hestia.${t}: ${filas.length}`);
for (const [t, filas] of Object.entries(copia.n8n)) console.log(`  n8n ${t}: ${filas ? filas.length : 'no incluido'}`);

const iJson = resto.indexOf('--json');
if (iJson >= 0) {
  writeFileSync(resto[iJson + 1] || 'backup.json', JSON.stringify(copia, null, 1));
  console.log('Guardado en', resto[iJson + 1] || 'backup.json');
}

if (resto.includes('--cargar')) {
  const { default: pg } = await import('pg');
  const cx = new pg.Client({ connectionString: process.env.DATABASE_URL, ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined });
  await cx.connect();
  await cx.query('BEGIN');
  // Sin chequeo de claves foraneas mientras se carga (el orden de las tablas no importa).
  await cx.query('SET LOCAL session_replication_role = replica');
  const cargar = async (esquema, tabla, filas) => {
    let n = 0;
    // Las columnas json/jsonb van como texto JSON; los arrays de Postgres (text[]) como array.
    const tipos = Object.fromEntries((await cx.query(
      'SELECT column_name, data_type FROM information_schema.columns WHERE table_schema = $1 AND table_name = $2',
      [esquema, tabla])).rows.map((r) => [r.column_name, r.data_type]));
    for (const f of filas) {
      const cols = Object.keys(f).filter((c) => c in tipos);
      const vals = cols.map((c) => (f[c] !== null && /json/.test(tipos[c]) ? JSON.stringify(f[c]) : f[c]));
      const r = await cx.query(
        `INSERT INTO ${esquema}."${tabla}" (${cols.map((c) => `"${c}"`).join(',')}) VALUES (${cols.map((_, i) => '$' + (i + 1)).join(',')}) ON CONFLICT DO NOTHING`,
        vals
      );
      n += r.rowCount;
    }
    // Que los ids nuevos sigan despues de los cargados.
    // (solo tablas con columna id numerica y secuencia; las demas se saltean)
    const [sec] = (await cx.query(`SELECT pg_get_serial_sequence($1, 'id') AS s
       WHERE EXISTS (SELECT 1 FROM information_schema.columns WHERE table_schema = $2 AND table_name = $3 AND column_name = 'id')`,
      [`${esquema}."${tabla}"`, esquema, tabla])).rows;
    if (sec?.s) await cx.query(`SELECT setval($1, coalesce((SELECT max(id) FROM ${esquema}."${tabla}"), 1))`, [sec.s]);
    console.log(`  cargadas ${n} filas en ${esquema}.${tabla}`);
  };
  // En una base recién creada, la configuración de fábrica no tiene que tapar la de la copia.
  if ((await cx.query('SELECT 1 FROM hestia.leads LIMIT 1')).rowCount === 0) {
    for (const t of ['campos_embudo', 'embudos', 'campos', 'perfiles']) if (copia.hestia[t]?.length) await cx.query(`DELETE FROM hestia."${t}"`);
  }
  for (const [t, filas] of Object.entries(copia.hestia)) await cargar('hestia', t, filas);
  if (resto.includes('--n8n')) for (const [t, filas] of Object.entries(copia.n8n)) if (filas) await cargar('public', t, filas);
  await cx.query('COMMIT');
  await cx.end();
  console.log('Listo.');
}
