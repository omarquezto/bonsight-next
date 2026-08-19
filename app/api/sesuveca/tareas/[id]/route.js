import { requireSession, can } from '@/lib/sesuveca/auth/guards';
import {
  getTarea,
  cambiarEstado,
  asignarTarea,
  eliminarTarea,
} from '@/lib/sesuveca/db/tareas';

// Cambios sobre una tarea puntual.
//
// La autorización acá no alcanza con mirar el rol: hay que mirar TAMBIÉN de
// quién es la tarea. Un operador puede completar las suyas, no las de otro —
// sin ese chequeo, cualquiera con sesión de operador podría cerrar el trabajo
// ajeno pasando un id.

export async function PATCH(req, { params }) {
  const gate = await requireSession();
  if (gate.response) return gate.response;

  const { id } = await params;

  const tarea = await getTarea(id);
  if (!tarea) return Response.json({ error: 'Tarea no encontrada.' }, { status: 404 });

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Body inválido.' }, { status: 400 });
  }

  const { estado, asignadoA } = body ?? {};
  const { rol, userId } = gate.session;

  // Reasignar es potestad de quien asigna.
  if (asignadoA !== undefined) {
    if (!can(rol, 'tarea:asignar')) {
      return Response.json({ error: 'Sin permisos para asignar.' }, { status: 403 });
    }
    const actualizada = await asignarTarea({ tareaId: id, asignadoA: asignadoA || null });
    return Response.json({ tarea: actualizada });
  }

  if (estado !== undefined) {
    const esPropia = tarea.asignado_a === userId;
    const puedeCualquiera = can(rol, 'tarea:asignar');

    if (!puedeCualquiera && !esPropia) {
      return Response.json({ error: 'Esta tarea no es tuya.' }, { status: 403 });
    }
    if (!can(rol, 'tarea:completar')) {
      return Response.json({ error: 'Sin permisos.' }, { status: 403 });
    }

    try {
      const actualizada = await cambiarEstado({ tareaId: id, estado });
      return Response.json({ tarea: actualizada });
    } catch (err) {
      return Response.json({ error: err.message }, { status: 400 });
    }
  }

  return Response.json({ error: 'Nada que actualizar.' }, { status: 400 });
}

export async function DELETE(req, { params }) {
  const gate = await requireSession();
  if (gate.response) return gate.response;

  if (!can(gate.session.rol, 'tarea:asignar')) {
    return Response.json({ error: 'Sin permisos.' }, { status: 403 });
  }

  const { id } = await params;
  const borrada = await eliminarTarea(id);

  if (!borrada) return Response.json({ error: 'Tarea no encontrada.' }, { status: 404 });
  return Response.json({ ok: true });
}
