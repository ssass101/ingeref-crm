'use server';

import bcrypt from 'bcryptjs';
import { headers } from 'next/headers';
import { redirect } from 'next/navigation';
import { revalidatePath } from 'next/cache';
import { q } from './db';
import { createSession, destroySession, requireAdmin, requireUser, crearMfaPendiente, leerMfaPendiente, borrarMfaPendiente, exige2fa, ROLES } from './auth';
import { listarEmbudos } from './embudos';
import { sqlVe } from './acceso';
import QRCode from 'qrcode';
import { nuevoSecreto, verificarCodigo, uriOtpauth, cifrar, descifrar, generarCodigosRespaldo, hashRespaldo, normalizarRespaldo } from './totp';
import { isBlocked, registerFailure, clearFailures, ipCliente } from './ratelimit';
import { createHash, randomBytes } from 'node:crypto';
import { enviarMail, mailRecuperacion } from './mail';


// Hash falso para igualar tiempos cuando el usuario no existe.
const DUMMY_HASH = bcrypt.hashSync('contraseña-falsa-para-igualar-tiempos', 12);

const str = (v) => (typeof v === 'string' ? v.trim() : '');
const nullable = (v) => {
  const s = str(v);
  return s === '' ? null : s;
};

// ---------- Sesion ----------

export async function login(prev, formData) {
  const email = str(formData.get('email')).toLowerCase();
  const password = typeof formData.get('password') === 'string' ? formData.get('password') : '';
  if (!email || !password) return { error: 'Ingresá tu email y contraseña.', email };

  const h = await headers();
  const ip = ipCliente(h);
  const key = `${ip}|${email}`;
  // Tope por cuenta, sin importar desde donde se intente: frena a quien prueba
  // contraseñas desde muchas IPs distintas contra un mismo email.
  const keyCuenta = `cuenta|${email}`;
  if (isBlocked(key) || isBlocked(keyCuenta, 20)) {
    return { error: 'Demasiados intentos. Esperá unos minutos y probá de nuevo.', email };
  }

  const rows = await q(
    'SELECT id, password_hash, activo, totp_enabled FROM hestia.usuarios WHERE lower(email) = $1 LIMIT 1',
    [email]
  );
  const user = rows[0];
  const ok = await bcrypt.compare(password, user ? user.password_hash : DUMMY_HASH);
  if (!user || !ok || !user.activo) {
    registerFailure(key);
    registerFailure(keyCuenta);
    return { error: 'Email o contraseña incorrectos.', email };
  }

  clearFailures(key);
  clearFailures(keyCuenta);
  // Con segundo factor activo todavia no hay sesion: se pide el codigo (paso 2).
  if (user.totp_enabled) {
    await crearMfaPendiente(user.id);
    return { mfa: true, email };
  }
  await createSession(user.id);
  redirect('/');
}

// Paso 2 del login: codigo de la app de autenticacion (6 digitos) o codigo de respaldo.
export async function verificarSegundoFactor(prev, formData) {
  const pend = await leerMfaPendiente();
  if (!pend) return { error: 'La verificación venció. Ingresá de nuevo.', reiniciar: true };

  const key = `mfa|${pend.id}`;
  if (isBlocked(key)) return { error: 'Demasiados intentos. Esperá unos minutos y probá de nuevo.', mfa: true };

  const rows = await q(
    'SELECT id, activo, totp_enabled, totp_secret, totp_last_step FROM hestia.usuarios WHERE id = $1',
    [pend.id]
  );
  const u = rows[0];
  if (!u || !u.activo || !u.totp_enabled || !u.totp_secret) {
    await borrarMfaPendiente();
    return { error: 'No se pudo verificar. Ingresá de nuevo.', reiniciar: true };
  }

  const ingresado = str(formData.get('codigo'));
  const solo = ingresado.replace(/\s+/g, '');
  let ok = false;
  if (/^\d{6}$/.test(solo)) {
    const paso = verificarCodigo(descifrar(u.totp_secret), solo, u.totp_last_step);
    if (paso != null) {
      // Atomico: un mismo codigo no puede usarse dos veces ni en dos pedidos a la vez.
      const r = await q(
        'UPDATE hestia.usuarios SET totp_last_step = $1 WHERE id = $2 AND (totp_last_step IS NULL OR totp_last_step < $1) RETURNING id',
        [paso, u.id]
      );
      ok = r.length > 0;
    }
  } else if (normalizarRespaldo(ingresado).length === 10) {
    const r = await q(
      'UPDATE hestia.usuario_backup_codes SET used_at = now() WHERE usuario_id = $1 AND code_hash = $2 AND used_at IS NULL RETURNING id',
      [u.id, hashRespaldo(ingresado)]
    );
    ok = r.length > 0;
  }
  if (!ok) {
    registerFailure(key);
    return { error: 'El código no es correcto.', mfa: true };
  }

  clearFailures(key);
  await borrarMfaPendiente();
  await createSession(u.id);
  redirect('/');
}

