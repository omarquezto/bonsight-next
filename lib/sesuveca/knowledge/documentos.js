import Anthropic from '@anthropic-ai/sdk';
import {
  addSource,
  listSources,
  getSource,
  getSourceRaw,
  saveSourceContent,
  updateSourceMeta,
  deleteSource,
  getKnowledgeDigest,
  rebuildDigest,
} from '@/lib/kai/knowledgeSources';

/**
 * Documentos: los informes de Briquetas y el "libro de Petete" (RF-14, RF-15).
 *
 * Se apoya en lib/kai/knowledgeSources.js sin modificarlo: ya hace exactamente
 * lo que hace falta —raw → contenido extraído → digest consolidado— y es
 * tenant-scoped, así que SESUVECA entra como un tenant más. No copiar el módulo
 * mantiene el branch mergeable con main.
 *
 * El digest es lo que se le inyecta al asistente. Tiene un techo duro
 * (MAX_DIGEST_CHARS = 40.000 en el módulo original), así que subir 200 páginas
 * no significa que el modelo las vea todas.
 */

const TENANT = 'sesuveca';

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

// Haiku para extracción y resumen: es una tarea mecánica y cuesta ~4x menos que
// Sonnet. Mismo criterio que usa Kai para sus artifacts.
const MODEL_EXTRACCION = 'claude-haiku-4-5-20251001';

const MAX_CHARS_ENTRADA = 120_000;

export function listDocumentos() {
  return listSources(TENANT);
}

export function getDigest() {
  return getKnowledgeDigest(TENANT);
}

export function getDocumento(id) {
  return getSource(TENANT, id);
}

export function addDocumento({ nombre, tipo, texto = null, url = null, extraMeta = {} }) {
  return addSource(TENANT, {
    sourceType: tipo,
    name: nombre,
    url,
    rawText: texto,
    createdBy: 'sesuveca',
    extraMeta,
  });
}

export async function borrarDocumento(id) {
  await deleteSource(TENANT, id);
  await reconstruirDigest();
}

/**
 * Procesa un documento: toma el texto crudo, lo resume con Haiku conservando
 * los datos duros, y reconstruye el digest.
 *
 * El resumen no es opcional: los informes de planta traen tablas, encabezados
 * repetidos y ruido de formato que ocupan contexto sin aportar nada.
 */
export async function procesarDocumento(id) {
  const meta = await getSource(TENANT, id);
  if (!meta) throw new Error('Documento no encontrado.');

  await updateSourceMeta(TENANT, id, { status: 'processing', lastError: null });

  try {
    const raw = await getSourceRaw(TENANT, id);
    if (!raw || !String(raw).trim()) {
      throw new Error('El documento no tiene texto para procesar.');
    }

    // Si el crudo pasa el tope de entrada, se corta acá — y hay que registrarlo
    // igual que el truncado del modelo, por la misma razón: es invisible.
    const cortadoAlEntrar = String(raw).length > MAX_CHARS_ENTRADA;
    const texto = String(raw).slice(0, MAX_CHARS_ENTRADA);

    const respuesta = await anthropic.messages.create({
      model: MODEL_EXTRACCION,
      max_tokens: 3000,
      messages: [{
        role: 'user',
        content: `Este es un documento de SESUVECA, una empresa minera de carbón y antracita. `
          + `Puede ser un informe de proyecto, notas de laboratorio o documentación de proceso.\n\n`
          + `Resumilo conservando TODO dato concreto: números, unidades, nombres de insumos, `
          + `condiciones de proceso, resultados, problemas encontrados y decisiones tomadas. `
          + `Sacá encabezados repetidos, formato y relleno.\n\n`
          + `Si el documento menciona un experimento o proyecto puntual, nombralo.\n\n`
          + `Documento "${meta.name}":\n\n${texto}`,
      }],
    });

    const contenido = respuesta.content
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('\n')
      .trim();

    const resumenCortado = respuesta.stop_reason === 'max_tokens';

    await saveSourceContent(TENANT, id, contenido);
    await updateSourceMeta(TENANT, id, {
      status: 'ready',
      processedAt: new Date().toISOString(),
      tokenEstimate: Math.round(contenido.length / 4),
      resumenCortado,
      cortadoAlEntrar,
    });

    await reconstruirDigest();

    const avisos = [];
    if (cortadoAlEntrar) {
      avisos.push('El texto del documento supera el máximo que se puede resumir de una vez, '
        + 'así que se procesó solo la primera parte.');
    }
    if (resumenCortado) {
      avisos.push('El resumen quedó cortado por longitud. Los datos del final del documento '
        + 'pueden no estar incluidos.');
    }

    return { ok: true, contenido, avisos };
  } catch (err) {
    // El error queda en la meta para que se vea en la UI en vez de perderse
    // en los logs del servidor.
    await updateSourceMeta(TENANT, id, {
      status: 'error',
      lastError: err.message?.slice(0, 500) ?? 'Error desconocido',
    });
    throw err;
  }
}

/**
 * Rearma el digest consolidado. Si la concatenación pasa el techo, se la manda
 * a Haiku a recomprimir en vez de cortarla con slice: cortar pierde el final
 * completo, comprimir conserva algo de todo.
 */
export function reconstruirDigest() {
  return rebuildDigest(TENANT, async (digestLargo) => {
    const respuesta = await anthropic.messages.create({
      model: MODEL_EXTRACCION,
      max_tokens: 8000,
      messages: [{
        role: 'user',
        content: 'Consolidá estos documentos de una minera de carbón en un texto único, '
          + 'sin repetir lo que se dice en varios. Conservá todo número, unidad, insumo, '
          + 'condición de proceso y resultado. Agrupá por proyecto cuando se pueda.\n\n'
          + digestLargo,
      }],
    });

    return respuesta.content
      .filter((b) => b.type === 'text')
      .map((b) => b.text)
      .join('\n')
      .trim();
  });
}
