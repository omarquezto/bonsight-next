import { requireCapability } from '@/lib/sesuveca/auth/guards';
import { listEjecuciones, crearEjecucion } from '@/lib/sesuveca/db/ejecuciones';

// Ejecuciones de una prueba: cada corrida con sus condiciones.
// El número es correlativo por prueba y lo asigna el servidor — nunca el
// cliente, porque se referencia en toda la app ("la ejecución #3").

export async function GET(req, { params }) {
  const gate = await requireCapability('ejecucion:ver');
  if (gate.response) return gate.response;

  const { id } = await params;
  const { searchParams } = new URL(req.url);

  const ejecuciones = await listEjecuciones({
    pruebaId: id,
    limit: searchParams.get('limit'),
  });

  return Response.json({ ejecuciones });
}

export async function POST(req, { params }) {
  const gate = await requireCapability('ejecucion:gestionar');
  if (gate.response) return gate.response;

  const { id } = await params;

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Body inválido.' }, { status: 400 });
  }

  const condiciones = body?.condiciones;
  if (condiciones !== undefined && (typeof condiciones !== 'object' || Array.isArray(condiciones))) {
    return Response.json({ error: 'Las condiciones tienen que ser un objeto.' }, { status: 400 });
  }

  try {
    const ejecucion = await crearEjecucion({
      pruebaId: id,
      condiciones: condiciones ?? {},
      resumen: body?.resumen ?? null,
      creadoPor: gate.session.userId,
    });
    return Response.json({ ejecucion }, { status: 201 });
  } catch (err) {
    console.error('[sesuveca/ejecuciones] POST:', err);
    return Response.json({ error: 'No se pudo crear la ejecución.' }, { status: 500 });
  }
}
