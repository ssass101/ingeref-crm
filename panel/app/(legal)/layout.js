import Link from 'next/link';
import PieLegal from '../PieLegal';

// Las paginas legales son publicas: no pasan por requireUser ni por el layout del panel.
// A diferencia del resto del sitio, si se indexan: tienen que poder encontrarse y citarse.
export const metadata = { robots: { index: true, follow: true } };

export default function LegalLayout({ children }) {
  return (
    <div className="legal-wrap">
      <header className="legal-top">
        <Link href="/" className="brand"><span>Ingeref</span></Link>
      </header>
      <main className="legal">{children}</main>
      <PieLegal />
    </div>
  );
}
