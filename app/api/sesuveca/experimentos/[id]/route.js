import { requireSession } from '@/lib/sesuveca/auth/guards';
import { getExperimento, getTemplateVigente } from '@/lib/sesuveca/db/experimentos';

// Detalle del experimento + el template vigente. Es lo que la pantalla de
// captura necesita para dibujar el formulario.

export async function GET(req, { params }) {
  const gate = await requireSession();
  if (gate.response) return gate.response;

  const { id } = await params;

  const experimento = await getExperimento(id);
  if (!experimento) {
    return Response.json({ error: 'Experimento no encontrado.' }, { status: 404 });
  }

  const template = await getTemplateVigente(id);

  return Response.json({ experimento, template });
}
