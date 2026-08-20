import { requireSession } from '@/lib/sesuveca/auth/guards';
import { getExperimento } from '@/lib/sesuveca/db/experimentos';
import { listPruebas } from '@/lib/sesuveca/db/pruebas';

// Detalle del experimento + sus pruebas. El template ya no vive acá: cuelga de
// cada prueba, así que la pantalla de captura pide primero la prueba y después
// su formulario (GET /api/sesuveca/pruebas/[id]).

export async function GET(req, { params }) {
  const gate = await requireSession();
  if (gate.response) return gate.response;

  const { id } = await params;

  const experimento = await getExperimento(id);
  if (!experimento) {
    return Response.json({ error: 'Experimento no encontrado.' }, { status: 404 });
  }

  const pruebas = await listPruebas({ experimentoId: id });

  return Response.json({ experimento, pruebas });
}
