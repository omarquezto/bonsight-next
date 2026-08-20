import Anthropic from '@anthropic-ai/sdk';

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

/**
 * Detecta si un comentario está pidiendo, de hecho, una corrida nueva.
 *
 * "Antes de escalar necesito ver si el +3 % de costo se sostiene con un lote más
 * grande" no es una opinión: es una ejecución de "Costo por unidad" con otras
 * condiciones. Eso es lo que el mockup muestra como "La IA detecta que este
 * comentario podría convertirse en una nueva ejecución".
 *
 * Corre UNA vez, al escribir el feedback, y el resultado se guarda. Recalcularlo
 * en cada carga de la pantalla sería pagar lo mismo muchas veces por una
 * respuesta que no cambia.
 *
 * Nunca crea nada. Propone, y una persona acepta o descarta — y en la UI va
 * atribuido y separado del texto que escribió el autor.
 */

const MODELO = 'claude-haiku-4-5-20251001';
const MAX_TOKENS = 700;

const TOOL = {
  name: 'reportar_analisis',
  description: 'Reporta si el comentario pide una corrida nueva.',
  input_schema: {
    type: 'object',
    properties: {
      sugiere_ejecucion: {
        type: 'boolean',
        description: 'true solo si el comentario pide medir algo que requiere una corrida nueva.',
      },
      prueba: {
        type: 'string',
        description: 'Nombre EXACTO de la prueba, tal como figura en la lista dada.',
      },
      motivo: {
        type: 'string',
        description:
          'Una frase explicando qué habría que correr y por qué, en los términos del comentario.',
      },
      condiciones: {
        type: 'object',
        description:
          'Condiciones de la corrida propuesta, como pares clave/valor '
          + '(ej. {"lote": "escala"}). Vacío si el comentario no las precisa.',
        additionalProperties: { type: ['string', 'number'] },
      },
    },
    required: ['sugiere_ejecucion'],
  },
};

const SISTEMA = `Leés comentarios de la dirección sobre experimentos de una planta de carbón y decidís si piden una corrida nueva.

Un comentario sugiere una ejecución cuando pide MEDIR algo que todavía no se midió: repetir con otras condiciones, probar a otra escala, comparar contra un caso que falta.

NO sugiere una ejecución cuando:
· Es una opinión, un reconocimiento o una queja ("buen ritmo esta semana").
· Pide ver o revisar algo que YA se midió ("me gustaría ver la comparación antes de la reunión") — eso es un pedido de información, no un ensayo nuevo.
· Pide una decisión o una explicación, no un dato.

Ante la duda, respondé que no. Un botón "convertir en ejecución" que aparece donde no corresponde hace que se deje de mirar; uno que falta solo obliga a crear la corrida a mano.

Si sugerís una ejecución, el nombre de la prueba tiene que ser uno de la lista, copiado igual. Si lo que pide el comentario no encaja en ninguna prueba existente, respondé que no sugiere.`;

/**
 * Devuelve `null` si no hay nada que sugerir, o
 * `{ pruebaId, prueba, motivo, condiciones }`.
 *
 * Nunca tira: si el modelo falla, el feedback se guarda igual sin sugerencia.
 * Un comentario no puede perderse porque un análisis opcional no funcionó.
 */
export async function analizarFeedback({ texto, pruebas }) {
  if (!texto?.trim() || !pruebas?.length) return null;

  try {
    const respuesta = await anthropic.messages.create({
      model: MODELO,
      max_tokens: MAX_TOKENS,
      system: SISTEMA,
      tools: [TOOL],
      tool_choice: { type: 'tool', name: TOOL.name },
      messages: [{
        role: 'user',
        content: `PRUEBAS DEL EXPERIMENTO:\n${
          pruebas.map((p) => `· ${p.nombre}`).join('\n')
        }\n\nCOMENTARIO:\n${texto}`,
      }],
    });

    const uso = respuesta.content.find((b) => b.type === 'tool_use');
    const r = uso?.input;

    if (!r?.sugiere_ejecucion) return null;

    // El nombre tiene que resolver contra una prueba real. Si el modelo inventó
    // uno, la sugerencia se descarta entera: ofrecer "convertir en ejecución"
    // apuntando a una prueba que no existe rompería al hacer clic.
    const prueba = pruebas.find(
      (p) => p.nombre.toLowerCase() === String(r.prueba ?? '').toLowerCase().trim(),
    );
    if (!prueba) return null;

    return {
      pruebaId: prueba.id,
      prueba: prueba.nombre,
      motivo: String(r.motivo ?? '').slice(0, 500),
      condiciones: r.condiciones && typeof r.condiciones === 'object' ? r.condiciones : {},
      usage: {
        input: respuesta.usage?.input_tokens ?? 0,
        output: respuesta.usage?.output_tokens ?? 0,
      },
    };
  } catch (err) {
    console.error('[sesuveca/analizarFeedback]', err.message);
    return null;
  }
}
