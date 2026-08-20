import { after } from 'next/server';
import { requireCapability } from '@/lib/sesuveca/auth/guards';
import { listFeedback, crearFeedback, marcarTodoLeido } from '@/lib/sesuveca/db/feedback';
import { listPruebas } from '@/lib/sesuveca/db/pruebas';
import { analizarFeedback } from '@/lib/sesuveca/knowledge/analizarFeedback';
import { trackUsage } from '@/lib/kai/usage';

// El análisis del comentario es una llamada al modelo antes de responder.
export const maxDuration = 60;

export async function GET(req, { params }) {
  const gate = await requireCapability('feedback:ver');
  if (gate.response) return gate.response;

  const { id } = await params;
  const { searchParams } = new URL(req.url);

  const feedback = await listFeedback({
    experimentoId: id,
    // El filtro de privacidad se aplica con el usuario de la SESIÓN, nunca con
    // uno que venga por query: si no, cualquiera leería los privados de otro.
    usuarioId: gate.session.userId,
  });

  // Abrir la sección cuenta como leerla. Se hace después de responder para no
  // demorar la carga con una escritura que al lector no le cambia nada.
  if (searchParams.get('marcarLeido') === '1') {
    after(() => marcarTodoLeido({
      experimentoId: id,
      usuarioId: gate.session.userId,
    }).catch(() => { /* no puede romper la lectura */ }));
  }

  return Response.json({ feedback });
}

export async function POST(req, { params }) {
  const gate = await requireCapability('feedback:crear');
  if (gate.response) return gate.response;

  const { id } = await params;

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Body inválido.' }, { status: 400 });
  }

  const texto = String(body?.texto ?? '').trim();
  if (!texto) {
    return Response.json({ error: 'El feedback necesita un texto.' }, { status: 400 });
  }

  // Se analiza antes de guardar: si el comentario pide una corrida nueva, la
  // sugerencia queda junto al feedback desde el principio.
  const pruebas = await listPruebas({ experimentoId: id });
  const sugerencia = await analizarFeedback({ texto, pruebas });

  if (sugerencia?.usage) {
    after(() => trackUsage({
      tenant: 'sesuveca',
      product: 'kai',
      feature: 'feedback_analisis',
      model: 'claude-haiku-4-5-20251001',
      inputTokens: sugerencia.usage.input,
      outputTokens: sugerencia.usage.output,
    }).catch(() => { /* el tracking no debe romper la respuesta */ }));
  }

  try {
    const feedback = await crearFeedback({
      experimentoId: id,
      autorId: gate.session.userId,
      texto,
      pruebaId: body?.pruebaId || null,
      alcance: body?.alcance ?? 'equipo',
      destinatarioId: body?.destinatarioId || null,
      sugerencia: sugerencia
        ? {
          pruebaId: sugerencia.pruebaId,
          prueba: sugerencia.prueba,
          motivo: sugerencia.motivo,
          condiciones: sugerencia.condiciones,
        }
        : null,
    });

    return Response.json({ feedback }, { status: 201 });
  } catch (err) {
    const esValidacion = /necesita|inválido/i.test(err.message ?? '');
    if (!esValidacion) console.error('[sesuveca/feedback] POST:', err);
    return Response.json(
      { error: esValidacion ? err.message : 'No se pudo guardar el feedback.' },
      { status: esValidacion ? 400 : 500 },
    );
  }
}
