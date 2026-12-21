const TZ = 'America/Argentina/Buenos_Aires';

// Reloj de 24 h empezando en 00, no en 24. Hay runtimes donde `hour12: false` resuelve
// al ciclo h24 y la medianoche sale como "24:19" en vez de "00:19"; `hourCycle` lo fija.
// No se pueden pasar los dos: si esta `hour12`, gana el y `hourCycle` se ignora.
const H23 = { hourCycle: 'h23' };

export function fmtFecha(d) {
  if (!d) return '—';
  return new Intl.DateTimeFormat('es-AR', {
    timeZone: TZ,
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    ...H23,
  }).format(new Date(d));
}

export function fmtHora(d) {
  if (!d) return '';
  return new Intl.DateTimeFormat('es-AR', {
    timeZone: TZ,
    hour: '2-digit',
    minute: '2-digit',
    ...H23,
  }).format(new Date(d));
}

export function fmtDia(d) {
  return new Intl.DateTimeFormat('es-AR', {
    timeZone: TZ,
    weekday: 'long',
    day: 'numeric',
    month: 'long',
  }).format(new Date(d));
}

export function diaKey(d) {
  return new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(new Date(d));
}

export function fmtMs(ms) {
  if (ms == null || Number.isNaN(Number(ms))) return '—';
  const n = Number(ms);
  return n >= 1000 ? `${(n / 1000).toFixed(1)} s` : `${Math.round(n)} ms`;
}

export function fmtTel(t) {
  return t || '—';
}

// Duración legible a partir de segundos: "45 s", "12 min", "1 h 20 min", "2 d 3 h".
export function fmtDuracion(seg) {
  if (seg == null || Number.isNaN(Number(seg))) return '—';
  const s = Math.round(Number(seg));
  if (s < 60) return `${s} s`;
  const m = Math.round(s / 60);
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return m % 60 ? `${h} h ${m % 60} min` : `${h} h`;
  const d = Math.floor(h / 24);
  return h % 24 ? `${d} d ${h % 24} h` : `${d} d`;
}

// Semaforo del tiempo hasta el clic del asesor: hasta 15 min bien, hasta 1 h atencion, mas de 1 h mal.
export function tonoClic(seg) {
  if (seg == null || Number.isNaN(Number(seg))) return '';
  const n = Number(seg);
  return n <= 900 ? 'tono-ok' : n <= 3600 ? 'tono-warn' : 'tono-bad';
}

// ---- Propiedades mostradas en un aviso ----
// La columna `avisos.propiedades` la escribe n8n y su formato puede variar (JSON con objetos,
// lista de textos o IDs, o texto suelto). Se normaliza a [{ titulo, precio, url }] sin romper
// si viene en otro formato. Solo se aceptan links http(s).
const pick = (o, keys) => {
  for (const k of keys) {
    const v = o?.[k];
    if (v != null && v !== '' && typeof v !== 'object') return String(v);
  }
  return '';
};
const urlSegura = (u) => (/^https?:\/\//i.test(u || '') ? u : '');

function itemAProp(it) {
  if (it == null || it === '') return null;
  if (typeof it === 'number') return { id: String(it), titulo: `Propiedad ${it}`, precio: '', url: '' };
  if (typeof it === 'string') {
    const t = it.trim();
    if (!t) return null;
    if (/^\d+$/.test(t)) return { id: t, titulo: `Propiedad ${t}`, precio: '', url: '' };
    return /^https?:\/\//i.test(t)
      ? { titulo: 'Ver ficha', precio: '', url: t }
      : { titulo: t, precio: '', url: '' };
  }
  if (typeof it === 'object') {
    const titulo =
      pick(it, ['titulo', 'title', 'publication_title', 'nombre', 'name', 'display_name', 'fake_address', 'address', 'direccion']) ||
      pick(it, ['reference_code', 'codigo', 'ref', 'id']) ||
      '';
    const precio = pick(it, ['precio', 'price', 'precio_texto', 'formatted_price']);
    const url = urlSegura(pick(it, ['url', 'public_url', 'link', 'enlace']));
    if (!titulo && !precio && !url) return null;
    return { titulo: titulo || 'Propiedad', precio, url };
  }
  return null;
}

function valorAProps(v) {
  if (v == null || v === '') return [];
  if (typeof v === 'string') {
    const t = v.trim();
    if (!t) return [];
    if (t.startsWith('[') || t.startsWith('{')) {
      try { return valorAProps(JSON.parse(t)); } catch { /* texto que parece JSON pero no lo es */ }
    }
    // Lista de IDs de Tokko ("5377450,5378157"): una propiedad por ID. Las comas en
    // textos con otro contenido (direcciones) no se separan.
    return t.split(/\r?\n|;/).flatMap((x) => {
      const partes = /^[\d\s,]+$/.test(x) ? x.split(',') : [x];
      return partes.flatMap((y) => { const p = itemAProp(y); return p ? [p] : []; });
    });
  }
  if (Array.isArray(v)) return v.flatMap((x) => (typeof x === 'object' && x !== null && !Array.isArray(x) ? [itemAProp(x)].filter(Boolean) : valorAProps(x)));
  if (typeof v === 'object') {
    const lista = v.propiedades ?? v.properties ?? v.items;
    if (Array.isArray(lista)) return valorAProps(lista);
    const p = itemAProp(v);
    return p ? [p] : [];
  }
  const p = itemAProp(v);
  return p ? [p] : [];
}

// Une las propiedades de todos los avisos de una conversacion, sin repetir.
export function propiedadesDeAvisos(avisos) {
  const vistos = new Set();
  const out = [];
  for (const a of avisos || []) {
    for (const p of valorAProps(a.propiedades)) {
      const clave = (p.url || p.titulo).toLowerCase();
      if (vistos.has(clave)) continue;
      vistos.add(clave);
      out.push(p);
    }
  }
  return out;
}

// ---- Nivel de interes de un lead (alto / medio / bajo) ----
// alto  = fue derivado a un asesor; medio = dio operacion, tipo de propiedad o zona; bajo = el resto.
export const NIVELES_INTERES = {
  alto: { label: 'Interés alto', motivo: 'Fue derivado a un asesor.' },
  medio: { label: 'Interés medio', motivo: 'Dio operación, tipo de propiedad o zona.' },
  bajo: { label: 'Interés bajo', motivo: 'Todavía no dio criterios de búsqueda.' },
};
export function nivelInteres({ derivada, criterios }) {
  return derivada ? 'alto' : criterios ? 'medio' : 'bajo';
}
