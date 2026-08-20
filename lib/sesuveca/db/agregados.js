import { rows, one } from './client.js';
import { camposDelExperimento } from './pruebas.js';

/**
 * Agregación de registros — la razón por la que existe Postgres en este proyecto.
 *
 * El modelo NUNCA recibe registros crudos: recibe promedios, desvíos, series y
 * conteos calculados acá. Con ~15.000 registros al año y un techo de ~8.000
 * caracteres de contexto, mandarle las filas es imposible; y calcular esto en
 * JS sobre N lecturas era justamente lo que Redis no podía hacer barato
 * (docs/sesuveca-decision-persistencia.md §5 y §11).
 *
 * La estadística se calcula POR PRUEBA, no por experimento. Cada prueba tiene su
 * propio template, así que promediar "resistencia en kgf" junto con "horas de
 * secado" daría un número sin significado. Los conteos y las notas sí quedan a
 * nivel experimento: son transversales.
 *
 * Sobre inyección SQL: los nombres de campo salen del template y son dinámicos,
 * así que NUNCA se interpolan en el string. Viajan como parámetro `text[]` y
 * Postgres los resuelve con `unnest` + el operador `->`, que toma la clave como
 * valor y no como identificador.
 */

// Se valida igual, aunque `normalizarCampos` ya restringe la forma: si alguna
// vez entra un id por otra vía, acá se corta antes de llegar a la consulta.
const ID_VALIDO = /^[a-z0-9_]{1,40}$/;

function idsNumericos(campos) {
  return (campos ?? [])
    .filter((c) => c.tipo === 'numero' && ID_VALIDO.test(c.id))
    .map((c) => c.id);
}

/** Conteos y cobertura del período: cuántos registros, quiénes, desde cuándo. */
export async function resumenExperimento({ experimentoId, desde = null, hasta = null }) {
  return one(
    `SELECT count(*)                              AS registros,
            count(DISTINCT r.operador_id)         AS operadores,
            count(DISTINCT r.ejecucion_id)        AS ejecuciones_tocadas,
            min(r.registrado_en)                  AS primer_registro,
            max(r.registrado_en)                  AS ultimo_registro,
            count(*) FILTER (WHERE r.nota IS NOT NULL) AS con_nota,
            count(DISTINCT date_trunc('day', r.registrado_en)) AS dias_con_registro
     FROM sesuveca.registro r
     WHERE r.experimento_id = $1
       AND ($2::timestamptz IS NULL OR r.registrado_en >= $2)
       AND ($3::timestamptz IS NULL OR r.registrado_en <= $3)`,
    [experimentoId, desde, hasta],
  );
}

/**
 * Estadística por campo numérico de UNA prueba: n, promedio, mínimo, máximo,
 * desvío.
 *
 * El CASE devuelve NULL cuando el valor no es un número —los agregados ignoran
 * NULLs— en vez de castear directo, que reventaría la consulta entera si un
 * solo registro tuviera texto donde se esperaba un número.
 */
export async function estadisticasPorCampo({ pruebaId, campos, desde = null, hasta = null }) {
  const ids = idsNumericos(campos);
  if (!ids.length) return [];

  const resultado = await rows(
    `WITH datos AS (
       SELECT r.valores
       FROM sesuveca.registro r
       JOIN sesuveca.ejecucion e ON e.id = r.ejecucion_id
       WHERE e.prueba_id = $1
         AND ($2::timestamptz IS NULL OR r.registrado_en >= $2)
         AND ($3::timestamptz IS NULL OR r.registrado_en <= $3)
     ),
     valores AS (
       SELECT f.campo,
              CASE WHEN jsonb_typeof(d.valores -> f.campo) = 'number'
                   THEN (d.valores ->> f.campo)::numeric END AS v
       FROM unnest($4::text[]) AS f(campo)
       CROSS JOIN datos d
     )
     SELECT campo,
            count(v)                        AS n,
            round(avg(v), 4)                AS promedio,
            min(v)                          AS minimo,
            max(v)                          AS maximo,
            round(stddev_samp(v), 4)        AS desvio
     FROM valores
     GROUP BY campo
     ORDER BY campo`,
    [pruebaId, desde, hasta, ids],
  );

  // Los numeric de Postgres llegan como string por el driver: se convierten acá
  // para que el modelo y la UI reciban números y no texto.
  return resultado.map((r) => ({
    campo: r.campo,
    n: Number(r.n),
    promedio: r.promedio === null ? null : Number(r.promedio),
    minimo: r.minimo === null ? null : Number(r.minimo),
    maximo: r.maximo === null ? null : Number(r.maximo),
    desvio: r.desvio === null ? null : Number(r.desvio),
  }));
}

