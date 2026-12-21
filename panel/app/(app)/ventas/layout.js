// Ventas usa la línea visual de agentehestia.com (Inter, paleta del sitio): ver .vt en globals.css.
const FUENTE = 'https://fonts.googleapis.com/css2?family=Inter:wght@400;500;600;700&display=swap';

export default function VentasLayout({ children }) {
  return (
    <div className="vt">
      <link rel="stylesheet" href={FUENTE} precedence="default" />
      {children}
    </div>
  );
}
