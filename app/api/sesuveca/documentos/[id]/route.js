import { requireCapability } from '@/lib/sesuveca/auth/guards';
import { procesarDocumento, borrarDocumento } from '@/lib/sesuveca/knowledge/documentos';

// POST procesa el documento (resumen con Haiku + reconstrucción del digest).
// DELETE lo saca y rearma el digest sin él.

// El procesado llama a Claude sobre documentos largos: 60 s por si el informe
// es grande. El default de Vercel lo cortaría a la mitad.
export const maxDuration = 60;

export async function POST(req, { params }) {
  const gate = await requireCapability('documento:gestionar');
  if (gate.response) return gate.response;

  const { id } = await params;

  try {
    const resultado = await procesarDocumento(id);
    return Response.json(resultado);
  } catch (err) {
    console.error('[sesuveca/documentos] procesar:', err);
    // El mensaje sirve al usuario: dice si el documento estaba vacío o si falló
    // el modelo. El estado de error ya quedó guardado en la meta.
    return Response.json({ error: err.message ?? 'No se pudo procesar.' }, { status: 500 });
  }
}

export async function DELETE(req, { params }) {
  const gate = await requireCapability('documento:gestionar');
  if (gate.response) return gate.response;

  const { id } = await params;
  await borrarDocumento(id);

  return Response.json({ ok: true });
}
