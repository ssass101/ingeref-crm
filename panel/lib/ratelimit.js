// Limitador simple en memoria para el login (suficiente para una sola instancia).
const g = globalThis;
const store = g.__loginAttempts ?? (g.__loginAttempts = new Map());

const WINDOW_MS = 15 * 60 * 1000;
const MAX_ATTEMPTS = 6;

export function isBlocked(key, max = MAX_ATTEMPTS) {
  const now = Date.now();
  const entry = store.get(key);
  if (!entry) return false;
  if (now - entry.first > WINDOW_MS) {
    store.delete(key);
    return false;
  }
  return entry.count >= max;
}

export function registerFailure(key) {
  const now = Date.now();
  const entry = store.get(key);
  if (!entry || now - entry.first > WINDOW_MS) {
    store.set(key, { count: 1, first: now });
  } else {
    entry.count += 1;
  }
}

export function clearFailures(key) {
  store.delete(key);
}

// IP del visitante. En Railway el proxy de entrada reescribe X-Forwarded-For con la IP
// real (lo que mande el visitante en ese encabezado no llega), asi que se toma el primer
// valor. X-Real-IP no se usa: en algunas rutas trae la IP del CDN y no la del visitante.
export function ipCliente(h) {
  return (h.get('x-forwarded-for') || '').split(',')[0].trim() || 'ip';
}
