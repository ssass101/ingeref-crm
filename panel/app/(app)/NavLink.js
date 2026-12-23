'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';

// Enlace del menú con estado "página actual". `match`: prefijos que lo activan;
// `exclude`: prefijos que lo desactivan (para menús que comparten ruta base).
export default function NavLink({ href, match, exclude = [], tour, ayuda, children }) {
  const path = usePathname() || '/';
  const hit = (p) => (p === '/' ? path === '/' : path === p || path.startsWith(p + '/'));
  const activo = (match || [href]).some(hit) && !exclude.some(hit);
  return (
    <Link href={href} className={activo ? 'activo' : undefined} aria-current={activo ? 'page' : undefined} data-tour={tour} data-ayuda={ayuda}>
      {children}
    </Link>
  );
}
