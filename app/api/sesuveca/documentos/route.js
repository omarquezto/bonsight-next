import { requireCapability } from '@/lib/sesuveca/auth/guards';
import { listDocumentos, getDigest, addDocumento } from '@/lib/sesuveca/knowledge/documentos';
import { extraerTexto, EXTENSIONES } from '@/lib/sesuveca/knowledge/extraer';

// Documentos: informes de Briquetas, libro de Petete, notas de proceso
// (RF-14, RF-15).

export const maxDuration = 60;

// 10 MB. Los informes de planta son PDFs con tablas, no videos.
const MAX_BYTES = 10 * 1024 * 1024;

export async function GET() {
  const gate = await requireCapability('documento:gestionar');
  if (gate.response) return gate.response;

  const [documentos, digest] = await Promise.all([listDocumentos(), getDigest()]);

  return Response.json({
    documentos,
    // Se devuelve el largo y no el digest entero: la UI solo muestra cuánto
    // ocupa, y mandarlo completo en cada listado es desperdicio.
    digest: digest ? { chars: digest.length, preview: digest.slice(0, 500) } : null,
  });
}

export async function POST(req) {
  const gate = await requireCapability('documento:gestionar');
  if (gate.response) return gate.response;

  const contentType = req.headers.get('content-type') ?? '';

  // ── Archivo ─────────────────────────────────────────────────────────────
  if (contentType.includes('multipart/form-data')) {
    const formData = await req.formData();
    const archivo = formData.get('archivo');

    if (!archivo || typeof archivo === 'string') {
      return Response.json({ error: 'Falta el archivo.' }, { status: 400 });
    }
    if (archivo.size > MAX_BYTES) {
      return Response.json({ error: 'El archivo supera los 10 MB.' }, { status: 413 });
    }

    const buffer = await archivo.arrayBuffer();

    let texto;
    let truncado;
    try {
      ({ texto, truncado } = await extraerTexto({ nombre: archivo.name, buffer }));
    } catch (err) {
      console.error('[sesuveca/documentos] extracción:', err);
      // El mensaje de formato no soportado es útil para el usuario; el resto no.
      const esFormato = /no soportado/i.test(err.message ?? '');
      return Response.json(
        {
          error: esFormato
            ? err.message
            : `No se pudo leer el archivo. Formatos: ${EXTENSIONES.join(', ')}.`,
        },
        { status: 400 },
      );
    }

    if (!texto?.trim()) {
      return Response.json(
        { error: 'El archivo no tiene texto legible. Si es un PDF escaneado, hace falta OCR.' },
        { status: 400 },
      );
    }

    const doc = await addDocumento({
      nombre: archivo.name,
      tipo: 'archivo',
      texto,
      // `truncado` queda en la meta y se muestra en la UI: un documento leído a
      // medias se ve idéntico a uno completo, así que si no se avisa, nadie se
      // entera de que falta la mitad del informe.
      extraMeta: {
        mime: archivo.type,
        bytes: archivo.size,
        truncado: truncado === true,
        charsExtraidos: texto.length,
      },
    });

    return Response.json(
      {
        documento: doc,
        aviso: truncado
          ? 'El documento es largo y la lectura quedó cortada. Se guardó la primera parte. '
            + 'Si el resto importa, subilo dividido en archivos más chicos.'
          : null,
      },
      { status: 201 },
    );
  }

  // ── Texto pegado ────────────────────────────────────────────────────────
  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Body inválido.' }, { status: 400 });
  }

  const { nombre, texto } = body ?? {};
  if (!String(nombre ?? '').trim() || !String(texto ?? '').trim()) {
    return Response.json({ error: 'Falta el nombre o el texto.' }, { status: 400 });
  }

  const doc = await addDocumento({
    nombre: String(nombre).trim().slice(0, 200),
    tipo: 'texto',
    texto: String(texto),
  });

  return Response.json({ documento: doc }, { status: 201 });
}
