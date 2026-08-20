import { requireCapability } from '@/lib/sesuveca/auth/guards';
import { getAdjunto, revisarAdjunto } from '@/lib/sesuveca/db/adjuntos';
import { addDocumento } from '@/lib/sesuveca/knowledge/documentos';

/**
 * Detalle de un adjunto y su revisión.
 *
 * `PATCH { estado: 'sumado' }` es lo que promueve el contenido al conocimiento
 * del negocio: recién ahí el texto entra al digest que consume el asistente.
 *
 * Nada entra solo. Que un operador adjunte un informe no lo convierte en
 * conocimiento: el digest tiene un techo duro de 40.000 caracteres y llenarlo
 * con material operativo desplazaría los informes que sí importan. Quién decide
 * qué vale la pena recordar es el supervisor.
 */

export async function GET(req, { params }) {
  const gate = await requireCapability('registro:ver_todos');
  if (gate.response) return gate.response;

  const { id } = await params;

  const adjunto = await getAdjunto(id);
  if (!adjunto) {
    return Response.json({ error: 'Adjunto no encontrado.' }, { status: 404 });
  }

  return Response.json({ adjunto });
}

export async function PATCH(req, { params }) {
  // Se pide `documento:gestionar` y no `registro:ver_todos`: esto escribe en el
  // conocimiento del negocio, que es la misma capacidad que subir un documento.
  const gate = await requireCapability('documento:gestionar');
  if (gate.response) return gate.response;

  const { id } = await params;

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Body inválido.' }, { status: 400 });
  }

  const adjunto = await getAdjunto(id);
  if (!adjunto) {
    return Response.json({ error: 'Adjunto no encontrado.' }, { status: 404 });
  }

  try {
    // Primero el documento, después la marca: si se marcara antes y fallara la
    // escritura del conocimiento, el adjunto quedaría como "sumado" sin estarlo
    // y nadie volvería a revisarlo.
    if (body?.estado === 'sumado') {
      if (!adjunto.texto?.trim()) {
        return Response.json(
          { error: 'Este adjunto no tiene texto para sumar al conocimiento.' },
          { status: 400 },
        );
      }

      await addDocumento({
        nombre: adjunto.nombre,
        tipo: 'archivo',
        texto: adjunto.texto,
        extraMeta: {
          origen: 'adjunto',
          adjuntoId: adjunto.id,
          registroId: adjunto.registro_id,
          operador: adjunto.operador_nombre,
          truncado: adjunto.truncado,
        },
      });
    }

    const actualizado = await revisarAdjunto({
      adjuntoId: id,
      estado: body?.estado,
      revisadoPor: gate.session.userId,
    });

    return Response.json({ adjunto: actualizado });
  } catch (err) {
    const esValidacion = /inválido/i.test(err.message ?? '');
    if (!esValidacion) console.error('[sesuveca/adjuntos] PATCH:', err);
    return Response.json(
      { error: esValidacion ? err.message : 'No se pudo revisar el adjunto.' },
      { status: esValidacion ? 400 : 500 },
    );
  }
}
