// Signo de pregunta que explica lo que tiene al lado. No necesita JavaScript propio: el
// texto va en data-ayuda y lo muestra GloboAyuda. Cualquier elemento puede llevar
// data-ayuda; el signo hace falta donde también se usa el celular, que no tiene cursor.
export default function Ayuda({ tema, texto }) {
  return (
    <button type="button" className="ayuda-q" aria-label={`Qué es ${tema}`} data-ayuda={texto}>?</button>
  );
}
