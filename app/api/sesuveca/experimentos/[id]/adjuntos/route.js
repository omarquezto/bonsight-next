import { requireCapability } from '@/lib/sesuveca/auth/guards';
import { listAdjuntosDeExperimento } from '@/lib/sesuveca/db/adjuntos';

// La cola de revisión: qué archivos entraron y cuáles esperan que alguien
// decida si su contenido pasa al conocimiento del negocio.

export async function GET(req, { params }) {
  const gate = await requireCapability('registro:ver_todos');
  if (gate.response) return gate.response;

  const { id } = await params;
  const { searchParams } = new URL(req.url);
  const estado = searchParams.get('estado');

  const adjuntos = await listAdjuntosDeExperimento({
    experimentoId: id,
    estado: estado === 'todos' ? null : (estado ?? 'pendiente'),
    limit: searchParams.get('limit'),
  });

  return Response.json({ adjuntos });
}
