// Verificacion en dos pasos (TOTP, RFC 6238) con solo node:crypto. Compatible con
// Google Authenticator, Microsoft Authenticator, 1Password, Authy, etc.
import { createHmac, createHash, createCipheriv, createDecipheriv, randomBytes, timingSafeEqual } from 'node:crypto';

const B32 = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';
const PASO = 30;       // segundos por codigo
const DIGITOS = 6;
const VENTANA = 1;     // tolera un paso antes/despues por diferencia de reloj

function base32Encode(buf) {
  let bits = 0, valor = 0, out = '';
  for (const b of buf) {
    valor = (valor << 8) | b;
    bits += 8;
    while (bits >= 5) { out += B32[(valor >>> (bits - 5)) & 31]; bits -= 5; }
  }
  if (bits > 0) out += B32[(valor << (5 - bits)) & 31];
  return out;
}
function base32Decode(s) {
  let bits = 0, valor = 0;
  const out = [];
  for (const ch of s.replace(/=+$/, '').toUpperCase()) {
    const i = B32.indexOf(ch);
    if (i < 0) continue;
    valor = (valor << 5) | i;
    bits += 5;
    if (bits >= 8) { out.push((valor >>> (bits - 8)) & 255); bits -= 8; }
  }
  return Buffer.from(out);
}

export function nuevoSecreto() {
  return base32Encode(randomBytes(20));
}

export function codigoEn(secreto, paso) {
  const c = Buffer.alloc(8);
  c.writeBigUInt64BE(BigInt(paso));
  const h = createHmac('sha1', base32Decode(secreto)).update(c).digest();
  const o = h[h.length - 1] & 15;
  const n = ((h[o] & 127) << 24) | (h[o + 1] << 16) | (h[o + 2] << 8) | h[o + 3];
  return String(n % 10 ** DIGITOS).padStart(DIGITOS, '0');
}

// Devuelve el paso (numero) en que el codigo es valido, o null. `ultimoPaso` evita reusar
// un codigo ya usado (un mismo codigo no vale dos veces).
export function verificarCodigo(secreto, codigo, ultimoPaso = null, ahora = Date.now()) {
  if (!/^\d{6}$/.test(codigo || '')) return null;
  const actual = Math.floor(ahora / 1000 / PASO);
  for (let d = -VENTANA; d <= VENTANA; d++) {
    const paso = actual + d;
    if (ultimoPaso != null && paso <= Number(ultimoPaso)) continue;
    const esperado = Buffer.from(codigoEn(secreto, paso));
    const recibido = Buffer.from(codigo);
    if (esperado.length === recibido.length && timingSafeEqual(esperado, recibido)) return paso;
  }
  return null;
}

export function uriOtpauth({ secreto, email, emisor = 'Ingeref CRM' }) {
  const etiqueta = encodeURIComponent(`${emisor}:${email}`);
  return `otpauth://totp/${etiqueta}?secret=${secreto}&issuer=${encodeURIComponent(emisor)}&algorithm=SHA1&digits=${DIGITOS}&period=${PASO}`;
}

// ---- Secreto cifrado en reposo (AES-256-GCM). Clave: TOTP_KEY, o SESSION_SECRET si no esta. ----
function clave() {
  const base = process.env.TOTP_KEY || process.env.SESSION_SECRET;
  if (!base || base.length < 32) throw new Error('Falta TOTP_KEY o SESSION_SECRET (mínimo 32 caracteres)');
  return createHash('sha256').update('hestia-totp|' + base).digest();
}
export function cifrar(texto) {
  const iv = randomBytes(12);
  const c = createCipheriv('aes-256-gcm', clave(), iv);
  const ct = Buffer.concat([c.update(texto, 'utf8'), c.final()]);
  return 'v1:' + Buffer.concat([iv, c.getAuthTag(), ct]).toString('base64url');
}
export function descifrar(valor) {
  if (!valor || !valor.startsWith('v1:')) throw new Error('Formato de secreto desconocido');
  const raw = Buffer.from(valor.slice(3), 'base64url');
  const d = createDecipheriv('aes-256-gcm', clave(), raw.subarray(0, 12));
  d.setAuthTag(raw.subarray(12, 28));
  return Buffer.concat([d.update(raw.subarray(28)), d.final()]).toString('utf8');
}

// ---- Codigos de respaldo: 10, de un solo uso, se guarda solo el hash ----
export function generarCodigosRespaldo(n = 10) {
  return Array.from({ length: n }, () => {
    const s = base32Encode(randomBytes(7)).slice(0, 10).toLowerCase();
    return `${s.slice(0, 5)}-${s.slice(5)}`;
  });
}
export const normalizarRespaldo = (s) => String(s || '').toLowerCase().replace(/[^a-z2-7]/g, '');
export const hashRespaldo = (s) => createHash('sha256').update('respaldo|' + normalizarRespaldo(s)).digest('hex');
