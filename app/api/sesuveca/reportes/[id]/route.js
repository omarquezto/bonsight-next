import { requireCapability } from '@/lib/sesuveca/auth/guards';
import { getReporte, aprobarReporte, desactualizacion } from '@/lib/sesuveca/db/reportes';

export async function GET(req, { params }) {
  const gate = await requireCapability('informe:ver');
  if (gate.response) return gate.response;

  const { id } = await params;

  const reporte = await getReporte(id);
  if (!reporte) {
    return Response.json({ error: 'Reporte no encontrado.' }, { status: 404 });
  }

  return Response.json({ reporte, desactualizado: await desactualizacion(reporte) });
}

/**
 * Aprobar es firmar.
 *
 * `reporte:aprobar` la tiene SOLO la dirección, y es distinta de
 * `reporte:generar` que tiene el supervisor. Quien redacta el borrador y quien
 * lo firma son dos personas distintas a propósito: el que decide ve el reporte
 * antes de que salga de la empresa.
 *
 * No alcanzaba con `experimento:gestionar` —que el supervisor también tiene— y
 * por eso al principio podía aprobar sus propios reportes.
 *
 * Un aprobado no se edita nunca más: si hay que cambiar algo, se genera otro.
 * La única forma de matizar es la nota de aprobación, que queda atribuida y
 * aparte del cuerpo redactado.
 */
export async function PATCH(req, { params }) {
  const gate = await requireCapability('reporte:aprobar');
  if (gate.response) return gate.response;

  const { id } = await params;

  let body = {};
  try {
    body = await req.json();
  } catch { /* aprobar sin nota es válido */ }

  try {
    const reporte = await aprobarReporte({
      reporteId: id,
      aprobadoPor: gate.session.userId,
      nota: body?.nota ?? null,
    });
    return Response.json({ reporte });
  } catch (err) {
    const esConflicto = /borrador vigente/i.test(err.message ?? '');
    if (!esConflicto) console.error('[sesuveca/reportes] PATCH:', err);
    return Response.json(
      { error: esConflicto ? err.message : 'No se pudo aprobar el reporte.' },
      { status: esConflicto ? 409 : 500 },
    );
  }
}
