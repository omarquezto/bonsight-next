import { requireCapability } from '@/lib/sesuveca/auth/guards';
import { colaDeAtencion, resolverItem, pedirDato } from '@/lib/sesuveca/db/atencion';

// La cola del supervisor y las decisiones que se toman sobre ella.

export async function GET(req, { params }) {
  const gate = await requireCapability('informe:ver');
  if (gate.response) return gate.response;

  const { id } = await params;
  const { searchParams } = new URL(req.url);

  return Response.json(await colaDeAtencion({
    experimentoId: id,
    incluirResueltos: searchParams.get('resueltos') === '1',
  }));
}

export async function POST(req, { params }) {
  // Resolver la cola es trabajo de quien maneja las corridas, no de quien solo
  // las mira: por eso `tarea:asignar` y no `informe:ver`.
  const gate = await requireCapability('tarea:asignar');
  if (gate.response) return gate.response;

  const { id } = await params;

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Body inválido.' }, { status: 400 });
  }

  const { clave, estado } = body ?? {};
  if (!clave) return Response.json({ error: 'Falta la clave del ítem.' }, { status: 400 });

  try {
    // "Pedir a X" crea una tarea además de marcar el ítem, y las dos cosas
    // tienen que pasar juntas.
    if (estado === 'pedido') {
      if (!body.descripcion) {
        return Response.json({ error: 'Falta qué pedir.' }, { status: 400 });
      }

      const tarea = await pedirDato({
        experimentoId: id,
        clave,
        descripcion: body.descripcion,
        asignadoA: body.asignadoA ?? null,
        creadaPor: gate.session.userId,
      });

      return Response.json({ tarea }, { status: 201 });
    }

    const item = await resolverItem({
      experimentoId: id,
      clave,
      estado,
      revisadoPor: gate.session.userId,
    });

    return Response.json({ item });
  } catch (err) {
    const esValidacion = /inválido|Falta/i.test(err.message ?? '');
    if (!esValidacion) console.error('[sesuveca/atencion] POST:', err);
    return Response.json(
      { error: esValidacion ? err.message : 'No se pudo guardar la decisión.' },
      { status: esValidacion ? 400 : 500 },
    );
  }
}
