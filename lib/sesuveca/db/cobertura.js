import { one } from './client.js';

/**
 * Sobre qué se apoya un reporte, y qué quedó afuera.
 *
 * Es un CÁLCULO, no una lectura del modelo: conteos de lo que entró y de lo que
 * está en vuelo. Va dentro del reporte y viaja hasta el export.
 *
 * Existe porque aprobar un reporte sin saber qué falta procesar es firmar una
 * foto incompleta creyéndola completa. La alternativa —bloquear la aprobación
 * mientras haya pendientes— sería peor: en una planta siempre hay algo en
 * vuelo, así que empujaría a marcar cosas como revisadas sin revisarlas solo
 * para destrabar el reporte.
 *
 * Acá no se bloquea nada. Se declara.
 */

export async function calcularCobertura({ experimentoId, desde = null, hasta = null }) {
  const r = await one(
    `SELECT
       -- Lo que SÍ entró en el período
       (SELECT count(*) FROM sesuveca.registro g
         WHERE g.experimento_id = $1
           AND ($2::timestamptz IS NULL OR g.registrado_en >= $2)
           AND ($3::timestamptz IS NULL OR g.registrado_en <= $3))   AS aportes,
       (SELECT count(DISTINCT g.operador_id) FROM sesuveca.registro g
         WHERE g.experimento_id = $1
           AND ($2::timestamptz IS NULL OR g.registrado_en >= $2)
           AND ($3::timestamptz IS NULL OR g.registrado_en <= $3))   AS operadores,
       (SELECT count(*) FROM sesuveca.ejecucion e
         JOIN sesuveca.prueba p ON p.id = e.prueba_id
         WHERE p.experimento_id = $1)                                AS ejecuciones,
       (SELECT count(*) FROM sesuveca.ejecucion e
         JOIN sesuveca.prueba p ON p.id = e.prueba_id
         WHERE p.experimento_id = $1 AND e.estado = 'en_curso')      AS en_curso,

       -- Lo que quedó AFUERA
       (SELECT count(*) FROM sesuveca.adjunto a
         JOIN sesuveca.registro g ON g.id = a.registro_id
         WHERE g.experimento_id = $1 AND a.estado = 'pendiente')     AS adjuntos_sin_revisar,
       (SELECT count(*) FROM sesuveca.ejecucion e
         JOIN sesuveca.prueba p ON p.id = e.prueba_id
         WHERE p.experimento_id = $1
           AND e.estado IN ('completa','parcial')
           AND e.validada_en IS NULL)                                AS sin_validar,
       (SELECT count(*) FROM sesuveca.feedback f
         WHERE f.experimento_id = $1
           AND f.sugerencia_estado = 'pendiente')                    AS sugerencias_abiertas`,
    [experimentoId, desde, hasta],
  );

  const n = (k) => Number(r?.[k] ?? 0);

  const huecos = [];

  // Es el hueco más importante: el contenido de un archivo sin revisar NO está
  // en el reporte, aunque el archivo ya se haya leído.
  if (n('adjuntos_sin_revisar')) {
    huecos.push({
      tipo: 'adjuntos',
      cantidad: n('adjuntos_sin_revisar'),
      texto: `${n('adjuntos_sin_revisar')} ${n('adjuntos_sin_revisar') === 1
        ? 'archivo sin revisar: su contenido no está en este reporte'
        : 'archivos sin revisar: su contenido no está en este reporte'}`,
      donde: 'resumen',
    });
  }

  if (n('en_curso')) {
    huecos.push({
      tipo: 'en_curso',
      cantidad: n('en_curso'),
      texto: `${n('en_curso')} ${n('en_curso') === 1
        ? 'ejecución todavía en curso'
        : 'ejecuciones todavía en curso'}`,
      donde: 'pruebas',
    });
  }

  if (n('sin_validar')) {
    huecos.push({
      tipo: 'sin_validar',
      cantidad: n('sin_validar'),
      texto: `${n('sin_validar')} ${n('sin_validar') === 1
        ? 'corrida cerrada sin validar'
        : 'corridas cerradas sin validar'}`,
      donde: 'pruebas',
    });
  }

  if (n('sugerencias_abiertas')) {
    huecos.push({
      tipo: 'sugerencias',
      cantidad: n('sugerencias_abiertas'),
      texto: `${n('sugerencias_abiertas')} ${n('sugerencias_abiertas') === 1
        ? 'sugerencia de feedback sin resolver'
        : 'sugerencias de feedback sin resolver'}`,
      donde: 'feedback',
    });
  }

  return {
    base: {
      aportes: n('aportes'),
      operadores: n('operadores'),
      ejecuciones: n('ejecuciones'),
    },
    // Los totales se guardan con el reporte para poder detectar después si
    // quedó viejo.
    totales: { aportes: n('aportes'), ejecuciones: n('ejecuciones') },
    huecos,
    completo: huecos.length === 0,
  };
}
