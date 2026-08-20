import { redirect, notFound } from 'next/navigation';
import { getSession } from '@/lib/sesuveca/auth/session';
import { can } from '@/lib/sesuveca/auth/guards';
import { getSeccion } from '@/lib/sesuveca/nav';

/**
 * Guard de sección.
 *
 * El sidebar ya esconde lo que no corresponde, pero esconder un link no protege
 * nada: la ruta sigue siendo accesible escribiéndola. Cada sección chequea su
 * propia capability acá, contra la misma declaración que arma el menú.
 *
 * Devuelve la sesión, que es lo que las páginas necesitan después.
 */
export async function guardSeccion(slug) {
  const session = await getSession();
  if (!session) redirect('/sesuveca/login');

  const seccion = getSeccion(slug);
  if (!seccion) notFound();

  if (!can(session.rol, seccion.capability)) {
    // 404 y no 403 a propósito: que exista una sección que este rol no puede
    // ver no es información que haga falta darle.
    notFound();
  }

  return session;
}
