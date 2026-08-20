import Anthropic from '@anthropic-ai/sdk';

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

/**
 * Lee el texto de un archivo y PROPONE valores para los campos del template.
 *
 * La palabra que importa es "propone". Lo que sale de acá NO se guarda: se le
 * muestra al operador precargado en el formulario para que confirme o corrija.
 *
 * La diferencia no es cosmética. Si el modelo lee "47.2 kgf" de un PDF y el
 * sistema lo escribe solo en `registro.valores`, ese número queda registrado
 * como cargado por Marisol cuando en realidad lo dedujo un modelo: la
 * trazabilidad de RF-04 dice quién lo cargó y estaría mintiendo. Con el
 * operador confirmando, el dato vuelve a ser suyo.
 *
 * Por eso también se devuelve `evidencia` por campo: la cita textual de dónde
 * salió cada número. Confirmar sin poder verificar no es confirmar.
 */

const MODELO = 'claude-haiku-4-5-20251001';
const MAX_TOKENS = 2000;

// El texto de un informe largo puede pasar los 60k chars. Se recorta antes de
// mandarlo: los ensayos ponen los resultados arriba, y pagar por transcribir un
// anexo de 40 páginas para buscar tres números no tiene sentido.
const MAX_TEXTO = 24_000;

/**
 * Arma el schema de la tool a partir de los campos del template.
 *
 * Se usa tool-use en vez de pedir JSON en prosa porque acá el schema es el
 * contrato: el modelo no puede devolver una clave que no exista en el template,
 * y los tipos los valida la API antes de que lleguen.
 */
function construirTool(campos) {
  const propiedades = {};

  for (const campo of campos) {
    const base = { description: campo.label + (campo.unidad ? ` (en ${campo.unidad})` : '') };

    if (campo.tipo === 'numero') {
      propiedades[campo.id] = { ...base, type: 'number' };
    } else if (campo.tipo === 'seleccion') {
      propiedades[campo.id] = { ...base, type: 'string', enum: campo.opciones ?? [] };
    } else {
      propiedades[campo.id] = { ...base, type: 'string' };
    }
  }

  return {
    name: 'proponer_valores',
    description:
      'Reporta los valores que encontraste en el documento para los campos del ensayo. '
      + 'Incluí SOLO los campos cuyo valor esté explícito en el texto.',
    input_schema: {
      type: 'object',
      properties: {
        valores: {
          type: 'object',
          description: 'Los campos encontrados. Omití los que no estén en el documento.',
          properties: propiedades,
        },
        evidencia: {
          type: 'object',
          description:
            'Por cada campo de `valores`, la frase textual del documento de donde lo sacaste. '
            + 'Misma clave que en `valores`.',
          additionalProperties: { type: 'string' },
        },
      },
      required: ['valores'],
    },
  };
}

const SISTEMA = `Extraés datos de ensayos de una planta de carbón y antracita.

Te dan el texto de un documento (informe de laboratorio, planilla de proceso) y los campos de un ensayo. Tu tarea es encontrar en el texto el valor de cada campo.

REGLAS
· Reportá SOLO lo que esté explícito en el documento. Si un campo no aparece, omitilo — no lo estimes, no lo deduzcas de otros, no lo pongas en cero.
· Si un valor aparece varias veces con números distintos, tomá el del resultado final del ensayo, no el de una medición intermedia.
· Cuidado con las unidades: si el campo pide kgf y el documento dice kN, convertí y dejá constancia en la evidencia. Si no estás seguro de la unidad, omití el campo.
· La evidencia es la frase textual del documento, copiada tal cual. No la parafrasees.
· Ante la duda, omitir. Un campo vacío que la persona completa a mano cuesta diez segundos; un número equivocado que nadie revisó puede arruinar una decisión de producción.`;

/**
 * Devuelve `{ valores, evidencia, campos }`.
 *
 * Nunca tira: si el modelo falla o el documento no tiene nada útil, devuelve
 * vacío. Adjuntar un archivo no puede romper la carga de un registro — la
 * captura no bloquea (P11), y la propuesta es una ayuda, no un requisito.
 */
export async function proponerValores({ texto, campos }) {
  const utilizables = (campos ?? []).filter((c) => c.id && c.label);

  if (!texto?.trim() || !utilizables.length) {
    return { valores: {}, evidencia: {}, campos: [] };
  }

  const tool = construirTool(utilizables);

  try {
    const respuesta = await anthropic.messages.create({
      model: MODELO,
      max_tokens: MAX_TOKENS,
      system: SISTEMA,
      tools: [tool],
      // Se fuerza la tool: sin esto el modelo tiende a contestar en prosa
      // "encontré los siguientes valores..." y hay que parsear texto libre.
      tool_choice: { type: 'tool', name: tool.name },
      messages: [{
        role: 'user',
        content: `CAMPOS DEL ENSAYO:\n${
          utilizables.map((c) => {
            const tipo = c.tipo === 'seleccion'
              ? `una de: ${(c.opciones ?? []).join(', ')}`
              : c.tipo;
            return `· ${c.id} — ${c.label}${c.unidad ? ` (${c.unidad})` : ''} [${tipo}]`;
          }).join('\n')
        }\n\nDOCUMENTO:\n${texto.slice(0, MAX_TEXTO)}`,
      }],
    });

    const uso = respuesta.content.find((b) => b.type === 'tool_use');
    const valores = uso?.input?.valores ?? {};
    const evidencia = uso?.input?.evidencia ?? {};

    // Se filtra contra el template igual que hace `crearRegistro`: el schema de
    // la tool ya lo restringe, pero es la última puerta antes de que esto llegue
    // al formulario y no cuesta nada cerrarla.
    const validos = {};
    for (const campo of utilizables) {
      const v = valores[campo.id];
      if (v === undefined || v === null || v === '') continue;
      if (campo.tipo === 'numero' && !Number.isFinite(Number(v))) continue;
      if (campo.tipo === 'seleccion' && campo.opciones?.length && !campo.opciones.includes(v)) {
        continue;
      }
      validos[campo.id] = v;
    }

    return {
      valores: validos,
      evidencia: Object.fromEntries(
        Object.entries(evidencia).filter(([k]) => k in validos),
      ),
      campos: Object.keys(validos),
      usage: {
        input: respuesta.usage?.input_tokens ?? 0,
        output: respuesta.usage?.output_tokens ?? 0,
      },
    };
  } catch (err) {
    console.error('[sesuveca/proponerValores]', err.message);
    return { valores: {}, evidencia: {}, campos: [], error: true };
  }
}