export async function logout() {
  await destroySession();
  redirect('/login');
}

// ---------- Usuarios (solo admin) ----------

// Lo que se marcó en Accesos.js: a qué embudos entra y de cuáles recibe avisos por mail (solo de
// los que ve). embudos: null = a todos. Los embudos apagados no se muestran: conservan lo que tenían.
async function leerAccesos(formData, rol, antes = {}) {
  const todos = await listarEmbudos({ inactivos: true });
  const apagados = todos.filter((e) => !e.activo).map((e) => e.id);
  const elegidos = (campo, previos) => {
    const marcados = formData.getAll(campo).map(str);
    return todos.map((e) => e.id).filter((id) => (apagados.includes(id) ? previos?.includes(id) : marcados.includes(id)));
  };
  const embudos = rol === 'admin' || formData.get('todos') === '1' ? null : elegidos('embudos', antes.embudos);
  const avisos = elegidos('avisos', antes.avisos_lineas).filter((id) => !embudos || embudos.includes(id));
  if (embudos && !embudos.some((id) => !apagados.includes(id))) return { error: 'Elegí al menos un embudo al que pueda entrar.' };
  return { embudos, avisos };
}

export async function crearUsuario(prev, formData) {
  await requireAdmin();
  const email = str(formData.get('email')).toLowerCase();
  const nombre = nullable(formData.get('nombre'));
  const password = typeof formData.get('password') === 'string' ? formData.get('password') : '';
  const rol = str(formData.get('rol'));

  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: 'Email inválido.' };
  if (password.length < 10) return { error: 'La contraseña debe tener al menos 10 caracteres.' };
  if (!ROLES.includes(rol)) return { error: 'Rol inválido.' };
  const { error, embudos, avisos } = await leerAccesos(formData, rol);
  if (error) return { error };

  const dup = await q('SELECT id FROM hestia.usuarios WHERE lower(email) = $1', [email]);
  if (dup.length > 0) return { error: 'Ya existe un usuario con ese email.' };

  const hash = await bcrypt.hash(password, 12);
  await q(
    `INSERT INTO hestia.usuarios (email, nombre, password_hash, rol, embudos, avisos_lineas, activo, created_at)
     VALUES ($1, $2, $3, $4, $5, $6, true, now())`,
    [email, nombre, hash, rol, embudos, avisos]
  );
  revalidatePath('/admin/usuarios');
  return { ok: `Usuario ${email} creado.`, n: Date.now() };
}

// Rige desde el próximo clic del usuario: el acceso se lee en cada pedido (getUser).
export async function guardarAccesos(prev, formData) {
  await requireAdmin();
  const id = Number(formData.get('id'));
  const [u] = Number.isInteger(id) ? await q('SELECT rol, embudos, avisos_lineas FROM hestia.usuarios WHERE id = $1', [id]) : [];
  if (!u) return { error: 'Ese usuario ya no existe.' };
  const { error, embudos, avisos } = await leerAccesos(formData, u.rol, u);
  if (error) return { error };
  await q('UPDATE hestia.usuarios SET embudos = $1, avisos_lineas = $2 WHERE id = $3', [embudos, avisos, id]);
  // Lo que atendía en un embudo que ya no ve sigue a su nombre: hay que pasárselo a otro.
  const [{ n }] = await q(
    `SELECT count(*)::int AS n FROM hestia.leads l
      WHERE l.asignado_a = $1 AND l.vigente AND l.etapa NOT IN ('ganado', 'perdido') AND NOT ${sqlVe(2)}`,
    [id, embudos]
  );
  revalidatePath('/admin/usuarios');
  return {
    ok: 'Guardado.',
    aviso: n ? `Tiene ${n} ${n === 1 ? 'contacto asignado' : 'contactos asignados'} que ya no ve. ${n === 1 ? 'Reasignalo' : 'Reasignalos'} desde el Embudo.` : null,
  };
}

