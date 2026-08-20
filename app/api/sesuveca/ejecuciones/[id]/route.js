import { requireCapability } from '@/lib/sesuveca/auth/guards';
import { getEjecucion, actualizarEjecucion } from '@/lib/sesuveca/db/ejecuciones';
import { evaluarEjecucion } from '@/lib/sesuveca/db/criterios';
import { listRegistros } from '@/lib/sesuveca/db/registros';

// Detalle de una ejecución: sus condiciones, sus aportes y qué criterios cumple.
//
// El cumplimiento viene CALCULADO (evaluarEjecucion), no interpretado: es lo
// que permite decir "la ejecución #4 cumple el criterio de éxito" sin pasar por
// el modelo.

export async function GET(req, { params }) {
  const gate = await requireCapability('ejecucion:ver');
  if (gate.response) return gate.response;

  const { id } = await params;

  const ejecucion = await getEjecucion(id);
  if (!ejecucion) {
    return Response.json({ error: 'Ejecución no encontrada.' }, { status: 404 });
  }

  const [registros, criterios] = await Promise.all([
    listRegistros({ experimentoId: ejecucion.experimento_id, ejecucionId: id }),
    evaluarEjecucion(id),
  ]);

  return Response.json({ ejecucion, registros, criterios });
}

export async function PATCH(req, { params }) {
  const gate = await requireCapability('ejecucion:gestionar');
  if (gate.response) return gate.response;

  const { id } = await params;

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Body inválido.' }, { status: 400 });
  }

  try {
    const ejecucion = await actualizarEjecucion(id, {
      condiciones: body?.condiciones,
      estado: body?.estado,
      resumen: body?.resumen,
    });
    if (!ejecucion) {
      return Response.json({ error: 'Ejecución no encontrada.' }, { status: 404 });
    }
    return Response.json({ ejecucion });
  } catch (err) {
    const esValidacion = /inválido/i.test(err.message ?? '');
    if (!esValidacion) console.error('[sesuveca/ejecuciones] PATCH:', err);
    return Response.json(
      { error: esValidacion ? err.message : 'No se pudo actualizar la ejecución.' },
      { status: esValidacion ? 400 : 500 },
    );
  }
}
