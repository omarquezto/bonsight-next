import { redirect } from 'next/navigation';
import { getSession } from '@/lib/sesuveca/auth/session';
import { listExperimentos } from '@/lib/sesuveca/db/experimentos';
import { listTareasDeOperador } from '@/lib/sesuveca/db/tareas';
import { listRegistrosDeOperador } from '@/lib/sesuveca/db/registros';
import RegistroForm from './RegistroForm';

// Pantalla de captura del operador. Sin navegación: entra, registra, sale
// (arquitectura §5).

export const dynamic = 'force-dynamic';

export default async function RegistroPage() {
  const session = await getSession();
  if (!session) redirect('/sesuveca/ingresar');

  const [experimentos, tareas, recientes] = await Promise.all([
    listExperimentos({ estado: 'activo' }),
    listTareasDeOperador(session.userId),
    listRegistrosDeOperador(session.userId, 5),
  ]);

  return (
    <RegistroForm
      usuario={{ id: session.userId, nombre: session.nombre }}
      experimentos={experimentos}
      tareas={tareas}
      recientes={recientes}
    />
  );
}
