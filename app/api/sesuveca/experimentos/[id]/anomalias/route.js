import { requireCapability } from '@/lib/sesuveca/auth/guards';
import { getTemplateVigente } from '@/lib/sesuveca/db/experimentos';
import { contextoDeAnomalias } from '@/lib/sesuveca/db/anomalias';

// Desvíos del experimento (RF-12), para marcarlos en la lista de registros sin
// tener que pasar por el asistente.

export async function GET(req, { params }) {
  const gate = await requireCapability('informe:ver');
  if (gate.response) return gate.response;

  const { id } = await params;
  const template = await getTemplateVigente(id);

  const contexto = await contextoDeAnomalias({ experimentoId: id, campos: template.campos });

  return Response.json(contexto);
}
