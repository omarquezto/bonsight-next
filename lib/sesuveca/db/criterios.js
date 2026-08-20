import { one, rows } from './client.js';

/**
 * Criterios de éxito del experimento — y su evaluación.
 *
 * "2 de 3 criterios" tiene que ser un CÁLCULO, no una opinión del modelo. Por
 * eso el criterio se guarda evaluable: `campo` apunta a un campo numérico del
 * template de una prueba y {operador, umbral} definen cuándo se cumple. Todo lo
 * que sale de acá es determinístico y testeable.
 *
 * Semántica de "cumplido": el criterio se da por cumplido si AL MENOS UNA
 * ejecución lo alcanzó. Es lo que muestra el mockup —"la ejecución #4 cumple el
 * criterio de éxito"— y es lo que tiene sentido en planta: probar que algo se
 * puede lograr, no que se logre siempre. Que además sea repetible es otra
 * pregunta, y la responde la cantidad de ejecuciones que lo cumplen.
 *
 * Los criterios sin `campo` son válidos y se cuentan aparte, como NO evaluados.
 * Nunca se asumen cumplidos: el prompt tiene prohibido comparar contra
 * objetivos que nadie definió, y adivinar acá sería lo mismo por otra vía.
 */

const OPERADORES = ['>=', '<=', '>', '<', '=', 'entre'];
const MAX_DESCRIPCION = 500;

/**
 * Cuántas mediciones fallidas hacen falta para dar un criterio por INCUMPLIDO.
 *
 * Una sola medición que no alcanza el umbral no prueba que no se pueda: prueba
 * que esa vez no se logró. Marcarlo como "no cumple" sobre n=1 puede hacer que
 * se abandone una línea de trabajo por una corrida parcial — que es justo el
 * caso del costo por unidad en Briquetas, medido una vez sobre un lote piloto.
 *
 * Con dos corridas independientes fallando, ya hay algo que mirar.
 *
 * Para CUMPLIR alcanza con una: que algo se haya logrado una vez prueba que es
 * posible. La asimetría es a propósito — no cuesta lo mismo equivocarse en cada
 * dirección.
 */
const MIN_MEDICIONES_PARA_FALLAR = 2;

/**
 * ¿Es un número usable como umbral?
 *
 * No alcanza con `Number.isFinite(Number(x))`: `Number(null)` y `Number('')`
 * dan 0, que es finito. Sin este chequeo previo, un criterio sin umbral se
 * guardaba con umbral 0 y evaluaba contra cero en silencio.
 */
function esNumero(valor) {
  if (valor === null || valor === undefined || valor === '') return false;
  return Number.isFinite(Number(valor));
}

// ── Lectura ────────────────────────────────────────────────────────────────

export async function listCriterios(experimentoId) {
  return rows(
    `SELECT c.id, c.descripcion, c.campo, c.operador, c.umbral, c.umbral_max,
            c.orden, c.creado_en,
            c.prueba_id, p.nombre AS prueba_nombre
     FROM sesuveca.criterio_exito c
     LEFT JOIN sesuveca.prueba p ON p.id = c.prueba_id
     WHERE c.experimento_id = $1
     ORDER BY c.orden, c.creado_en`,
    [experimentoId],
  );
}

/**
 * Evalúa todos los criterios del experimento contra los registros cargados.
 *
 * El operador NO se interpola en el SQL: viaja como valor en la fila y se
 * resuelve con un CASE. Interpolarlo sería una puerta de inyección abierta
 * desde un campo que edita el usuario.
 *
 * El nombre del campo tampoco se interpola — se usa con el operador `->`, que
 * lo toma como valor y no como identificador (mismo criterio que agregados.js).
 */
