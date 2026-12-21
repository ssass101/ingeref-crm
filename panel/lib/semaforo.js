// Semaforo de respuesta (sin dependencias: lo usan el servidor y la pantalla).

const iso = (d) => (d ? new Date(d).toISOString() : null);

// Traduce una fila a lo que muestra la pantalla. color: rojo | amarillo | verde | gris | null.
export function semaforo(f) {
  const base = { desde: iso(f.desde), primerContacto: iso(f.primer_contacto), color: null };
  if (!f.desde) return base;
  if (f.resp_panel) return { ...base, color: 'verde', estado: 'respondido', ts: iso(f.resp_panel), demora: +new Date(f.resp_panel) - +new Date(f.desde) };
  if (f.resp_link) return { ...base, color: 'amarillo', estado: 'abierto', ts: iso(f.resp_link), demora: +new Date(f.resp_link) - +new Date(f.desde) };
  if (f.avisado) return { ...base, color: 'rojo', estado: 'avisado', ts: iso(f.avisado) };
  return { ...base, color: 'gris', estado: 'esperando', ts: iso(f.desde) };
}

// Texto corto del semaforo (lo usan el mail, la bandeja, el tablero y contactos).
export function textoSemaforo(s, ahora = Date.now()) {
  if (!s?.color) return '';
  const hace = (t) => dur(ahora - +new Date(t));
  if (s.estado === 'respondido') return `Respondido en ${dur(s.demora)}`;
  if (s.estado === 'abierto') return `Abierto hace ${hace(s.ts)}, sin respuesta en el panel`;
  if (s.estado === 'avisado') return `Avisado hace ${hace(s.ts)}, sin abrir`;
  return `Esperando hace ${hace(s.ts)}`;
}
export function dur(ms) {
  const m = Math.max(0, Math.round(ms / 60000));
  if (m < 60) return `${m} min`;
  const h = Math.floor(m / 60);
  if (h < 24) return `${h} h${m % 60 ? ` ${m % 60} min` : ''}`;
  const d = Math.floor(h / 24);
  return `${d} ${d === 1 ? 'día' : 'días'}`;
}
