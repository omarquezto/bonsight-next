import Anthropic from '@anthropic-ai/sdk';

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

/**
 * La síntesis de dirección: "En 30 segundos".
 *
 * Es lo único de esa pantalla que necesita un modelo. Los cinco medidores, los
 * contadores y la cola de atención salen de SQL (medidores.js, atencion.js);
 * acá se redacta la conclusión y se juzga si la hipótesis se sostiene.
 *
 * EL MODELO NO PRODUCE NÚMEROS. Recibe agregados ya calculados y los usa; el
 * prompt se lo prohíbe explícitamente y el resto del sistema ya trabaja así
 * (lib/sesuveca/db/agregados.js: "el modelo NUNCA recibe registros crudos").
 *
 * Si falla, la pantalla se muestra igual con lo determinístico. La síntesis es
 * lo que ahorra tiempo, no lo que sostiene la información.
 */

const MODELO = 'claude-sonnet-4-6';
const MAX_TOKENS = 1200;

const TOOL = {
  name: 'presentar_sintesis',
  description: 'Presenta la lectura del experimento para la dirección.',
  input_schema: {
    type: 'object',
    properties: {
      titular: {
        type: 'string',
        description:
          'UNA frase con lo más importante, con los números que la sostienen. '
          + 'Es lo único que algunos van a leer.',
      },
      contexto: {
        type: 'string',
        description:
          'Dos o tres frases: qué falta confirmar, qué decisión está pendiente, qué se pidió.',
      },
      hipotesis_estado: {
        type: 'string',
        enum: ['confirmandose', 'en_duda', 'refutada', 'sin_evidencia'],
        description:
          'Cómo viene la hipótesis frente a la evidencia. "sin_evidencia" si todavía no '
          + 'hay corridas suficientes para decir nada.',
      },
      hipotesis_detalle: {
        type: 'string',
        description: 'Una frase corta explicando por qué. Aparece bajo el medidor.',
      },
      bien: {
        type: 'array',
        description: 'Hasta 3 cosas que están saliendo bien, con su número.',
        items: { type: 'string' },
      },
      atencion: {
        type: 'array',
        description:
          'Hasta 3 cosas que requieren atención, con su número. Vacío si no hay ninguna.',
        items: { type: 'string' },
      },
    },
    required: ['titular', 'hipotesis_estado', 'bien', 'atencion'],
  },
};

const SISTEMA = `Escribís la lectura de un experimento industrial para la dirección de SESUVECA, una empresa minera de carbón y antracita.

Quien lee decide sobre plata y producción, y le vas a dar treinta segundos de su tiempo.

REGLAS DURAS
· NO inventes ni estimes números. Usá solo los que vienen en los datos. Si algo no está medido, decí que no está medido.
· No compares contra objetivos que nadie definió. Si no hay criterios de éxito cargados, no dictamines si va bien o mal: describí lo que se midió.
· Distinguí lo confirmado de lo que falta confirmar. "El costo sube 3,1 % en el piloto" y "el costo sube 3,1 %" no son lo mismo si solo se probó una vez.
· Un criterio sin datos suficientes NO está incumplido. Está abierto.

SOBRE LA HIPÓTESIS
Te dan el enunciado y los resultados. Decidí si la evidencia la sostiene:
· confirmandose — los resultados van en la dirección que predice y hay más de una corrida que lo respalda
· en_duda — hay resultados a favor y en contra, o una sola corrida
· refutada — la evidencia va sistemáticamente en contra
· sin_evidencia — todavía no hay corridas suficientes para decir nada

Cuidado con confundir una variable con otra: si una corrida falló y difería en DOS condiciones, no se puede atribuir el fallo a una sola. Decilo así.

CÓMO ESCRIBIR
· Español rioplatense, directo, sin adornos.
· Los números con su unidad. "12 %" no "0.12".
· Nada de vocabulario de software. Esto es una planta.
· En "bien" y "atención": una línea cada uno, con el dato que lo sostiene. Nada de generalidades.`;

/**
 * Devuelve la síntesis, o `null` si no se pudo.
 *
 * `datos` es todo agregado: nada de registros crudos.
 */
