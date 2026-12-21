import { textoSemaforo } from '@/lib/semaforo';

// Pastilla del semaforo de respuesta: rojo (avisado, sin abrir), amarillo (abierto el link,
// sin respuesta en el panel), verde (respondido desde el panel), gris (esperando el aviso).
export default function Semaforo({ s, corto = false }) {
  if (!s?.color) return null;
  const texto = textoSemaforo(s);
  const breve = corto
    ? texto.replace(', sin respuesta en el panel', '').replace(', sin abrir', ' · sin abrir')
    : texto;
  return <span className={`sem sem-${s.color}`} title={texto} suppressHydrationWarning><span className="sem-luz" aria-hidden="true" />{breve}</span>;
}
