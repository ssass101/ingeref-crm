import Link from 'next/link';

// Pie con el enlace a la politica de privacidad (Ley 25.326: en lugar visible).
export default function PieLegal() {
  return (
    <footer className="pie-legal">
      <Link href="/privacidad">Política de privacidad</Link>
    </footer>
  );
}