export async function alternarUsuario(formData) {
  const admin = await requireAdmin();
  const id = Number(formData.get('id'));
  if (!Number.isInteger(id) || id === admin.id) return; // no te podes desactivar a vos mismo
  await q('UPDATE hestia.usuarios SET activo = NOT activo WHERE id = $1', [id]);
  revalidatePath('/admin/usuarios');
}

export async function cambiarPassword(prev, formData) {
  await requireAdmin();
  const id = Number(formData.get('id'));
  const password = typeof formData.get('password') === 'string' ? formData.get('password') : '';
  if (!Number.isInteger(id)) return { error: 'Usuario inválido.' };
  if (password.length < 10) return { error: 'Mínimo 10 caracteres.' };
  const hash = await bcrypt.hash(password, 12);
  await q('UPDATE hestia.usuarios SET password_hash = $1, password_changed_at = now() WHERE id = $2', [hash, id]);
  return { ok: 'Contraseña actualizada.' };
}

// ---------- Recuperacion de contraseña (publico) ----------

const RESET_TTL_MIN = 60;
const sha256 = (s) => createHash('sha256').update(s).digest('hex');

// Siempre responde lo mismo, exista o no el email, para no revelar quien tiene cuenta.
export async function solicitarRecuperacion(prev, formData) {
  const email = str(formData.get('email')).toLowerCase();
  const respuesta = { ok: 'Si el email corresponde a una cuenta activa, te enviamos un link para elegir una nueva contraseña. Revisá también la carpeta de spam.' };
  if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return { error: 'Ingresá un email válido.', email };

  const h = await headers();
  const ip = ipCliente(h);
  const key = `rec|${ip}`;
  const keyMail = `rec|${email}`;
  if (isBlocked(key) || isBlocked(keyMail)) {
    return { error: 'Demasiados pedidos. Esperá unos minutos y probá de nuevo.', email };
  }
  registerFailure(key);
  registerFailure(keyMail);

  const base = (process.env.APP_URL || '').replace(/\/+$/, '');
  if (!base) {
    console.error('[panel] Falta APP_URL: no se puede armar el link de recuperacion.');
    return respuesta;
  }

  const rows = await q('SELECT id, nombre FROM hestia.usuarios WHERE lower(email) = $1 AND activo = true LIMIT 1', [email]);
  const user = rows[0];
  if (user) {
    const token = randomBytes(32).toString('base64url');
    await q('UPDATE hestia.password_resets SET used_at = now() WHERE usuario_id = $1 AND used_at IS NULL', [user.id]);
    await q(
      `INSERT INTO hestia.password_resets (usuario_id, token_hash, expires_at)
       VALUES ($1, $2, now() + ($3 || ' minutes')::interval)`,
      [user.id, sha256(token), String(RESET_TTL_MIN)]
    );
    // Sin esperar el envio, para que la respuesta tarde igual exista o no la cuenta.
    enviarMail({ to: email, ...mailRecuperacion({ nombre: user.nombre, url: `${base}/restablecer/${token}` }) })
      .catch((err) => console.error('[panel] No se pudo enviar el mail de recuperacion:', err.message));
  }
  return respuesta;
}

export async function restablecerPassword(prev, formData) {
  const token = str(formData.get('token'));
  const nueva = typeof formData.get('nueva') === 'string' ? formData.get('nueva') : '';
  const repetir = typeof formData.get('repetir') === 'string' ? formData.get('repetir') : '';
  if (nueva.length < 10) return { error: 'La contraseña debe tener al menos 10 caracteres.' };
  if (nueva !== repetir) return { error: 'La contraseña y su repetición no coinciden.' };

  // Consume el token de forma atomica: dos pedidos a la vez no pueden usarlo ambos.
  const used = await q(
    `UPDATE hestia.password_resets pr SET used_at = now()
       FROM hestia.usuarios u
      WHERE pr.token_hash = $1 AND pr.used_at IS NULL AND pr.expires_at > now()
        AND u.id = pr.usuario_id AND u.activo = true
      RETURNING pr.usuario_id`,
    [sha256(token)]
  );
  if (used.length === 0) return { error: 'El link venció o ya fue usado. Pedí uno nuevo.', vencido: true };

  const hash = await bcrypt.hash(nueva, 12);
  await q('UPDATE hestia.usuarios SET password_hash = $1, password_changed_at = now() WHERE id = $2', [hash, used[0].usuario_id]);
  await q('UPDATE hestia.password_resets SET used_at = now() WHERE usuario_id = $1 AND used_at IS NULL', [used[0].usuario_id]);
  redirect('/login?restablecida=1');
}

