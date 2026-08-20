import { requireCapability } from '@/lib/sesuveca/auth/guards';
import { getAprendizajePropuesto, revisarPropuesta } from '@/lib/sesuveca/db/conversaciones';
import { addAprendizaje } from '@/lib/sesuveca/knowledge/aprendizajes';

/**
 * Aprobar o descartar un aprendizaje propuesto desde una conversación.
 *
 * `sumado` es lo que lo convierte en conocimiento del experimento: recién ahí
 * se escribe con `addAprendizaje` y el asistente puede encontrarlo después con
 * `search_knowledge`.
 *
 * Nada entra solo. Que un modelo haya redactado algo convincente dentro de un
 * chat privado no lo vuelve algo que el equipo deba dar por sabido.
 */
export async function PATCH(req, { params }) {
  const gate = await requireCapability('documento:gestionar');
  if (gate.response) return gate.response;

  const { id } = await params;

  let body = {};
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Body inválido.' }, { status: 400 });
  }

  const propuesta = await getAprendizajePropuesto(id);
  if (!propuesta) {
    return Response.json({ error: 'Propuesta no encontrada.' }, { status: 404 });
  }

  try {
    // Primero se escribe el conocimiento y después se marca. Al revés, si
    // fallara la escritura, la propuesta quedaría como "sumada" sin estarlo y
    // nadie volvería a mirarla.
    if (body?.estado === 'sumado') {
      await addAprendizaje({
        contenido: propuesta.contenido,
        proyectoId: propuesta.proyecto_id ?? null,
        experimentoId: propuesta.experimento_id,
        impacto: propuesta.impacto,
        origen: 'conversación',
      });
    }

    const actualizada = await revisarPropuesta({
      id,
      estado: body?.estado,
      revisadoPor: gate.session.userId,
    });

    if (!actualizada) {
      return Response.json({ error: 'Esta propuesta ya se revisó.' }, { status: 409 });
    }

    return Response.json({ propuesta: actualizada });
  } catch (err) {
    const esValidacion = /inválido/i.test(err.message ?? '');
    if (!esValidacion) console.error('[sesuveca/aprendizajes-propuestos] PATCH:', err);
    return Response.json(
      { error: esValidacion ? err.message : 'No se pudo revisar la propuesta.' },
      { status: esValidacion ? 400 : 500 },
    );
  }
}
