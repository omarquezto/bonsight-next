import { requireCapability } from '@/lib/sesuveca/auth/guards';
import { getConversacion, borrarConversacion } from '@/lib/sesuveca/db/conversaciones';

export async function GET(req, { params }) {
  const gate = await requireCapability('agente:usar');
  if (gate.response) return gate.response;

  const { id } = await params;

  const conversacion = await getConversacion({ id, autorId: gate.session.userId });
  if (!conversacion) {
    // 404 y no 403: que exista una conversación de otra persona no es
    // información que haga falta confirmar.
    return Response.json({ error: 'Conversación no encontrada.' }, { status: 404 });
  }

  return Response.json({ conversacion });
}

export async function DELETE(req, { params }) {
  const gate = await requireCapability('agente:usar');
  if (gate.response) return gate.response;

  const { id } = await params;

  const borrada = await borrarConversacion({ id, autorId: gate.session.userId });
  if (!borrada) {
    return Response.json({ error: 'Conversación no encontrada.' }, { status: 404 });
  }

  // Los aprendizajes ya propuestos NO se borran: la FK es ON DELETE SET NULL.
  // Una vez que algo se propuso al equipo dejó de ser de quien lo propuso, y
  // borrar la conversación no debería sacarlo de la cola del supervisor.
  return Response.json({ ok: true });
}
