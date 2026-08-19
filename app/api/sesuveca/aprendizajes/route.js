import { requireCapability, requireSession } from '@/lib/sesuveca/auth/guards';
import {
  listAprendizajes,
  addAprendizaje,
  deleteAprendizaje,
} from '@/lib/sesuveca/knowledge/aprendizajes';

// Aprendizajes del negocio (RF-16). Cualquiera con sesión puede leerlos —son
// contexto compartido—, pero escribir y borrar queda en supervisores.

export async function GET(req) {
  const gate = await requireSession();
  if (gate.response) return gate.response;

  const { searchParams } = new URL(req.url);
  const proyectoId = searchParams.get('proyectoId');

  return Response.json({ aprendizajes: await listAprendizajes({ proyectoId }) });
}

export async function POST(req) {
  const gate = await requireCapability('documento:gestionar');
  if (gate.response) return gate.response;

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Body inválido.' }, { status: 400 });
  }

  const { contenido, proyectoId, experimentoId, impacto } = body ?? {};

  try {
    const aprendizaje = await addAprendizaje({
      contenido,
      proyectoId: proyectoId || null,
      experimentoId: experimentoId || null,
      impacto: ['alto', 'medio', 'bajo'].includes(impacto) ? impacto : 'medio',
      origen: 'conversación',
    });
    return Response.json({ aprendizaje }, { status: 201 });
  } catch (err) {
    return Response.json({ error: err.message }, { status: 400 });
  }
}

export async function DELETE(req) {
  const gate = await requireCapability('documento:gestionar');
  if (gate.response) return gate.response;

  const { searchParams } = new URL(req.url);
  const id = searchParams.get('id');

  if (!id) return Response.json({ error: 'Falta el id.' }, { status: 400 });

  await deleteAprendizaje(id);
  return Response.json({ ok: true });
}
