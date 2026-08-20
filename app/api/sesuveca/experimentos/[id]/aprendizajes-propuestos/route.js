import { requireCapability } from '@/lib/sesuveca/auth/guards';
import { listAprendizajesPropuestos } from '@/lib/sesuveca/db/conversaciones';

/**
 * La cola de aprendizajes propuestos desde las conversaciones.
 *
 * A diferencia de las conversaciones, esto NO se filtra por autor: proponer algo
 * como conocimiento del equipo es justamente sacarlo del chat privado. Se pide
 * `documento:gestionar` porque es la misma capacidad que decide qué entra al
 * conocimiento del negocio por las otras vías.
 */
export async function GET(req, { params }) {
  const gate = await requireCapability('documento:gestionar');
  if (gate.response) return gate.response;

  const { id } = await params;
  const { searchParams } = new URL(req.url);
  const estado = searchParams.get('estado');

  const propuestas = await listAprendizajesPropuestos({
    experimentoId: id,
    estado: estado === 'todos' ? null : (estado ?? 'pendiente'),
  });

  return Response.json({ propuestas });
}
