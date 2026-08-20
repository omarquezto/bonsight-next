import { requireCapability } from '@/lib/sesuveca/auth/guards';
import { getReporte } from '@/lib/sesuveca/db/reportes';
import { generarReportePdf, reporteComoTexto } from '@/lib/sesuveca/generators/reportePdf.jsx';

// Renderizar un PDF con react-pdf no es instantáneo.
export const maxDuration = 60;

const MIME = {
  pdf: 'application/pdf',
  txt: 'text/plain; charset=utf-8',
};

/** "Briquetas 12 % de humedad" → "briquetas-12-de-humedad-v3.pdf" */
function nombreArchivo(reporte, formato) {
  const base = String(reporte.experimento_nombre ?? 'reporte')
    .toLowerCase()
    .normalize('NFD').replace(/\p{Diacritic}/gu, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60);

  return `${base}-v${reporte.version}.${formato}`;
}

export async function GET(req, { params }) {
  const gate = await requireCapability('informe:ver');
  if (gate.response) return gate.response;

  const { id } = await params;
  const { searchParams } = new URL(req.url);
  const formato = searchParams.get('formato') === 'txt' ? 'txt' : 'pdf';

  const reporte = await getReporte(id);
  if (!reporte) {
    return Response.json({ error: 'Reporte no encontrado.' }, { status: 404 });
  }

  // Un borrador se puede exportar —a veces hay que mandarlo para que alguien lo
  // mire antes de firmarlo— pero el documento lo dice en el encabezado, en el
  // pie de cada página y en el nombre del archivo. Un borrador que se ve igual
  // que un aprobado termina circulando como si lo fuera.
  const esBorrador = reporte.estado !== 'aprobado';

  try {
    if (formato === 'txt') {
      const texto = reporteComoTexto(reporte);
      return new Response(texto, {
        headers: {
          'Content-Type': MIME.txt,
          'Content-Disposition':
            `attachment; filename="${esBorrador ? 'BORRADOR-' : ''}${nombreArchivo(reporte, 'txt')}"`,
        },
      });
    }

    const buffer = await generarReportePdf(reporte);

    return new Response(buffer, {
      headers: {
        'Content-Type': MIME.pdf,
        'Content-Disposition':
          `attachment; filename="${esBorrador ? 'BORRADOR-' : ''}${nombreArchivo(reporte, 'pdf')}"`,
      },
    });
  } catch (err) {
    console.error('[sesuveca/reportes] export:', err);
    return Response.json({ error: 'No se pudo generar el archivo.' }, { status: 500 });
  }
}