/**
 * Comparación entre ejecuciones de una prueba.
 *
 * Es la vista que el mockup pide sin nombrarla: "la #3 a 160 bar falló, la #4 a
 * 180 bar cumplió". Aislar el efecto de una condición exige poder mirar las
 * corridas una al lado de la otra, no un promedio que las mezcla.
 */
export async function comparativaDeEjecuciones({ pruebaId, campos }) {
  const ids = idsNumericos(campos);

  const resultado = await rows(
    `WITH datos AS (
       SELECT e.id, e.numero, e.condiciones, e.estado, r.valores
       FROM sesuveca.ejecucion e
       LEFT JOIN sesuveca.registro r ON r.ejecucion_id = e.id
       WHERE e.prueba_id = $1
     ),
     valores AS (
       SELECT d.id, d.numero, d.condiciones, d.estado,
              f.campo,
              CASE WHEN jsonb_typeof(d.valores -> f.campo) = 'number'
                   THEN (d.valores ->> f.campo)::numeric END AS v
       FROM datos d
       LEFT JOIN unnest($2::text[]) AS f(campo) ON true
     )
     SELECT id, numero, condiciones, estado, campo,
            count(v)         AS n,
            round(avg(v), 4) AS promedio
     FROM valores
     GROUP BY id, numero, condiciones, estado, campo
     ORDER BY numero`,
    [pruebaId, ids],
  );

  const porEjecucion = new Map();

  for (const r of resultado) {
    if (!porEjecucion.has(r.id)) {
      porEjecucion.set(r.id, {
        ejecucionId: r.id,
        numero: r.numero,
        condiciones: r.condiciones,
        estado: r.estado,
        campos: {},
      });
    }
    if (r.campo !== null && Number(r.n) > 0) {
      porEjecucion.get(r.id).campos[r.campo] = Number(r.promedio);
    }
  }

  return [...porEjecucion.values()];
}

const GRANULARIDADES = { dia: 'day', semana: 'week', mes: 'month' };

/**
 * Serie temporal: promedio de cada campo de una prueba por período.
 *
 * Es lo que permite responder "cómo viene la semana" sin leer los registros —
 * el caso que motivó todo el proyecto (el informe llegaba con 15 días de atraso).
 */
export async function seriePorPeriodo({
  pruebaId,
  campos,
  granularidad = 'dia',
  desde = null,
  hasta = null,
}) {
  const ids = idsNumericos(campos);
  const unidad = GRANULARIDADES[granularidad] ?? 'day';

  const resultado = await rows(
    `WITH datos AS (
       SELECT r.valores, date_trunc($5, r.registrado_en) AS periodo
       FROM sesuveca.registro r
       JOIN sesuveca.ejecucion e ON e.id = r.ejecucion_id
       WHERE e.prueba_id = $1
         AND ($2::timestamptz IS NULL OR r.registrado_en >= $2)
         AND ($3::timestamptz IS NULL OR r.registrado_en <= $3)
     ),
     valores AS (
       SELECT d.periodo,
              f.campo,
              CASE WHEN jsonb_typeof(d.valores -> f.campo) = 'number'
                   THEN (d.valores ->> f.campo)::numeric END AS v
       FROM datos d
       LEFT JOIN unnest($4::text[]) AS f(campo) ON true
     )
     SELECT periodo,
            campo,
            count(v)          AS n,
            round(avg(v), 4)  AS promedio
     FROM valores
     GROUP BY periodo, campo
     ORDER BY periodo, campo`,
    [pruebaId, desde, hasta, ids, unidad],
  );

  // Se pivotea a una fila por período con los campos adentro: es más compacto
  // para el prompt y más directo de graficar.
  const porPeriodo = new Map();

  for (const r of resultado) {
    const clave = r.periodo instanceof Date ? r.periodo.toISOString() : String(r.periodo);
    if (!porPeriodo.has(clave)) porPeriodo.set(clave, { periodo: clave, registros: 0, campos: {} });

    const entrada = porPeriodo.get(clave);
    if (r.campo === null) {
      entrada.registros = Number(r.n);
    } else if (Number(r.n) > 0) {
      entrada.campos[r.campo] = Number(r.promedio);
    }
  }

  return [...porPeriodo.values()];
}

