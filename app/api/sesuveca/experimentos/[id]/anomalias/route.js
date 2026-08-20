import { requireCapability } from '@/lib/sesuveca/auth/guards';
import { contextoDeAnomalias } from '@/lib/sesuveca/db/anomalias';

// Desvíos del experimento (RF-12), para marcarlos en la lista de registros sin
// tener que pasar por el asistente.
//
// Los campos ya no se pasan desde acá: los resuelve `contextoDeAnomalias`
// recorriendo las pruebas, porque cada una tiene su propia línea base.

export async function GET(req, { params }) {
  const gate = await requireCapability('informe:ver');
  if (gate.response) return gate.response;

  const { id } = await params;

  return Response.json(await contextoDeAnomalias({ experimentoId: id }));
}
