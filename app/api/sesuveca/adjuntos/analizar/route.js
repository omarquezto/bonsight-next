import { after } from 'next/server';
import { requireCapability } from '@/lib/sesuveca/auth/guards';
import { getTemplateVigente } from '@/lib/sesuveca/db/pruebas';
import { extraerTexto, EXTENSIONES } from '@/lib/sesuveca/knowledge/extraer';
import { proponerValores } from '@/lib/sesuveca/knowledge/proponerValores';
import { trackUsage } from '@/lib/kai/usage';

/**
 * Procesa un archivo y propone valores. NO guarda nada.
 *
 * Corre antes de que el registro exista: el operador adjunta el informe, ve qué
 * entendió el sistema, corrige lo que haga falta y recién ahí guarda. Por eso
 * este endpoint es sin estado — devuelve el texto extraído y la propuesta, y el
 * cliente los manda de vuelta al crear el registro.
 *
 * El binario no se guarda en ningún lado: se lee acá y se descarta. Lo que
 * persiste después es el texto más el nombre del archivo, como referencia de
 * dónde salió cada dato.
 */

// Leer un PDF con Haiku y después proponer valores son dos llamadas al modelo;
// un informe largo puede tardar.
export const maxDuration = 120;

// 10 MB. Los informes de planta son PDFs con tablas, no videos.
const MAX_BYTES = 10 * 1024 * 1024;

export async function POST(req) {
  const gate = await requireCapability('registro:crear');
  if (gate.response) return gate.response;

  const contentType = req.headers.get('content-type') ?? '';
  if (!contentType.includes('multipart/form-data')) {
    return Response.json({ error: 'Se esperaba un archivo.' }, { status: 400 });
  }

  const formData = await req.formData();
  const archivo = formData.get('archivo');
  const pruebaId = formData.get('pruebaId');

  if (!archivo || typeof archivo === 'string') {
    return Response.json({ error: 'Falta el archivo.' }, { status: 400 });
  }
  if (archivo.size > MAX_BYTES) {
    return Response.json({ error: 'El archivo supera los 10 MB.' }, { status: 413 });
  }

  const buffer = await archivo.arrayBuffer();

  // ── Extracción ──────────────────────────────────────────────────────────
  let texto;
  let truncado;
  try {
    ({ texto, truncado } = await extraerTexto({ nombre: archivo.name, buffer }));
  } catch (err) {
    const esFormato = /no soportado/i.test(err.message ?? '');
    if (!esFormato) console.error('[sesuveca/adjuntos] extracción:', err);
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

  const adjunto = {
    nombre: archivo.name,
    mime: archivo.type || null,
    bytes: archivo.size,
    texto,
    truncado: truncado === true,
  };

  // ── Propuesta de valores ────────────────────────────────────────────────
  // Sin prueba no hay template contra el cual proponer: el archivo entra igual
  // como texto, que es lo que interesa para el conocimiento.
  if (!pruebaId) {
    return Response.json({ adjunto, propuesta: null });
  }

  const template = await getTemplateVigente(pruebaId);
  const propuesta = await proponerValores({ texto, campos: template.campos });

  if (propuesta.usage) {
    after(() => trackUsage({
      tenant: 'sesuveca',
      product: 'kai',
      feature: 'adjunto_valores',
      model: 'claude-haiku-4-5-20251001',
      inputTokens: propuesta.usage.input,
      outputTokens: propuesta.usage.output,
    }).catch(() => { /* el tracking no debe romper la respuesta */ }));
  }

  return Response.json({
    adjunto,
    propuesta: {
      valores: propuesta.valores,
      evidencia: propuesta.evidencia,
      // Se avisa cuando el modelo falló, para que la UI no muestre "no se
      // encontró nada" cuando en realidad ni se pudo mirar.
      error: propuesta.error === true,
    },
    aviso: truncado
      ? 'El documento es largo y la lectura quedó cortada. Se procesó la primera parte.'
      : null,
  });
}
