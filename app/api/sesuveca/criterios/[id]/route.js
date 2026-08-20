import { requireCapability } from '@/lib/sesuveca/auth/guards';
import { borrarCriterio } from '@/lib/sesuveca/db/criterios';

export async function DELETE(req, { params }) {
  const gate = await requireCapability('criterio:gestionar');
  if (gate.response) return gate.response;

  const { id } = await params;

  try {
    await borrarCriterio(id);
    return Response.json({ ok: true });
  } catch (err) {
    console.error('[sesuveca/criterios] DELETE:', err);
    return Response.json({ error: 'No se pudo borrar el criterio.' }, { status: 500 });
  }
}