/** Actividad por operador — sirve para ver quién está registrando y quién no. */
export async function actividadPorOperador({ experimentoId, desde = null, hasta = null }) {
  const resultado = await rows(
    `SELECT u.id, u.nombre,
            count(*)             AS registros,
            max(r.registrado_en) AS ultimo
     FROM sesuveca.registro r
     JOIN sesuveca.usuario u ON u.id = r.operador_id
     WHERE r.experimento_id = $1
       AND ($2::timestamptz IS NULL OR r.registrado_en >= $2)
       AND ($3::timestamptz IS NULL OR r.registrado_en <= $3)
     GROUP BY u.id, u.nombre
     ORDER BY count(*) DESC`,
    [experimentoId, desde, hasta],
  );

  return resultado.map((r) => ({ ...r, registros: Number(r.registros) }));
}

/**
 * Las notas del período. Van aparte de los números porque son lo que P11
 * anticipó como principal: mientras los campos estructurados no estén
 * definidos (P13), el texto libre es el grueso de lo que carga el operador.
 *
 * Se incluye a qué ejecución pertenecen —o ninguna, si es una incidencia
 * suelta— porque una nota sin contexto de corrida no se puede interpretar.
 */
export async function notasDelPeriodo({ experimentoId, desde = null, hasta = null, limit = 60 }) {
  return rows(
    `SELECT r.nota, r.tipo, r.registrado_en, u.nombre AS operador,
            e.numero AS ejecucion_numero, p.nombre AS prueba_nombre
     FROM sesuveca.registro r
     JOIN sesuveca.usuario u ON u.id = r.operador_id
     LEFT JOIN sesuveca.ejecucion e ON e.id = r.ejecucion_id
     LEFT JOIN sesuveca.prueba p ON p.id = e.prueba_id
     WHERE r.experimento_id = $1
       AND r.nota IS NOT NULL
       AND ($2::timestamptz IS NULL OR r.registrado_en >= $2)
       AND ($3::timestamptz IS NULL OR r.registrado_en <= $3)
     ORDER BY r.registrado_en DESC
     LIMIT $4`,
    [experimentoId, desde, hasta, Math.min(Number(limit) || 60, 200)],
  );
}

/**
 * Todo lo que necesita un informe, en una sola llamada.
 *
 * Devuelve SOLO agregados: es lo que se le pasa al modelo. Ningún registro
 * individual sale de acá, salvo las notas, que son el dato en sí.
 *
 * La estadística viene agrupada por prueba, que es la única forma en que los
 * promedios significan algo.
 */
export async function contextoDeInforme({ experimentoId, desde = null, hasta = null }) {
  const pruebas = await camposDelExperimento(experimentoId);

  const [resumen, operadores, notas, porPrueba] = await Promise.all([
    resumenExperimento({ experimentoId, desde, hasta }),
    actividadPorOperador({ experimentoId, desde, hasta }),
    notasDelPeriodo({ experimentoId, desde, hasta }),
    Promise.all(
      pruebas.map(async (p) => {
        const [estadisticas, serie, ejecuciones] = await Promise.all([
          estadisticasPorCampo({ pruebaId: p.pruebaId, campos: p.campos, desde, hasta }),
          seriePorPeriodo({
            pruebaId: p.pruebaId, campos: p.campos, granularidad: 'dia', desde, hasta,
          }),
          comparativaDeEjecuciones({ pruebaId: p.pruebaId, campos: p.campos }),
        ]);

        const etiqueta = (id) => p.campos.find((c) => c.id === id);

        return {
          pruebaId: p.pruebaId,
          prueba: p.pruebaNombre,
          // Se agrega label y unidad para que el modelo hable de "Temperatura
          // (°C)" y no de "temp".
          estadisticas: estadisticas.map((e) => ({
            ...e,
            label: etiqueta(e.campo)?.label ?? e.campo,
            unidad: etiqueta(e.campo)?.unidad ?? null,
          })),
          serie,
          ejecuciones,
        };
      }),
    ),
  ]);

  return {
    periodo: { desde, hasta },
    resumen: {
      registros: Number(resumen?.registros ?? 0),
      operadores: Number(resumen?.operadores ?? 0),
      ejecucionesTocadas: Number(resumen?.ejecuciones_tocadas ?? 0),
      diasConRegistro: Number(resumen?.dias_con_registro ?? 0),
      conNota: Number(resumen?.con_nota ?? 0),
      primerRegistro: resumen?.primer_registro ?? null,
      ultimoRegistro: resumen?.ultimo_registro ?? null,
    },
    pruebas: porPrueba,
    operadores,
    notas,
  };
}
