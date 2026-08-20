import { requireCapability } from '@/lib/sesuveca/auth/guards';
import { listPruebas, crearPrueba } from '@/lib/sesuveca/db/pruebas';

// Pruebas del experimento: los formatos repetibles que se corren adentro.
// El operador las ve (necesita saber contra qué carga); solo el supervisor
// las crea.

export async function GET(req, { params }) {
  const gate = await requireCapability('prueba:ver');
  if (gate.response) return gate.response;

  const { id } = await params;
  const { searchParams } = new URL(req.url);
  const estado = searchParams.get('estado');

  const pruebas = await listPruebas({
    experimentoId: id,
    estado: estado === 'todas' ? null : (estado ?? 'activa'),
  });

  return Response.json({ pruebas });
}

export async function POST(req, { params }) {
  const gate = await requireCapability('prueba:gestionar');
  if (gate.response) return gate.response;

  const { id } = await params;

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Body inválido.' }, { status: 400 });
  }

  const nombre = String(body?.nombre ?? '').trim();
  if (!nombre) {
    return Response.json({ error: 'La prueba necesita un nombre.' }, { status: 400 });
  }

  try {
    const prueba = await crearPrueba({
      experimentoId: id,
      nombre: nombre.slice(0, 200),
      descripcion: body?.descripcion ?? null,
      // El autor sale de la sesión, nunca del body: la Historia lo muestra como
      // "Daniela creó la prueba" y si viniera del cliente se podría firmar a
      // nombre de otro.
      creadoPor: gate.session.userId,
    });
    return Response.json({ prueba }, { status: 201 });
  } catch (err) {
    console.error('[sesuveca/pruebas] POST:', err);
    return Response.json({ error: 'No se pudo crear la prueba.' }, { status: 500 });
  }
}
