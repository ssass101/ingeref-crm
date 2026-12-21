import pg from 'pg';

const g = globalThis;

export const pool =
  g.__hestiaPool ??
  (g.__hestiaPool = new pg.Pool({
    connectionString: process.env.DATABASE_URL,
    ssl: process.env.DATABASE_SSL === 'true' ? { rejectUnauthorized: false } : undefined,
    max: 5,
    idleTimeoutMillis: 30000,
  }));

export async function q(text, params = []) {
  const res = await pool.query(text, params);
  return res.rows;
}
