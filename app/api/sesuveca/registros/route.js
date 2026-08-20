import { requireCapability } from '@/lib/sesuveca/auth/guards';
import { crearRegistro, listRegistros } from '@/lib/sesuveca/db/registros';

// POST — cargar un registro. GET — listarlos.
//
// El operador puede crear y ver los propios; supervisor y gestión ven todos.
// El `operador_id` sale SIEMPRE de la sesión, nunca del body: si viniera del
// cliente, cualquiera podría cargar registros a nombre de otro y la
// trazabilidad de RF-04 dejaría de valer.

export async function POST(req) {
  const gate = await requireCapability('registro:crear');
  if (gate.response) return gate.response;

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Body inválido.' }, { status: 400 });
  }

  const { experimentoId, ejecucionId, valores, nota, adjuntos, tipo } = body ?? {};

  // Alcanza con una de las dos: con `ejecucionId` el experimento se deriva de la
  // ejecución (y es la fuente autoritativa); sin ella, el aporte cuelga suelto
  // del experimento — una incidencia, una observación, una foto.
  if (!experimentoId && !ejecucionId) {
    return Response.json({ error: 'Falta el experimento o la ejecución.' }, { status: 400 });
  }

  try {
    const registro = await crearRegistro({
      experimentoId: experimentoId ?? null,
      ejecucionId: ejecucionId ?? null,
      operadorId: gate.session.userId,
      valores,
      nota,
      adjuntos,
      tipo,
    });
    return Response.json({ registro }, { status: 201 });
  } catch (err) {
    // Los errores de validación son del usuario (400); el resto, nuestros (500).
    const esValidacion = /vacío|inválid|no existe|Falta el/i.test(err.message ?? '');
    if (!esValidacion) console.error('[sesuveca/registros] POST:', err);
    return Response.json(
      { error: esValidacion ? err.message : 'No se pudo guardar el registro.' },
      { status: esValidacion ? 400 : 500 },
    );
  }
}

export async function GET(req) {
  const gate = await requireCapability('registro:ver_propios');
  if (gate.response) return gate.response;

  const { searchParams } = new URL(req.url);
  const experimentoId = searchParams.get('experimentoId');
  if (!experimentoId) {
    return Response.json({ error: 'Falta el experimento.' }, { status: 400 });
  }

  // Quien solo tiene ver_propios queda encerrado en sus registros, ignorando
  // cualquier operadorId que mande por query.
  const puedeVerTodos = gate.session.rol !== 'operador';

  const registros = await listRegistros({
    experimentoId,
    ejecucionId: searchParams.get('ejecucionId'),
    desde: searchParams.get('desde'),
    hasta: searchParams.get('hasta'),
    operadorId: puedeVerTodos ? searchParams.get('operadorId') : gate.session.userId,
    limit: searchParams.get('limit'),
  });

  return Response.json({ registros });
}
