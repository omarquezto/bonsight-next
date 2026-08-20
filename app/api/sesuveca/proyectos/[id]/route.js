import { requireCapability } from '@/lib/sesuveca/auth/guards';
import { actualizarEstadoProyecto } from '@/lib/sesuveca/db/proyectos';

// Cambio de estado de un proyecto. Solo gestión: es quien lo creó y quien
// decide si sigue activo, se pausa o se cierra.

const ESTADOS = ['activo', 'pausado', 'cerrado'];

export async function PATCH(req, { params }) {
  const gate = await requireCapability('proyecto:gestionar');
  if (gate.response) return gate.response;

  const { id } = await params;

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Body inválido.' }, { status: 400 });
  }

  const { estado } = body ?? {};
  if (!ESTADOS.includes(estado)) {
    return Response.json({ error: 'Estado inválido.' }, { status: 400 });
  }

  try {
    const proyecto = await actualizarEstadoProyecto(id, estado);
    if (!proyecto) {
      return Response.json({ error: 'Proyecto no encontrado.' }, { status: 404 });
    }
    return Response.json({ proyecto });
  } catch (err) {
    console.error('[sesuveca/proyectos/[id]] PATCH:', err);
    return Response.json({ error: 'No se pudo actualizar el proyecto.' }, { status: 500 });
  }
}
