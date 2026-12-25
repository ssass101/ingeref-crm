import { SignJWT, jwtVerify } from 'jose';
import { cookies } from 'next/headers';
import { redirect } from 'next/navigation';
import { cache } from 'react';
import { createHash } from 'node:crypto';
import { q } from './db';

const COOKIE = 'ingeref_session';

// Roles del CRM:
//   admin  = agencia (Canvas): todo, incluida la administracion de usuarios y la pausa global.
//   equipo = vendedores y tecnicos de Ingeref: bandeja, embudo, contactos y tareas, solo de
//            los embudos que les da la agencia (ver acceso.js).
export const ROLES = ['admin', 'equipo'];
export const ROL_LABEL = { admin: 'Agencia', equipo: 'Equipo Ingeref' };

function secret() {
  const s = process.env.SESSION_SECRET;
  if (!s || s.length < 32) {
    throw new Error('Falta SESSION_SECRET (mínimo 32 caracteres)');
  }
  return new TextEncoder().encode(s);
}

export async function createSession(userId, metodo = 'password') {
  const token = await new SignJWT({ m: metodo === 'google' ? 'google' : 'password' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(String(userId))
    .setIssuedAt()
    .setExpirationTime('7d')
    .sign(secret());
  const jar = await cookies();
  jar.set(COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 60 * 24 * 7,
  });
}

export async function destroySession() {
  const jar = await cookies();
  jar.delete(COOKIE);
}

// Usuario actual, revalidado contra la base en cada request (si se desactiva, pierde acceso).
export const getUser = cache(async () => {
  const jar = await cookies();
  const token = jar.get(COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ['HS256'] });
    const rows = await q(
      'SELECT id, email, nombre, rol, embudos, avisos_lineas, password_changed_at, totp_enabled FROM hestia.usuarios WHERE id = $1 AND activo = true',
      [Number(payload.sub)]
    );
    const u = rows[0];
    if (!u) return null;
    // Sesion emitida antes del ultimo cambio de contraseña: no vale.
    if (u.password_changed_at && payload.iat < Math.floor(new Date(u.password_changed_at).getTime() / 1000)) return null;
    return { ...u, metodo: payload.m === 'google' ? 'google' : 'password' };
  } catch {
    return null;
  }
});

export async function requireUser() {
  const user = await getUser();
  if (!user) redirect('/login');
  return user;
}

// Verificacion en dos pasos: obligatoria para la agencia (FORZAR_2FA_ADMIN=0 la apaga como
// salida de emergencia) y opcional para el equipo de Ingeref (FORZAR_2FA_EQUIPO=1 la exige).
export const exige2faAdmin = () => process.env.FORZAR_2FA_ADMIN !== '0';
export const exige2faEquipo = () => process.env.FORZAR_2FA_EQUIPO === '1';
export const exige2fa = (user) => (user?.rol === 'admin' ? exige2faAdmin() : exige2faEquipo());
export const falta2fa = (user) => Boolean(user) && !user.totp_enabled && exige2fa(user);

// Cualquier usuario activo que ya cumplio con el segundo factor (agencia o equipo).
export async function requireEquipo() {
  const user = await requireUser();
  if (falta2fa(user)) redirect('/');
  return user;
}

export async function requireAdmin() {
  const user = await requireUser();
  if (user.rol !== 'admin') redirect('/');
  if (exige2faAdmin() && !user.totp_enabled) redirect('/');
  return user;
}

// ---- Paso intermedio del login: contraseña correcta, falta el codigo del segundo factor ----
const MFA_COOKIE = 'ingeref_mfa';

export async function crearMfaPendiente(userId) {
  const token = await new SignJWT({ p: 'mfa' })
    .setProtectedHeader({ alg: 'HS256' })
    .setSubject(String(userId))
    .setIssuedAt()
    .setExpirationTime('5m')
    .sign(secret());
  const jar = await cookies();
  jar.set(MFA_COOKIE, token, {
    httpOnly: true,
    sameSite: 'lax',
    secure: process.env.NODE_ENV === 'production',
    path: '/',
    maxAge: 60 * 5,
  });
}

export async function leerMfaPendiente() {
  const jar = await cookies();
  const token = jar.get(MFA_COOKIE)?.value;
  if (!token) return null;
  try {
    const { payload } = await jwtVerify(token, secret(), { algorithms: ['HS256'] });
    if (payload.p !== 'mfa') return null;
    const id = Number(payload.sub);
    return Number.isInteger(id) ? { id, iat: payload.iat } : null;
  } catch {
    return null;
  }
}

export async function borrarMfaPendiente() {
  (await cookies()).delete(MFA_COOKIE);
}

// Pausa global (la activa solo la agencia): frena a todos los agentes.
export const getPausaGlobal = cache(async () => {
  try {
    const rows = await q(
      "SELECT valor, actualizado_por, actualizado_en FROM hestia.config WHERE clave = 'pausa_global'"
    );
    const r = rows[0];
    return r && r.valor === 'true' ? { por: r.actualizado_por, en: r.actualizado_en } : null;
  } catch {
    return null;
  }
});

// ¿Hay que abrirle el tutorial a este usuario? Va aparte de getUser a proposito: si la columna
// no esta (migracion fallida), se pierde el tutorial y no el ingreso.
export async function tutorialPendiente(userId) {
  try {
    const [u] = await q('SELECT tutorial_visto_en FROM hestia.usuarios WHERE id = $1', [userId]);
    return Boolean(u) && !u.tutorial_visto_en;
  } catch {
    return false;
  }
}

// ¿El link de recuperacion sigue vigente? (no consume el token)
export async function tokenRecuperacionValido(token) {
  if (typeof token !== 'string' || token.length < 20) return false;
  const hash = createHash('sha256').update(token).digest('hex');
  const rows = await q(
    `SELECT 1 FROM hestia.password_resets pr JOIN hestia.usuarios u ON u.id = pr.usuario_id
      WHERE pr.token_hash = $1 AND pr.used_at IS NULL AND pr.expires_at > now() AND u.activo = true`,
    [hash]
  );
  return rows.length > 0;
}
