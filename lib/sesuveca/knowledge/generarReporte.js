import Anthropic from '@anthropic-ai/sdk';

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

/**
 * Redacta el reporte de un período.
 *
 * "No nace de cero — se sintetiza a partir de lo que ya quedó registrado". El
 * modelo NO consulta nada: recibe los agregados ya calculados y los redacta.
 *
 * Lo que produce es un BORRADOR. Nadie lo edita después: se aprueba como está o
 * se regenera con otra entrada (otro período, otro enfoque). Ver 005_reportes.sql.
 */

const MODELO = 'claude-sonnet-4-6';
const MAX_TOKENS = 2500;

const TOOL = {
  name: 'presentar_reporte',
  description: 'Presenta el reporte del período con formato estructurado.',
  input_schema: {
    type: 'object',
    properties: {
      titular: {
        type: 'string',
        description: 'UNA frase con lo más importante del período, con sus números.',
      },
      resumen: {
        type: 'string',
        description: 'Dos o tres párrafos cortos: qué se hizo, qué se midió, qué se concluyó.',
      },
      metricas: {
        type: 'array',
        description: 'Los números que importan, con unidad.',
        items: {
          type: 'object',
          properties: {
            label: { type: 'string' },
            valor: { type: 'string' },
            detalle: { type: 'string', description: 'Comparación o rango. Opcional.' },
          },
          required: ['label', 'valor'],
        },
      },
      hallazgos: {
        type: 'array',
        description: 'Qué se observa en los datos y en las notas de los operadores.',
        items: {
          type: 'object',
          properties: {
            texto: { type: 'string' },
            tipo: { type: 'string', enum: ['dato', 'riesgo', 'oportunidad'] },
          },
          required: ['texto'],
        },
      },
      recomendaciones: {
        type: 'array',
        description: 'Qué convendría hacer. Vacío si los datos no alcanzan para recomendar.',
        items: { type: 'string' },
      },
      confianza: {
        type: 'string',
        enum: ['alta', 'media', 'baja'],
        description: 'Baja si hay pocos registros, pocos días, o mucho sin procesar. Sé honesto.',
      },
      base: {
        type: 'string',
        description: 'Sobre cuántos aportes, de cuántas personas y cuántas corridas se apoya.',
      },
    },
    required: ['titular', 'resumen', 'confianza', 'base'],
  },
};

const SISTEMA = `Escribís el reporte periódico de un experimento industrial en SESUVECA, una empresa minera de carbón y antracita.

Este reporte reemplaza al que antes llegaba con quince días de atraso. Quien lo lee decide sobre plata y producción.

REGLAS DURAS
· NO inventes ni estimes números. Usá solo los que están en los datos.
· No compares contra objetivos que nadie definió. Sin criterios de éxito cargados, describí lo medido y no dictamines.
· Distinguí lo confirmado de lo que falta confirmar. Una sola corrida no confirma nada.
· Un criterio sin datos suficientes NO está incumplido: está abierto.
· Si una corrida difería en más de una condición, no atribuyas el resultado a una sola.

SOBRE LO QUE QUEDÓ SIN PROCESAR
Te van a decir qué quedó afuera: archivos sin revisar, corridas en curso, corridas sin validar. Eso NO lo listes en los hallazgos —se muestra aparte, calculado— pero SÍ tiene que pesar en la confianza y, si es relevante, mencionarse en el resumen. Un reporte armado con tres informes sin leer no tiene confianza alta.

CÓMO ESCRIBIR
· Español rioplatense, directo, sin adornos.
· Los números con su unidad. "12 %" no "0.12".
· Nada de vocabulario de software. Esto es una planta.
· El titular es lo único que algunos van a leer: que se sostenga solo.`;

