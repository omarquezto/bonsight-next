import { listExperimentos, getExperimento } from '../db/experimentos.js';
import { camposDelExperimento } from '../db/pruebas.js';
import { evaluarCriterios } from '../db/criterios.js';
import { contextoDeInforme } from '../db/agregados.js';
import { contextoDeAnomalias } from '../db/anomalias.js';
import {
  buscarAprendizajes,
  addAprendizaje,
  aprendizajesPorProyecto,
} from '../knowledge/aprendizajes.js';
import { getDigest } from '../knowledge/documentos.js';

/**
 * Tools del asistente.
 *
 * Todas devuelven AGREGADOS, nunca registros crudos: el modelo tiene un techo
 * de contexto y 15.000 registros no entran. La agregación pasa en SQL
 * (lib/sesuveca/db/agregados.js) y acá solo se le da forma.
 */

export const TOOLS = [
  {
    name: 'list_experiments',
    description:
      'Lista los experimentos con su proyecto, cuántos registros tienen y cuándo fue el último. '
      + 'Usalo cuando no sepas sobre cuál te están preguntando, o para comparar actividad entre corridas.',
    input_schema: {
      type: 'object',
      properties: {
        estado: {
          type: 'string',
          enum: ['activo', 'pausado', 'cerrado', 'todos'],
          description: 'Por defecto, activo.',
        },
      },
    },
  },
  {
    name: 'query_experiment_records',
    description:
      'Trae los datos agregados de un experimento en un período. Viene agrupado POR PRUEBA: '
      + 'cada prueba trae su estadística por campo numérico (promedio, mínimo, máximo, desvío), '
      + 'su serie diaria y la comparativa entre sus ejecuciones. Además, a nivel experimento: '
      + 'cantidad de registros, actividad por operador y las notas de los operadores. '
      + 'Es la única fuente de datos reales — usalo SIEMPRE antes de afirmar algo sobre un experimento. '
      + 'Para aislar el efecto de una condición, mirá la comparativa de ejecuciones: '
      + 'promediar entre corridas con condiciones distintas esconde justamente lo que se quiere ver.',
    input_schema: {
      type: 'object',
      properties: {
        experimentoId: { type: 'string', description: 'Id del experimento.' },
        dias: {
          type: 'number',
          description: 'Cuántos días hacia atrás mirar desde hoy. Por defecto 7. Máximo 365.',
        },
      },
      required: ['experimentoId'],
    },
  },
  {
    name: 'check_anomalies',
    description:
      'Busca valores recientes que se alejan de lo habitual en ese experimento, y avisa si el '
      + 'experimento dejó de recibir registros. Usalo cuando pregunten si hay algo raro, o '
      + 'antes de cerrar un informe, para no dejar pasar un desvío. '
      + 'IMPORTANTE: lo que devuelve son SOSPECHAS estadísticas, no problemas confirmados — '
      + 'un valor atípico puede ser perfectamente correcto. Presentalo como algo a revisar. '
      + 'También devuelve `faltantes`: campos requeridos que quedaron sin cargar. Eso NO es '
      + 'estadística ni sospecha, es un hueco verificable — pero tampoco bloquea nada.',
    input_schema: {
      type: 'object',
      properties: {
        experimentoId: { type: 'string' },
      },
      required: ['experimentoId'],
    },
  },
  {
    name: 'check_success_criteria',
    description:
      'Devuelve los criterios de éxito del experimento y CUÁNTOS SE CUMPLEN, calculado sobre '
      + 'los registros cargados. Usalo antes de decir si un experimento va bien o mal, y '
      + 'siempre que la pregunta toque objetivos, metas o la hipótesis. '
      + 'No estimes vos el cumplimiento: el número sale de acá. Si el experimento no tiene '
      + 'criterios cargados, decilo — no compares contra un objetivo que nadie definió.',
    input_schema: {
      type: 'object',
      properties: {
        experimentoId: { type: 'string' },
      },
      required: ['experimentoId'],
    },
  },
  {
    name: 'search_knowledge',
    description:
      'Busca en lo que ya se sabe: aprendizajes registrados y documentos cargados '
      + '(informes de proyecto, notas de proceso). Usalo cuando la pregunta apunte al pasado '
      + '—"¿qué pasó la última vez que usamos ese aglomerante?"— o cuando algo en los datos '
      + 'necesite contexto que no está en los números.',
    input_schema: {
      type: 'object',
      properties: {
        consulta: { type: 'string', description: 'Palabras clave a buscar.' },
        proyectoId: { type: 'string', description: 'Opcional: limitar a un proyecto.' },
      },
      required: ['consulta'],
    },
  },
  {
    name: 'compare_projects',
    description:
      'Devuelve los aprendizajes agrupados por proyecto para detectar lo que se repite entre '
      + 'corridas distintas. Usalo cuando pregunten si algo aprendido en un proyecto aplica a otro '
      + '(los cuatro comparten materia prima y etapas de proceso).',
    input_schema: { type: 'object', properties: {} },
  },
  {
    name: 'save_learning',
    description:
      'Guarda algo que conviene recordar más allá de esta conversación: una relación causa-efecto, '
      + 'un insumo que resultó inviable, una condición de proceso que funcionó. '
      + 'Guardá solo lo que se sostiene en datos o en una nota del operador, nunca una suposición tuya.',
    input_schema: {
      type: 'object',
      properties: {
        contenido: { type: 'string', description: 'El aprendizaje, en una o dos frases.' },
        proyectoId: { type: 'string' },
        experimentoId: { type: 'string' },
        impacto: { type: 'string', enum: ['alto', 'medio', 'bajo'] },
      },
      required: ['contenido'],
    },
  },
  {
    name: 'present_report',
    description:
      'Presenta el informe con formato estructurado. OBLIGATORIO después de query_experiment_records. '
      + 'Nunca respondas con texto plano cuando tenés datos: este es el entregable que reemplaza al '
      + 'informe de 15 días.',
    input_schema: {
      type: 'object',
      properties: {
        titulo: { type: 'string' },
        periodo: { type: 'string', description: 'Ej. "últimos 7 días".' },
        estado: {
          type: 'string',
          enum: ['normal', 'atencion', 'critico'],
          description: 'atencion o critico si hay algo que la gerencia tiene que mirar ya.',
        },
        titular: {
          type: 'string',
          description: 'Una frase con lo más importante. Es lo único que algunos van a leer.',
        },
        metricas: {
          type: 'array',
          description: 'Los números que importan, con su unidad.',
          items: {
            type: 'object',
            properties: {
              label: { type: 'string' },
              valor: { type: 'string' },
              detalle: { type: 'string', description: 'Rango, desvío o comparación. Opcional.' },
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
          description: 'Qué haría falta hacer. Vacío si los datos no alcanzan para recomendar nada.',
          items: { type: 'string' },
        },
        confianza: {
          type: 'string',
          enum: ['alta', 'media', 'baja'],
          description: 'Baja si hay pocos registros o cubren pocos días. Sé honesto acá.',
        },
        base: {
          type: 'string',
          description: 'Sobre cuántos registros, de cuántos operadores y cuántos días se apoya esto.',
        },
      },
      required: ['titulo', 'titular', 'estado', 'confianza'],
    },
  },
];

const MAX_DIAS = 365;

export async function ejecutarTool(nombre, input) {
  if (nombre === 'list_experiments') {
    const estado = input?.estado === 'todos' ? null : (input?.estado ?? 'activo');
    const experimentos = await listExperimentos({ estado });

    return {
      experimentos: experimentos.map((e) => ({
        id: e.id,
        nombre: e.nombre,
        proyecto: e.proyecto_nombre,
        estado: e.estado,
        registros: Number(e.registros_count),
        ultimoRegistro: e.ultimo_registro,
      })),
    };
  }

  if (nombre === 'query_experiment_records') {
    const { experimentoId } = input ?? {};
    if (!experimentoId) return { error: 'Falta experimentoId.' };

    const experimento = await getExperimento(experimentoId);
    if (!experimento) return { error: 'No existe ese experimento.' };

    const dias = Math.min(Math.max(Number(input?.dias) || 7, 1), MAX_DIAS);
    const desde = new Date(Date.now() - dias * 86_400_000).toISOString();

    const contexto = await contextoDeInforme({ experimentoId, desde });

    // Si no hay nada, se dice explícitamente: sin esto el modelo tiende a
    // rellenar el vacío con conclusiones que no se sostienen.
    if (contexto.resumen.registros === 0) {
      return {
        experimento: { id: experimento.id, nombre: experimento.nombre },
        sinDatos: true,
        mensaje: `No hay ningún registro en los últimos ${dias} días.`,
      };
    }

    return {
      experimento: {
        id: experimento.id,
        nombre: experimento.nombre,
        proyecto: experimento.proyecto_nombre,
      },
      diasConsultados: dias,
      ...contexto,
    };
  }

  if (nombre === 'check_anomalies') {
    const { experimentoId } = input ?? {};
    if (!experimentoId) return { error: 'Falta experimentoId.' };

    const experimento = await getExperimento(experimentoId);
    if (!experimento) return { error: 'No existe ese experimento.' };

    const contexto = await contextoDeAnomalias({ experimentoId });

    if (!contexto.desvios.length && !contexto.silencio.length && !contexto.faltantes.length) {
      const pruebas = await camposDelExperimento(experimentoId);
      const hayNumericos = pruebas.some((p) => p.campos.some((c) => c.tipo === 'numero'));

      return {
        sinAnomalias: true,
        // Se distingue "no hay desvíos" de "no alcanzan los datos para saberlo":
        // sin esta aclaración el modelo reporta normalidad donde hay ignorancia.
        nota: hayNumericos
          ? 'Sin desvíos detectados. Puede ser que no los haya, o que todavía no haya '
            + 'suficiente historia para calcularlos.'
          : 'Ninguna prueba de este experimento tiene campos numéricos configurados, '
            + 'así que no hay nada que comparar estadísticamente.',
      };
    }

    return contexto;
  }

  if (nombre === 'check_success_criteria') {
    const { experimentoId } = input ?? {};
    if (!experimentoId) return { error: 'Falta experimentoId.' };

    const experimento = await getExperimento(experimentoId);
    if (!experimento) return { error: 'No existe ese experimento.' };

    const evaluacion = await evaluarCriterios(experimentoId);

    if (!evaluacion.total) {
      return {
        sinCriterios: true,
        nota: 'Este experimento no tiene criterios de éxito cargados. No inventes uno '
          + 'ni supongas contra qué se compara: decí que no están definidos.',
      };
    }

    return {
      experimento: { id: experimento.id, nombre: experimento.nombre },
      hipotesis: experimento.hipotesis,
      ...evaluacion,
      nota: 'El cumplimiento está CALCULADO sobre los registros, no interpretado. '
        + 'Un criterio con `cumplido: null` no está incumplido: todavía no hay datos '
        + 'para evaluarlo, y esa diferencia importa. Los criterios con `evaluable: false` '
        + 'no tienen umbral numérico y hay que leerlos a mano.',
    };
  }

  if (nombre === 'search_knowledge') {
    const consulta = input?.consulta;
    if (!consulta) return { error: 'Falta la consulta.' };

    const aprendizajes = await buscarAprendizajes(consulta, {
      proyectoId: input?.proyectoId ?? null,
    });

    // El digest documental se manda recortado: entero puede ser de 40.000
    // caracteres y no entra junto con todo lo demás del contexto.
    const digest = await getDigest();

    return {
      aprendizajes: aprendizajes.map((a) => ({
        contenido: a.contenido,
        impacto: a.impacto,
        origen: a.origen,
        fecha: a.createdAt,
      })),
      documentos: digest ? digest.slice(0, 6000) : null,
      sinResultados: aprendizajes.length === 0 && !digest,
    };
  }

  if (nombre === 'compare_projects') {
    return { porProyecto: await aprendizajesPorProyecto() };
  }

  if (nombre === 'save_learning') {
    if (!input?.contenido) return { error: 'Falta el contenido.' };

    try {
      const aprendizaje = await addAprendizaje({
        contenido: input.contenido,
        proyectoId: input.proyectoId ?? null,
        experimentoId: input.experimentoId ?? null,
        impacto: input.impacto ?? 'medio',
        origen: 'informe',
      });
      return { ok: true, id: aprendizaje.id };
    } catch (err) {
      return { error: err.message };
    }
  }

  // present_report no ejecuta nada: su input ES el resultado, y el cliente lo
  // renderiza. Se devuelve un acuse para cerrar el turno de la tool.
  if (nombre === 'present_report') {
    return { ok: true };
  }

  return { error: `Tool desconocida: ${nombre}` };
}
