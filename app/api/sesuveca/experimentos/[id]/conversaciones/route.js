import { requireCapability } from '@/lib/sesuveca/auth/guards';
import { listConversaciones, crearConversacion } from '@/lib/sesuveca/db/conversaciones';

/**
 * Las conversaciones de QUIEN PREGUNTA. Nunca las de otro.
 *
 * El autor sale de la sesión y no del query string. Aria hace lo contrario —su
 * `owner` viaja en la URL y su propio código aclara que "no es un mecanismo de
 * auth real"— y ahí basta cambiar un parámetro para leer lo ajeno.
 */

export async function GET(req, { params }) {
  const gate = await requireCapability('agente:usar');
  if (gate.response) return gate.response;

  const { id } = await params;

  const conversaciones = await listConversaciones({
    experimentoId: id,
    autorId: gate.session.userId,
  });

  return Response.json({ conversaciones });
}

export async function POST(req, { params }) {
  const gate = await requireCapability('agente:usar');
  if (gate.response) return gate.response;

  const { id } = await params;

  const conversacion = await crearConversacion({
    experimentoId: id,
    autorId: gate.session.userId,
  });

  return Response.json({ conversacion }, { status: 201 });
}