/** Devuelve el contenido del reporte, o `null` si no se pudo generar. */
export async function generarReporte({ experimento, datos, cobertura, periodo, enfoque = null }) {
  try {
    const respuesta = await anthropic.messages.create({
      model: MODELO,
      max_tokens: MAX_TOKENS,
      system: SISTEMA,
      tools: [TOOL],
      tool_choice: { type: 'tool', name: TOOL.name },
      messages: [{
        role: 'user',
        content: construirContexto({ experimento, datos, cobertura, periodo, enfoque }),
      }],
    });

    const uso = respuesta.content.find((b) => b.type === 'tool_use');
    if (!uso?.input) return null;

    return {
      contenido: uso.input,
      usage: {
        input: respuesta.usage?.input_tokens ?? 0,
        output: respuesta.usage?.output_tokens ?? 0,
      },
    };
  } catch (err) {
    console.error('[sesuveca/generarReporte]', err.message);
    return null;
  }
}

function construirContexto({ experimento, datos, cobertura, periodo, enfoque }) {
  const fmt = (f) => (f
    ? new Date(f).toLocaleDateString('es', { day: '2-digit', month: 'long', year: 'numeric' })
    : 'el inicio del experimento');

  const bloques = [
    `EXPERIMENTO: ${experimento.nombre} (proyecto ${experimento.proyecto_nombre})`,
    `PERÍODO: desde ${fmt(periodo.desde)} hasta ${fmt(periodo.hasta)}`,
    experimento.hipotesis
      ? `HIPÓTESIS: ${experimento.hipotesis}`
      : 'HIPÓTESIS: no hay ninguna cargada. No inventes cuál podría ser.',
  ];

  if (enfoque) {
    bloques.push(`\nENFOQUE PEDIDO PARA ESTA VERSIÓN: ${enfoque}`);
  }

  const cr = datos.criterios;
  if (cr?.total) {
    bloques.push(
      `\nCRITERIOS DE ÉXITO (${cr.cumplidos} de ${cr.evaluables} cumplidos, calculado):\n`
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

  for (const p of datos.pruebas ?? []) {
    const partes = [`\nPRUEBA "${p.prueba}"`];

    if (p.estadisticas?.length) {
      partes.push('Estadística del período:\n' + p.estadisticas.map((e) => (
        `· ${e.label}${e.unidad ? ` (${e.unidad})` : ''}: promedio ${e.promedio}, `
        + `mín ${e.minimo}, máx ${e.maximo}, sobre ${e.n} mediciones`
      )).join('\n'));
    }

    if (p.ejecuciones?.length) {
      partes.push('Corridas:\n' + p.ejecuciones.map((e) => {
        const cond = Object.entries(e.condiciones ?? {})
          .map(([k, v]) => `${k.replace(/_/g, ' ')} ${v}`).join(', ') || 'sin condiciones';
        const medidas = Object.entries(e.campos ?? {})
          .map(([k, v]) => `${k} ${v}`).join(', ') || 'sin mediciones';
        return `· #${e.numero} [${e.estado}] ${cond} → ${medidas}`;
      }).join('\n'));
    }

    if (partes.length > 1) bloques.push(partes.join('\n'));
  }

  if (datos.notas?.length) {
    bloques.push(
      '\nOBSERVACIONES DE LOS OPERADORES (textuales, del período):\n'
      + datos.notas.slice(0, 12).map((n) => (
        `· ${n.operador}${n.prueba_nombre ? ` (${n.prueba_nombre})` : ''}: ${n.nota}`
      )).join('\n'),
    );
  }

  if (datos.operadores?.length) {
    bloques.push(
      '\nQUIÉN REGISTRÓ:\n'
      + datos.operadores.map((o) => `· ${o.nombre}: ${o.registros} aportes`).join('\n'),
    );
  }

  bloques.push(
    `\nBASE DEL REPORTE: ${cobertura.base.aportes} aportes de `
    + `${cobertura.base.operadores} persona(s), ${cobertura.base.ejecuciones} corridas.`,
  );

  if (cobertura.huecos.length) {
    bloques.push(
      '\nQUEDÓ SIN PROCESAR (no lo listes en hallazgos; pesalo en la confianza):\n'
      + cobertura.huecos.map((h) => `· ${h.texto}`).join('\n'),
    );
  } else {
    bloques.push('\nNo quedó nada sin procesar.');
  }

  return bloques.join('\n');
}
