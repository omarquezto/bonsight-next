import Anthropic from '@anthropic-ai/sdk';
import { buildSystemPrompt } from './prompts.js';
import { TOOLS, ejecutarTool } from './tools.js';

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

const MODEL = 'claude-sonnet-4-6';
const MAX_TOKENS = 2000;

// Tres vueltas alcanzan para el patrón esperado: consultar datos → presentar.
// Más iteraciones casi siempre significan que el modelo se está trabando, y
// cada una cuesta tiempo real que el usuario está esperando.
const MAX_ITERATIONS = 3;

/**
 * Loop agéntico del asistente.
 *
 * Devuelve `{ texto, informe, usage }`. `informe` es el input de present_report
 * — el entregable estructurado que reemplaza al informe de 15 días (RF-10/11).
 */
export async function correrAgente({ mensajes, contextoExperimento = null, contexto = {} }) {
  const system = buildSystemPrompt({ contextoExperimento });
  const historial = [...mensajes];

  let informe = null;
  let texto = '';
  const usage = { input: 0, output: 0, llamadas: 0 };

  for (let i = 0; i < MAX_ITERATIONS; i++) {
    const esUltima = i === MAX_ITERATIONS - 1;

    const respuesta = await anthropic.messages.create({
      model: MODEL,
      max_tokens: MAX_TOKENS,
      system,
      // En la última vuelta se sacan las tools: si el modelo vuelve a pedir
      // datos no habría con qué responderle, y el usuario se quedaría sin nada.
      // Forzarlo a texto garantiza que algo salga.
      tools: esUltima && !informe ? undefined : TOOLS,
      messages: historial,
    });

    usage.llamadas += 1;
    usage.input += respuesta.usage?.input_tokens ?? 0;
    usage.output += respuesta.usage?.output_tokens ?? 0;

    const textos = respuesta.content.filter((b) => b.type === 'text');
    if (textos.length) texto = textos.map((b) => b.text).join('\n').trim();

    const llamadas = respuesta.content.filter((b) => b.type === 'tool_use');

    if (!llamadas.length) break;

    historial.push({ role: 'assistant', content: respuesta.content });

    const resultados = [];
    for (const llamada of llamadas) {
      if (llamada.name === 'present_report') informe = llamada.input;

      let resultado;
      try {
        resultado = await ejecutarTool(llamada.name, llamada.input, contexto);
      } catch (err) {
        console.error(`[sesuveca/agent] tool ${llamada.name}:`, err);
        // El error vuelve como resultado y no como excepción: así el modelo
        // puede explicarlo o reintentar, en vez de cortar la respuesta entera.
        resultado = { error: 'No se pudo ejecutar la consulta.' };
      }

      resultados.push({
        type: 'tool_result',
        tool_use_id: llamada.id,
        content: JSON.stringify(resultado),
      });
    }

    historial.push({ role: 'user', content: resultados });

    // Con el informe ya armado no hace falta otra vuelta: lo que sigue es
    // relleno que el usuario paga y espera.
    if (informe) break;
  }

  return { texto, informe, usage };
}
