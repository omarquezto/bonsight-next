import { requireSession } from '@/lib/sesuveca/auth/guards';
import { listTareasDeOperador, listTareasDeExperimento } from '@/lib/sesuveca/db/tareas';

// Lectura de tareas. El alta y la asignación son E6.
//
// Sin `experimentoId`, devuelve las del usuario logueado. Un operador solo
// puede pedir las propias — el `asignado_a` sale de la sesión.

export async function GET(req) {
  const gate = await requireSession();
  if (gate.response) return gate.response;

  const { searchParams } = new URL(req.url);
  const experimentoId = searchParams.get('experimentoId');

  if (experimentoId) {
    if (gate.session.rol === 'operador') {
      // El operador ve sus tareas, no las del experimento entero.
      const todas = await listTareasDeOperador(gate.session.userId);
      return Response.json({
        tareas: todas.filter((t) => t.experimento_id === experimentoId),
      });
    }
    return Response.json({ tareas: await listTareasDeExperimento(experimentoId) });
  }

  return Response.json({ tareas: await listTareasDeOperador(gate.session.userId) });
}
