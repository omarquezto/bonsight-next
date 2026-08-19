import { redirect } from 'next/navigation';
import { getSession } from '@/lib/sesuveca/auth/session';

// Punto de entrada: manda a cada rol a donde tiene que trabajar.
//
// El operador no navega — va directo a registrar (arquitectura §5). Supervisor
// y gestión entran al listado de proyectos.

export default async function SesuvecaHome() {
  const session = await getSession();

  if (!session) redirect('/sesuveca/login');
  if (session.rol === 'operador') redirect('/sesuveca/registro');

  redirect('/sesuveca/proyectos');
}