export async function evaluarCriterios(experimentoId) {
  const resultado = await rows(
    `WITH medidas AS (
       SELECT c.id AS criterio_id,
              e.id AS ejecucion_id,
              e.numero,
              p.nombre AS prueba_nombre,
              CASE WHEN jsonb_typeof(r.valores -> c.campo) = 'number'
                   THEN (r.valores ->> c.campo)::numeric END AS v,
              c.operador, c.umbral, c.umbral_max
       FROM sesuveca.criterio_exito c
       JOIN sesuveca.prueba p
         ON p.experimento_id = c.experimento_id
        AND (c.prueba_id IS NULL OR p.id = c.prueba_id)
       JOIN sesuveca.ejecucion e ON e.prueba_id = p.id
       JOIN sesuveca.registro r ON r.ejecucion_id = e.id
       WHERE c.experimento_id = $1
         AND c.campo IS NOT NULL
         -- Una ejecución descartada no puede sostener un criterio: se descartó
         -- justamente porque la corrida no vale.
         AND e.estado <> 'descartada'
     ),
     cumplimiento AS (
       SELECT criterio_id, ejecucion_id, numero, prueba_nombre, v,
              CASE operador
                WHEN '>='   THEN v >= umbral
                WHEN '<='   THEN v <= umbral
                WHEN '>'    THEN v >  umbral
                WHEN '<'    THEN v <  umbral
                WHEN '='    THEN v =  umbral
                WHEN 'entre' THEN v >= umbral AND v <= umbral_max
              END AS cumple
       FROM medidas
       WHERE v IS NOT NULL
     )
     SELECT criterio_id,
            count(*)                                    AS mediciones,
            count(*) FILTER (WHERE cumple)              AS mediciones_ok,
            bool_or(cumple)                             AS cumplido,
            -- La mejor ejecución: la de menor número entre las que cumplen. Es
            -- la que se cita en la UI ("la ejecución #4 cumple el criterio").
            min(numero) FILTER (WHERE cumple)           AS primera_ok,
            max(numero) FILTER (WHERE cumple)           AS ultima_ok
     FROM cumplimiento
     GROUP BY criterio_id`,
    [experimentoId],
  );

  const porCriterio = new Map(resultado.map((r) => [r.criterio_id, r]));
  const criterios = await listCriterios(experimentoId);

  const detalle = criterios.map((c) => {
    const evaluable = c.campo !== null;
    const m = porCriterio.get(c.id);

    // Con pocas mediciones y ninguna que alcance, el criterio queda ABIERTO en
    // vez de incumplido: todavía no hay con qué concluir.
    const mediciones = Number(m?.mediciones ?? 0);
    const concluyente = m?.cumplido === true || mediciones >= MIN_MEDICIONES_PARA_FALLAR;

    return {
      id: c.id,
      descripcion: c.descripcion,
      pruebaId: c.prueba_id,
      pruebaNombre: c.prueba_nombre,
      campo: c.campo,
      operador: c.operador,
      umbral: c.umbral === null ? null : Number(c.umbral),
      umbralMax: c.umbral_max === null ? null : Number(c.umbral_max),
      evaluable,
      // `null` no es `false`: significa "todavía no hay con qué evaluarlo".
      // Mostrarlo como incumplido sería inventar un resultado.
      cumplido: evaluable && concluyente ? (m?.cumplido ?? null) : null,
      // Se distingue "no lo medimos" de "lo medimos poco y no alcanzó": lo
      // segundo es una señal, aunque todavía no sea una conclusión.
      insuficiente: evaluable && mediciones > 0 && !concluyente,
      mediciones,
      medicionesOk: Number(m?.mediciones_ok ?? 0),
      primeraEjecucionOk: m?.primera_ok ?? null,
      ultimaEjecucionOk: m?.ultima_ok ?? null,
    };
  });

  const evaluables = detalle.filter((d) => d.evaluable);

  return {
    total: detalle.length,
    evaluables: evaluables.length,
    // Sin datos suficientes queda fuera de la cuenta, no en contra.
    sinDatos: evaluables.filter((d) => d.cumplido === null).length,
    cumplidos: evaluables.filter((d) => d.cumplido === true).length,
    detalle,
  };
}