export async function sintetizarParaDireccion({ experimento, datos }) {
  if (!experimento) return null;

  try {
    const respuesta = await anthropic.messages.create({
      model: MODELO,
      max_tokens: MAX_TOKENS,
      system: SISTEMA,
      tools: [TOOL],
      tool_choice: { type: 'tool', name: TOOL.name },
      messages: [{ role: 'user', content: construirContexto(experimento, datos) }],
    });

    const uso = respuesta.content.find((b) => b.type === 'tool_use');
    if (!uso?.input) return null;

    return {
      ...uso.input,
      // Se marca el origen para que la UI lo pueda mostrar atribuido: nada de
      // esto puede confundirse con un dato cargado por una persona.
      origen: 'ia',
      usage: {
        input: respuesta.usage?.input_tokens ?? 0,
        output: respuesta.usage?.output_tokens ?? 0,
      },
    };
  } catch (err) {
    console.error('[sesuveca/sintetizar]', err.message);
    return null;
  }
}

function construirContexto(experimento, d) {
  const bloques = [
    `EXPERIMENTO: ${experimento.nombre} (proyecto ${experimento.proyecto_nombre})`,
    experimento.hipotesis
      ? `HIPÓTESIS: ${experimento.hipotesis}`
      : 'HIPÓTESIS: no hay ninguna cargada. No inventes cuál podría ser.',
  ];

  // ── Criterios ───────────────────────────────────────────────────────────
  const cr = d.criterios;
  if (cr?.total) {
    bloques.push(
      `\nCRITERIOS DE ÉXITO (${cr.cumplidos} de ${cr.evaluables} cumplidos, `
      + `calculado sobre los registros):\n`
      + cr.detalle.map((c) => {
        if (!c.evaluable) return `· ${c.descripcion} — sin umbral, se revisa a mano`;
        if (c.cumplido === null) return `· ${c.descripcion} — SIN DATOS todavía`;
        return `· ${c.descripcion} — ${c.cumplido ? 'CUMPLE' : 'NO CUMPLE'} `
          + `(${c.medicionesOk} de ${c.mediciones} mediciones)`;
      }).join('\n'),
    );
  } else {
    bloques.push('\nCRITERIOS DE ÉXITO: ninguno cargado.');
  }

  // ── Comparativa entre corridas ──────────────────────────────────────────
  for (const p of d.pruebas ?? []) {
    if (!p.ejecuciones?.length) continue;

    bloques.push(
      `\nPRUEBA "${p.prueba}" — corridas:\n`
      + p.ejecuciones.map((e) => {
        const cond = Object.entries(e.condiciones ?? {})
          .map(([k, v]) => `${k.replace(/_/g, ' ')} ${v}`).join(', ') || 'sin condiciones';
        const medidas = Object.entries(e.campos ?? {})
          .map(([k, v]) => `${k} ${v}`).join(', ') || 'sin mediciones';
        return `· #${e.numero} [${e.estado}] ${cond} → ${medidas}`;
      }).join('\n'),
    );
  }

  // ── Estado operativo ────────────────────────────────────────────────────
  if (d.medidores) {
    bloques.push(
      '\nESTADO:\n'
      + `· ${d.medidores.ejecucion.detalle}\n`
      + `· ${d.medidores.documentacion.detalle}\n`
      + `· ${d.medidores.conocimiento.detalle}`,
    );
  }

  if (d.atencion?.length) {
    bloques.push(
      `\nPENDIENTES SIN RESOLVER (${d.atencion.length}):\n`
      + d.atencion.slice(0, 6).map((i) => (
        `· ${i.titulo}${i.esSospecha ? ' [sospecha estadística, puede ser correcto]' : ''}`
      )).join('\n'),
    );
  }

  if (d.notas?.length) {
    bloques.push(
      '\nOBSERVACIONES DE LOS OPERADORES (textuales):\n'
      + d.notas.slice(0, 8).map((n) => `· ${n.operador}: ${n.nota}`).join('\n'),
    );
  }

  return bloques.join('\n');
}
