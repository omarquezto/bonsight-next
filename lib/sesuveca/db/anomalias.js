import { rows } from './client.js';

/**
 * Detección de desvíos (RF-12).
 *
 * Compara los registros recientes contra la historia del propio experimento.
 * Va último en el plan porque sin histórico cargado no hay contra qué comparar.
 *
 * ADVERTENCIA ESTADÍSTICA — importa para leer los resultados:
 *
 * El z-score supone una distribución aproximadamente normal, y las mediciones
 * de planta no tienen por qué serlo: una variable puede ser bimodal si hay dos
 * regímenes de operación, o tener cola larga por naturaleza. Además la línea
 * base se calcula sobre los datos del propio experimento, así que si el proceso
 * cambió a mitad de la corrida, lo "normal" viejo contamina la referencia.
 *
 * Por eso todo lo que sale de acá es SOSPECHA, no hallazgo. Se exige un mínimo
 * de muestra y el prompt del asistente tiene instrucción explícita de
 * presentarlo como algo a revisar, nunca como un hecho.
 */

// Debajo de esto el desvío estándar es ruido: con 4 o 5 puntos cualquier valor
// parece atípico. No es un número mágico, es un piso conservador.
const MIN_MUESTRA = 8;

// ~1 en 100 bajo normalidad. Se eligió alto a propósito: en un tablero que la
// gente mira todos los días, los falsos positivos hacen que se deje de mirar.
const UMBRAL_Z = 2.5;

const ID_VALIDO = /^[a-z0-9_]{1,40}$/;

/**
 * Registros recientes cuyo valor se aleja de la línea base histórica.
 *
 * La línea base excluye la ventana reciente: si no, los propios valores raros
 * inflan el desvío y se esconden a sí mismos.
 */
export async function detectarDesvios({
  experimentoId,
  campos,
  diasRecientes = 3,
  diasBase = 60,
}) {
  const ids = (campos ?? [])
    .filter((c) => c.tipo === 'numero' && ID_VALIDO.test(c.id))
    .map((c) => c.id);

  if (!ids.length) return [];

  const corte = new Date(Date.now() - diasRecientes * 86_400_000).toISOString();
  const inicioBase = new Date(Date.now() - diasBase * 86_400_000).toISOString();

  const resultado = await rows(
    `WITH extraidos AS (
       SELECT r.id, r.registrado_en, r.operador_id, f.campo,
              CASE WHEN jsonb_typeof(r.valores -> f.campo) = 'number'
                   THEN (r.valores ->> f.campo)::numeric END AS v
       FROM registro r
       CROSS JOIN unnest($2::text[]) AS f(campo)
       WHERE r.experimento_id = $1
         AND r.registrado_en >= $4
     ),
     base AS (
       SELECT campo,
              count(v)         AS n,
              avg(v)           AS media,
              stddev_samp(v)   AS desvio
       FROM extraidos
       WHERE registrado_en < $3 AND v IS NOT NULL
       GROUP BY campo
     )
     SELECT e.id, e.registrado_en, e.campo, e.v AS valor,
            u.nombre AS operador,
            b.n AS n_base, b.media, b.desvio,
            abs(e.v - b.media) / b.desvio AS z
     FROM extraidos e
     JOIN base b ON b.campo = e.campo
     JOIN usuario u ON u.id = e.operador_id
     WHERE e.registrado_en >= $3
       AND e.v IS NOT NULL
       AND b.n >= $5
       -- desvio 0 significa que todos los valores históricos son idénticos:
       -- la división daría infinito y marcaría cualquier cambio como extremo
       AND b.desvio IS NOT NULL AND b.desvio > 0
       AND abs(e.v - b.media) / b.desvio >= $6
     ORDER BY abs(e.v - b.media) / b.desvio DESC
     LIMIT 30`,
    [experimentoId, ids, corte, inicioBase, MIN_MUESTRA, UMBRAL_Z],
  );

  const etiqueta = (id) => campos.find((c) => c.id === id);

  return resultado.map((r) => ({
    registroId: r.id,
    campo: r.campo,
    label: etiqueta(r.campo)?.label ?? r.campo,
    unidad: etiqueta(r.campo)?.unidad ?? null,
    valor: Number(r.valor),
    media: Number(Number(r.media).toFixed(4)),
    desvio: Number(Number(r.desvio).toFixed(4)),
    z: Number(Number(r.z).toFixed(2)),
    muestraBase: Number(r.n_base),
    operador: r.operador,
    registradoEn: r.registrado_en,
  }));
}

/**
 * Silencio: experimentos activos que venían recibiendo registros y dejaron.
 *
 * No es estadística, es operativo — y suele ser más accionable que un valor
 * raro. Un experimento que dejó de registrar hace tres días es exactamente el
 * agujero de conocimiento que el sistema vino a evitar.
 */
export async function detectarSilencio({ horasSinRegistro = 48 } = {}) {
  const resultado = await rows(
    `SELECT e.id, e.nombre, p.nombre AS proyecto,
            max(r.registrado_en) AS ultimo,
            count(r.id)          AS registros
     FROM experimento e
     JOIN proyecto p ON p.id = e.proyecto_id
     LEFT JOIN registro r ON r.experimento_id = e.id
     WHERE e.estado = 'activo'
     GROUP BY e.id, e.nombre, p.nombre
     HAVING count(r.id) > 0
        AND max(r.registrado_en) < now() - ($1 || ' hours')::interval
     ORDER BY max(r.registrado_en)`,
    [String(horasSinRegistro)],
  );

  return resultado.map((r) => ({
    experimentoId: r.id,
    experimento: r.nombre,
    proyecto: r.proyecto,
    ultimoRegistro: r.ultimo,
    registrosTotales: Number(r.registros),
    horasSilencio: Math.floor((Date.now() - new Date(r.ultimo).getTime()) / 3_600_000),
  }));
}

/**
 * Todo junto, con la advertencia adosada para que llegue al modelo junto con
 * los datos y no se pierda en el prompt del sistema.
 */
export async function contextoDeAnomalias({ experimentoId, campos }) {
  const [desvios, silencio] = await Promise.all([
    detectarDesvios({ experimentoId, campos }),
    detectarSilencio(),
  ]);

  return {
    desvios,
    silencio: silencio.filter((s) => s.experimentoId === experimentoId),
    metodo: {
      umbralZ: UMBRAL_Z,
      minimoMuestra: MIN_MUESTRA,
      advertencia:
        'Los desvíos se calculan con z-score sobre la historia del propio experimento. '
        + 'Supone distribución aproximadamente normal, cosa que las mediciones de planta '
        + 'no tienen por qué cumplir. Presentalos como algo a revisar, nunca como un '
        + 'problema confirmado. Un valor puede ser atípico y correcto.',
    },
  };
}
