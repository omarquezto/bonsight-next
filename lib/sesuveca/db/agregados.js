import { rows, one } from './client.js';

/**
 * Agregación de registros — la razón por la que existe Postgres en este proyecto.
 *
 * El modelo NUNCA recibe registros crudos: recibe promedios, desvíos, series y
 * conteos calculados acá. Con ~15.000 registros al año y un techo de ~8.000
 * caracteres de contexto, mandarle las filas es imposible; y calcular esto en
 * JS sobre N lecturas era justamente lo que Redis no podía hacer barato
 * (docs/sesuveca-decision-persistencia.md §5 y §11).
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
            min(r.registrado_en)                  AS primer_registro,
            max(r.registrado_en)                  AS ultimo_registro,
            count(*) FILTER (WHERE r.nota IS NOT NULL) AS con_nota,
            count(DISTINCT date_trunc('day', r.registrado_en)) AS dias_con_registro
     FROM registro r
     WHERE r.experimento_id = $1
       AND ($2::timestamptz IS NULL OR r.registrado_en >= $2)
       AND ($3::timestamptz IS NULL OR r.registrado_en <= $3)`,
    [experimentoId, desde, hasta],
  );
}

/**
 * Estadística por campo numérico: n, promedio, mínimo, máximo, desvío.
 *
 * El CASE devuelve NULL cuando el valor no es un número —los agregados ignoran
 * NULLs— en vez de castear directo, que reventaría la consulta entera si un
 * solo registro tuviera texto donde se esperaba un número.
 */
export async function estadisticasPorCampo({ experimentoId, campos, desde = null, hasta = null }) {
  const ids = idsNumericos(campos);
  if (!ids.length) return [];

  const resultado = await rows(
    `WITH datos AS (
       SELECT r.valores
       FROM registro r
       WHERE r.experimento_id = $1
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
    [experimentoId, desde, hasta, ids],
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

const GRANULARIDADES = { dia: 'day', semana: 'week', mes: 'month' };

/**
 * Serie temporal: promedio de cada campo por período.
 *
 * Es lo que permite responder "cómo viene la semana" sin leer los registros —
 * el caso que motivó todo el proyecto (el informe llegaba con 15 días de atraso).
 */
export async function seriePorPeriodo({
  experimentoId,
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
       FROM registro r
       WHERE r.experimento_id = $1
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
    [experimentoId, desde, hasta, ids, unidad],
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
     FROM registro r
     JOIN usuario u ON u.id = r.operador_id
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
 */
export async function notasDelPeriodo({ experimentoId, desde = null, hasta = null, limit = 60 }) {
  return rows(
    `SELECT r.nota, r.registrado_en, u.nombre AS operador
     FROM registro r
     JOIN usuario u ON u.id = r.operador_id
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
 */
export async function contextoDeInforme({ experimentoId, campos, desde = null, hasta = null }) {
  const [resumen, estadisticas, serie, operadores, notas] = await Promise.all([
    resumenExperimento({ experimentoId, desde, hasta }),
    estadisticasPorCampo({ experimentoId, campos, desde, hasta }),
    seriePorPeriodo({ experimentoId, campos, granularidad: 'dia', desde, hasta }),
    actividadPorOperador({ experimentoId, desde, hasta }),
    notasDelPeriodo({ experimentoId, desde, hasta }),
  ]);

  const etiqueta = (id) => campos?.find((c) => c.id === id);

  return {
    periodo: { desde, hasta },
    resumen: {
      registros: Number(resumen?.registros ?? 0),
      operadores: Number(resumen?.operadores ?? 0),
      diasConRegistro: Number(resumen?.dias_con_registro ?? 0),
      conNota: Number(resumen?.con_nota ?? 0),
      primerRegistro: resumen?.primer_registro ?? null,
      ultimoRegistro: resumen?.ultimo_registro ?? null,
    },
    // Se agrega label y unidad para que el modelo hable de "Temperatura (°C)"
    // y no de "temp".
    estadisticas: estadisticas.map((e) => ({
      ...e,
      label: etiqueta(e.campo)?.label ?? e.campo,
      unidad: etiqueta(e.campo)?.unidad ?? null,
    })),
    serie,
    operadores,
    notas,
  };
}