/**
 * Qué criterios cumple una ejecución puntual.
 *
 * Es lo que permite decir "la ejecución #4 cumple el criterio de éxito" en el
 * feed y en la Historia, sin volver a mirar el experimento entero.
 */
export async function evaluarEjecucion(ejecucionId) {
  return rows(
    `WITH medidas AS (
       SELECT c.id AS criterio_id, c.descripcion,
              CASE WHEN jsonb_typeof(r.valores -> c.campo) = 'number'
                   THEN (r.valores ->> c.campo)::numeric END AS v,
              c.operador, c.umbral, c.umbral_max
       FROM sesuveca.ejecucion e
       JOIN sesuveca.prueba p ON p.id = e.prueba_id
       JOIN sesuveca.criterio_exito c
         ON c.experimento_id = p.experimento_id
        AND (c.prueba_id IS NULL OR c.prueba_id = p.id)
       JOIN sesuveca.registro r ON r.ejecucion_id = e.id
       WHERE e.id = $1 AND c.campo IS NOT NULL
     )
     SELECT criterio_id, descripcion,
            max(v) AS valor,
            bool_or(
              CASE operador
                WHEN '>='    THEN v >= umbral
                WHEN '<='    THEN v <= umbral
                WHEN '>'     THEN v >  umbral
                WHEN '<'     THEN v <  umbral
                WHEN '='     THEN v =  umbral
                WHEN 'entre' THEN v >= umbral AND v <= umbral_max
              END
            ) AS cumple
     FROM medidas
     WHERE v IS NOT NULL
     GROUP BY criterio_id, descripcion`,
    [ejecucionId],
  );
}

// ── Escritura ──────────────────────────────────────────────────────────────

export async function crearCriterio({
  experimentoId,
  descripcion,
  pruebaId = null,
  campo = null,
  operador = null,
  umbral = null,
  umbralMax = null,
  orden = null,
  creadoPor = null,
}) {
  const limpia = String(descripcion ?? '').trim().slice(0, MAX_DESCRIPCION);
  if (!limpia) throw new Error('El criterio necesita una descripción.');

  // Se valida en JS además del CHECK de la base: el mensaje de un constraint de
  // Postgres no sirve para mostrarle a quien está cargando el criterio.
  const tieneCampo = campo !== null && campo !== undefined && campo !== '';
  if (tieneCampo) {
    if (!OPERADORES.includes(operador)) {
      throw new Error(`Operador inválido. Usá uno de: ${OPERADORES.join(', ')}.`);
    }
    if (!esNumero(umbral)) {
      throw new Error('Un criterio con campo necesita un umbral numérico.');
    }
    if (operador === 'entre' && !esNumero(umbralMax)) {
      throw new Error('El operador "entre" necesita un umbral máximo.');
    }
  }

  return one(
    `INSERT INTO sesuveca.criterio_exito
       (experimento_id, prueba_id, descripcion, campo, operador, umbral, umbral_max,
        orden, creado_por)
     VALUES ($1, $2, $3, $4, $5, $6, $7,
             coalesce($8, (SELECT coalesce(max(orden), 0) + 1
                           FROM sesuveca.criterio_exito WHERE experimento_id = $1)),
             $9)
     RETURNING id, descripcion, campo, operador, umbral, umbral_max, orden`,
    [
      experimentoId,
      pruebaId,
      limpia,
      tieneCampo ? campo : null,
      tieneCampo ? operador : null,
      tieneCampo ? Number(umbral) : null,
      tieneCampo && operador === 'entre' ? Number(umbralMax) : null,
      orden,
      creadoPor,
    ],
  );
}

export async function borrarCriterio(id) {
  await one('DELETE FROM sesuveca.criterio_exito WHERE id = $1 RETURNING id', [id]);
}
