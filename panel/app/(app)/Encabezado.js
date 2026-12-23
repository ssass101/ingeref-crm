import Icono from '../Icono';

// Título de cada pantalla: el mismo ícono que tiene en el menú, qué se hace acá y las acciones.
export default function Encabezado({ icono, titulo, acciones, children }) {
  return (
    <header className="enc">
      <span className="enc-icono"><Icono nombre={icono} size={20} /></span>
      <div className="enc-txt">
        <h1>{titulo}</h1>
        <p className="sub">{children}</p>
      </div>
      {acciones && <div className="enc-acciones">{acciones}</div>}
    </header>
  );
}