// El propio usuario cambia su contraseña. Exige la actual.
export async function cambiarMiPassword(prev, formData) {
  const user = await requireUser();
  const actual = typeof formData.get('actual') === 'string' ? formData.get('actual') : '';
  const nueva = typeof formData.get('nueva') === 'string' ? formData.get('nueva') : '';
  const repetir = typeof formData.get('repetir') === 'string' ? formData.get('repetir') : '';

  const key = `pw|${user.id}`;
  if (isBlocked(key)) return { error: 'Demasiados intentos. Esperá unos minutos y probá de nuevo.' };
  if (!actual || !nueva) return { error: 'Completá todos los campos.' };
  if (nueva.length < 10) return { error: 'La nueva contraseña debe tener al menos 10 caracteres.' };
  if (nueva !== repetir) return { error: 'La nueva contraseña y su repetición no coinciden.' };
  if (nueva === actual) return { error: 'La nueva contraseña tiene que ser distinta de la actual.' };

  const rows = await q('SELECT password_hash FROM hestia.usuarios WHERE id = $1', [user.id]);
  const ok = rows[0] ? await bcrypt.compare(actual, rows[0].password_hash) : false;
  if (!ok) {
    registerFailure(key);
    return { error: 'La contraseña actual no es correcta.' };
  }

  clearFailures(key);
  const hash = await bcrypt.hash(nueva, 12);
  // Cierra las sesiones abiertas en otros dispositivos y renueva la de este.
  await q('UPDATE hestia.usuarios SET password_hash = $1, password_changed_at = now() WHERE id = $2', [hash, user.id]);
  await createSession(user.id, user.metodo);
  return { ok: 'Contraseña actualizada. Se cerraron las sesiones abiertas en otros dispositivos.' };
}

// ---------- Verificacion en dos pasos: alta y gestion ----------

const sinEspacios = (v) => str(v).replace(/\s+/g, '');

async function guardarCodigosRespaldo(userId) {
  const codigos = generarCodigosRespaldo();
  await q('DELETE FROM hestia.usuario_backup_codes WHERE usuario_id = $1', [userId]);
  for (const c of codigos) {
    await q('INSERT INTO hestia.usuario_backup_codes (usuario_id, code_hash) VALUES ($1, $2)', [userId, hashRespaldo(c)]);
  }
  return codigos;
}

// Valida el codigo TOTP del propio usuario (para confirmar el alta o autorizar cambios).
async function codigoPropioValido(userId, codigo) {
  const rows = await q('SELECT totp_secret, totp_last_step FROM hestia.usuarios WHERE id = $1 AND totp_secret IS NOT NULL', [userId]);
  if (!rows[0]) return null;
  const paso = verificarCodigo(descifrar(rows[0].totp_secret), codigo, rows[0].totp_last_step);
  if (paso == null) return null;
  const r = await q(
    'UPDATE hestia.usuarios SET totp_last_step = $1 WHERE id = $2 AND (totp_last_step IS NULL OR totp_last_step < $1) RETURNING id',
    [paso, userId]
  );
  return r.length ? paso : null;
}

// Paso 1 del alta: genera un secreto nuevo (todavia sin activar) y devuelve el QR.
export async function iniciar2FA() {
  const user = await requireUser();
  if (user.totp_enabled) return { error: 'La verificación en dos pasos ya está activa.' };
  const secreto = nuevoSecreto();
  await q('UPDATE hestia.usuarios SET totp_secret = $1, totp_enabled = false, totp_last_step = NULL WHERE id = $2', [cifrar(secreto), user.id]);
  const qr = await QRCode.toDataURL(uriOtpauth({ secreto, email: user.email }), { margin: 1, width: 220 });
  return { qr, secreto };
}

