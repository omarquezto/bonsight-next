import { requireCapability } from '@/lib/sesuveca/auth/guards';
import { evaluarCriterios, crearCriterio } from '@/lib/sesuveca/db/criterios';

// Criterios de éxito del experimento, con su evaluación.
//
// El GET devuelve el cumplimiento YA CALCULADO sobre los registros: "2 de 3
// criterios" sale de SQL, no del modelo. Un criterio con `cumplido: null` no
// está incumplido — todavía no hay datos para evaluarlo, y esa diferencia
// importa a la hora de decidir.

export async function GET(req, { params }) {
  const gate = await requireCapability('criterio:ver');
  if (gate.response) return gate.response;

  const { id } = await params;

  return Response.json(await evaluarCriterios(id));
}

export async function POST(req, { params }) {
  const gate = await requireCapability('criterio:gestionar');
  if (gate.response) return gate.response;

  const { id } = await params;

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Body inválido.' }, { status: 400 });
  }

  try {
    const criterio = await crearCriterio({
      experimentoId: id,
      descripcion: body?.descripcion,
      pruebaId: body?.pruebaId ?? null,
      campo: body?.campo ?? null,
      operador: body?.operador ?? null,
      umbral: body?.umbral ?? null,
      umbralMax: body?.umbralMax ?? null,
      creadoPor: gate.session.userId,
    });
    return Response.json({ criterio }, { status: 201 });
  } catch (err) {
    // Los errores de forma del criterio son del usuario y su mensaje sirve:
    // dice exactamente qué falta (umbral, operador, descripción).
    const esValidacion = /necesita|inválido/i.test(err.message ?? '');
    if (!esValidacion) console.error('[sesuveca/criterios] POST:', err);
    return Response.json(
      { error: esValidacion ? err.message : 'No se pudo crear el criterio.' },
      { status: esValidacion ? 400 : 500 },
    );
  }
}
