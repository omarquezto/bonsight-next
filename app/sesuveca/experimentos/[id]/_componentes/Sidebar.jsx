'use client';

import Link from 'next/link';
import { usePathname } from 'next/navigation';
import { seccionActiva } from '@/lib/sesuveca/nav';

/**
 * Navegación del espacio de experimento.
 *
 * Las secciones llegan ya filtradas por capability desde el servidor: acá no se
 * decide qué puede ver quién, solo se pinta. Si el filtrado viviera en el
 * cliente, esconder un ítem sería cosmético y la ruta seguiría accesible.
 */

export default function Sidebar({ experimentoId, secciones, contadores = {} }) {
  const pathname = usePathname();
  const activa = seccionActiva(pathname);

  return (
    <nav className="sv-nav" aria-label="Secciones del experimento">
      <ul className="sv-nav-list">
        {secciones.map((s) => {
          const href = `/sesuveca/experimentos/${experimentoId}/${s.slug}`;
          const esActiva = activa === s.slug;
          const n = s.contador ? (contadores[s.contador] ?? 0) : 0;

          return (
            <li key={s.slug}>
              <Link
                className={`sv-nav-item${esActiva ? ' sv-nav-item--activa' : ''}`
                  + `${s.disponible ? '' : ' sv-nav-item--pendiente'}`}
                href={href}
                aria-current={esActiva ? 'page' : undefined}
              >
                {s.label}
                {n > 0 && (
                  <span className="sv-nav-badge" aria-label={`${n} sin leer`}>{n}</span>
                )}
                {!s.disponible && <span className="sv-nav-fase">{s.fase}</span>}
              </Link>
            </li>
          );
        })}
      </ul>
    </nav>
  );
}