// Paso 2 del alta: con un codigo valido se activa y se entregan los codigos de respaldo (una sola vez).
export async function confirmar2FA(prev, formData) {
  const user = await requireUser();
  if (user.totp_enabled) return { error: 'Ya está activa.' };
  const key = `mfa|${user.id}`;
  if (isBlocked(key)) return { error: 'Demasiados intentos. Esperá unos minutos y probá de nuevo.', ...prev };
  const paso = await codigoPropioValido(user.id, sinEspacios(formData.get('codigo')));
  if (paso == null) {
    registerFailure(key);
    return { error: 'El código no es correcto. Revisá que la hora del celular sea automática.', qr: prev?.qr, secreto: prev?.secreto };
  }
  clearFailures(key);
  await q('UPDATE hestia.usuarios SET totp_enabled = true WHERE id = $1', [user.id]);
  return { codigos: await guardarCodigosRespaldo(user.id) };
}

export async function regenerarCodigos2FA(prev, formData) {
  const user = await requireUser();
  if (!user.totp_enabled) return { error: 'La verificación en dos pasos no está activa.' };
  const key = `mfa|${user.id}`;
  if (isBlocked(key)) return { error: 'Demasiados intentos. Esperá unos minutos y probá de nuevo.' };
  if ((await codigoPropioValido(user.id, sinEspacios(formData.get('codigo')))) == null) {
    registerFailure(key);
    return { error: 'El código no es correcto.' };
  }
  clearFailures(key);
  return { codigos: await guardarCodigosRespaldo(user.id) };
}

// Desactivar: pide la contraseña. Los administradores no pueden (salvo que se apague la exigencia).
export async function desactivar2FA(prev, formData) {
  const user = await requireUser();
  if (exige2fa(user)) return { error: 'Tu usuario tiene que mantener la verificación en dos pasos.' };
  const key = `mfa|${user.id}`;
  if (isBlocked(key)) return { error: 'Demasiados intentos. Esperá unos minutos y probá de nuevo.' };
  const password = typeof formData.get('password') === 'string' ? formData.get('password') : '';
  const rows = await q('SELECT password_hash FROM hestia.usuarios WHERE id = $1', [user.id]);
  const ok = rows[0] ? await bcrypt.compare(password, rows[0].password_hash) : false;
  if (!ok) {
    registerFailure(key);
    return { error: 'La contraseña no es correcta.' };
  }
  clearFailures(key);
  await q('UPDATE hestia.usuarios SET totp_enabled = false, totp_secret = NULL, totp_last_step = NULL WHERE id = $1', [user.id]);
  await q('DELETE FROM hestia.usuario_backup_codes WHERE usuario_id = $1', [user.id]);
  revalidatePath('/cuenta');
  return { ok: 'Verificación en dos pasos desactivada.' };
}

// Un administrador resetea el segundo factor de otro usuario (perdio el celular y los codigos).
export async function resetear2FA(formData) {
  await requireAdmin();
  const id = Number(formData.get('id'));
  if (!Number.isInteger(id)) return;
  await q('UPDATE hestia.usuarios SET totp_enabled = false, totp_secret = NULL, totp_last_step = NULL WHERE id = $1', [id]);
  await q('DELETE FROM hestia.usuario_backup_codes WHERE usuario_id = $1', [id]);
  revalidatePath('/admin/usuarios');
}

// ---------- Tutorial ----------

export async function marcarTutorialVisto() {
  const user = await requireUser();
  await q('UPDATE hestia.usuarios SET tutorial_visto_en = now() WHERE id = $1 AND tutorial_visto_en IS NULL', [user.id]);
}

// ---------- Pausa de emergencia (frena a los dos agentes) ----------

async function setPausaGlobal(valor) {
  const user = await requireAdmin();
  await q(
    `INSERT INTO hestia.config (clave, valor, actualizado_por, actualizado_en)
     VALUES ('pausa_global', $1, $2, now())
     ON CONFLICT (clave) DO UPDATE
       SET valor = EXCLUDED.valor, actualizado_por = EXCLUDED.actualizado_por, actualizado_en = now()`,
    [valor, user.nombre || user.email]
  );
  revalidatePath('/', 'layout');
}

export async function pausarTodo() {
  await setPausaGlobal('true');
}

export async function reanudarTodo() {
  await setPausaGlobal('false');
}

// ---------- Onboarding publico (sin sesion: el link es la credencial) ----------
