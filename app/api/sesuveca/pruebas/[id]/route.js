import { requireCapability } from '@/lib/sesuveca/auth/guards';
import { getPrueba, getTemplateVigente, actualizarPrueba } from '@/lib/sesuveca/db/pruebas';

// Detalle de la prueba + su template vigente. Es lo que la pantalla de captura
// necesita para dibujar el formulario, ahora que los campos viven por prueba.

export async function GET(req, { params }) {
  const gate = await requireCapability('prueba:ver');
  if (gate.response) return gate.response;

  const { id } = await params;

  const prueba = await getPrueba(id);
  if (!prueba) {
    return Response.json({ error: 'Prueba no encontrada.' }, { status: 404 });
  }

  const template = await getTemplateVigente(id);

  return Response.json({ prueba, template });
}

export async function PATCH(req, { params }) {
  const gate = await requireCapability('prueba:gestionar');
  if (gate.response) return gate.response;

  const { id } = await params;

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Body inválido.' }, { status: 400 });
  }

  try {
    const prueba = await actualizarPrueba(id, {
      nombre: body?.nombre,
      descripcion: body?.descripcion,
      orden: body?.orden,
      estado: body?.estado,
    });
    if (!prueba) {
      return Response.json({ error: 'Prueba no encontrada.' }, { status: 404 });
    }
    return Response.json({ prueba });
  } catch (err) {
    console.error('[sesuveca/pruebas] PATCH:', err);
    return Response.json({ error: 'No se pudo actualizar la prueba.' }, { status: 500 });
  }
}
