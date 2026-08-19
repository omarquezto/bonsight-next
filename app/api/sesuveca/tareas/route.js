import { requireSession, requireCapability } from '@/lib/sesuveca/auth/guards';
import {
  listTareasDeOperador,
  listTareasDeExperimento,
  crearTarea,
} from '@/lib/sesuveca/db/tareas';

// Tareas (RF-03). El supervisor asigna, el operador ve y completa.
//
// Sin sprints, story points ni tablero: eso es vocabulario de desarrollo de
// software y acá se trata de una corrida de planta.
//
// Sin `experimentoId`, GET devuelve las del usuario logueado. Un operador solo
// puede pedir las propias — el `asignado_a` sale de la sesión.

export async function GET(req) {
  const gate = await requireSession();
  if (gate.response) return gate.response;

  const { searchParams } = new URL(req.url);
  const experimentoId = searchParams.get('experimentoId');

  if (experimentoId) {
    if (gate.session.rol === 'operador') {
      // El operador ve sus tareas, no las del experimento entero.
      const todas = await listTareasDeOperador(gate.session.userId);
      return Response.json({
        tareas: todas.filter((t) => t.experimento_id === experimentoId),
      });
    }
    return Response.json({ tareas: await listTareasDeExperimento(experimentoId) });
  }

  return Response.json({ tareas: await listTareasDeOperador(gate.session.userId) });
}

// Alta de tarea. Solo quien puede asignar — el operador recibe tareas, no las crea.

export async function POST(req) {
  const gate = await requireCapability('tarea:asignar');
  if (gate.response) return gate.response;

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Body inválido.' }, { status: 400 });
  }

  const { experimentoId, descripcion, asignadoA, venceEn } = body ?? {};

  if (!experimentoId || !String(descripcion ?? '').trim()) {
    return Response.json({ error: 'Falta el experimento o la descripción.' }, { status: 400 });
  }

  try {
    const tarea = await crearTarea({
      experimentoId,
      descripcion,
      asignadoA: asignadoA || null,
      creadaPor: gate.session.userId,
      venceEn: venceEn || null,
    });
    return Response.json({ tarea }, { status: 201 });
  } catch (err) {
    console.error('[sesuveca/tareas] POST:', err);
    return Response.json({ error: 'No se pudo crear la tarea.' }, { status: 500 });
  }
}
