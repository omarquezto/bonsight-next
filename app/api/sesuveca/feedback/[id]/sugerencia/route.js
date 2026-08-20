import { requireCapability } from '@/lib/sesuveca/auth/guards';
import {
  getFeedback, aceptarSugerencia, descartarSugerencia,
} from '@/lib/sesuveca/db/feedback';

/**
 * Resolver la sugerencia del modelo sobre un feedback.
 *
 * `aceptada` crea la ejecución que proponía; `descartada` la archiva. Lo que el
 * modelo detectó nunca se aplica solo — acá es donde una persona decide.
 */

export async function POST(req, { params }) {
  const gate = await requireCapability('feedback:resolver');
  if (gate.response) return gate.response;

  const { id } = await params;

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Body inválido.' }, { status: 400 });
  }

  // Se lee con el usuario de la sesión: si el feedback es privado y no le
  // corresponde, `getFeedback` no lo devuelve y esto corta acá.
  const feedback = await getFeedback({ id, usuarioId: gate.session.userId });
  if (!feedback) {
    return Response.json({ error: 'Feedback no encontrado.' }, { status: 404 });
  }

  if (body?.estado === 'descartada') {
    const r = await descartarSugerencia(id);
    if (!r) {
      return Response.json({ error: 'Esta sugerencia ya se resolvió.' }, { status: 409 });
    }
    return Response.json({ feedback: r });
  }

  if (body?.estado !== 'aceptada') {
    return Response.json({ error: 'Estado inválido.' }, { status: 400 });
  }

  if (!feedback.sugerencia?.pruebaId) {
    return Response.json(
      { error: 'Este feedback no tiene una sugerencia que convertir.' },
      { status: 400 },
    );
  }

  try {
    const ejecucion = await aceptarSugerencia({
      feedbackId: id,
      pruebaId: feedback.sugerencia.pruebaId,
      // Las condiciones se pueden ajustar antes de aceptar: lo que propuso el
      // modelo es un borrador, no una orden.
      condiciones: body?.condiciones ?? feedback.sugerencia.condiciones ?? {},
      creadoPor: gate.session.userId,
    });

    return Response.json({ ejecucion }, { status: 201 });
  } catch (err) {
    const esConflicto = /ya se resolvió|no existe/i.test(err.message ?? '');
    if (!esConflicto) console.error('[sesuveca/feedback] sugerencia:', err);
    return Response.json(
      { error: esConflicto ? err.message : 'No se pudo convertir en ejecución.' },
      { status: esConflicto ? 409 : 500 },
    );
  }
}
