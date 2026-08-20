import { rows } from './client.js';
import { camposDelExperimento } from './pruebas.js';

/**
 * Detección de desvíos (RF-12).
 *
 * Compara los registros recientes contra la historia de la propia prueba.
 *
 * ADVERTENCIA ESTADÍSTICA — importa para leer los resultados:
 *
 * El z-score supone una distribución aproximadamente normal, y las mediciones
 * de planta no tienen por qué serlo: una variable puede ser bimodal si hay dos
 * regímenes de operación, o tener cola larga por naturaleza. Además la línea
 * base se calcula sobre los datos de la propia prueba, así que si el proceso
 * cambió a mitad de la corrida, lo "normal" viejo contamina la referencia.
 *
 * Por eso todo lo que sale de acá es SOSPECHA, no hallazgo. Se exige un mínimo
 * de muestra y el prompt del asistente tiene instrucción explícita de
 * presentarlo como algo a revisar, nunca como un hecho.
 *
 * La línea base es POR PRUEBA y no por experimento: comparar un valor de
 * "Resistencia a compresión" contra la media de "Tiempo de secado" no
 * significaría nada, aunque el campo se llamara igual.
 */

// Debajo de esto el desvío estándar es ruido: con 4 o 5 puntos cualquier valor
// parece atípico. No es un número mágico, es un piso conservador.
const MIN_MUESTRA = 8;

// ~1 en 100 bajo normalidad. Se eligió alto a propósito: en un tablero que la
// gente mira todos los días, los falsos positivos hacen que se deje de mirar.
const UMBRAL_Z = 2.5;

const ID_VALIDO = /^[a-z0-9_]{1,40}$/;

/**
 * Registros recientes de una prueba cuyo valor se aleja de su línea base.
 *
 * La línea base excluye la ventana reciente: si no, los propios valores raros
 * inflan el desvío y se esconden a sí mismos.
 */
export async function detectarDesvios({
  pruebaId,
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
              ej.numero AS ejecucion_numero,
              CASE WHEN jsonb_typeof(r.valores -> f.campo) = 'number'
                   THEN (r.valores ->> f.campo)::numeric END AS v
       FROM sesuveca.registro r
       JOIN sesuveca.ejecucion ej ON ej.id = r.ejecucion_id
       CROSS JOIN unnest($2::text[]) AS f(campo)
       WHERE ej.prueba_id = $1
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
     SELECT e.id, e.registrado_en, e.campo, e.v AS valor, e.ejecucion_numero,
            u.nombre AS operador,
            b.n AS n_base, b.media, b.desvio,
            abs(e.v - b.media) / b.desvio AS z
     FROM extraidos e
     JOIN base b ON b.campo = e.campo
     JOIN sesuveca.usuario u ON u.id = e.operador_id
     WHERE e.registrado_en >= $3
       AND e.v IS NOT NULL
       AND b.n >= $5
       -- desvio 0 significa que todos los valores históricos son idénticos:
       -- la división daría infinito y marcaría cualquier cambio como extremo
       AND b.desvio IS NOT NULL AND b.desvio > 0
       AND abs(e.v - b.media) / b.desvio >= $6
     ORDER BY abs(e.v - b.media) / b.desvio DESC
     LIMIT 30`,
    [pruebaId, ids, corte, inicioBase, MIN_MUESTRA, UMBRAL_Z],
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
    ejecucionNumero: r.ejecucion_numero,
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
     FROM sesuveca.experimento e
     JOIN sesuveca.proyecto p ON p.id = e.proyecto_id
     LEFT JOIN sesuveca.registro r ON r.experimento_id = e.id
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
 * Campos requeridos que quedaron sin cargar.
 *
 * Es la otra mitad de "necesita tu atención": el mockup muestra "falta el dato
 * de hora de prensado en el aporte de hoy". No es estadística ni IA — es
 * comparar lo cargado contra el template vigente. Determinístico y barato.
 *
 * Se marca como no bloqueante a propósito: la captura nunca frena al operador
 * (P11), así que el hueco se detecta después y se pide, no se impide.
 */
export async function detectarCamposFaltantes({ experimentoId, diasRecientes = 7 }) {
  const pruebas = await camposDelExperimento(experimentoId);
  const desde = new Date(Date.now() - diasRecientes * 86_400_000).toISOString();

  const faltantes = [];

  for (const p of pruebas) {
    const requeridos = (p.campos ?? []).filter((c) => c.requerido && ID_VALIDO.test(c.id));
    if (!requeridos.length) continue;

    const encontrados = await rows(
      `SELECT r.id, r.registrado_en, f.campo,
              ej.numero AS ejecucion_numero,
              u.nombre AS operador
       FROM sesuveca.registro r
       JOIN sesuveca.ejecucion ej ON ej.id = r.ejecucion_id
       JOIN sesuveca.usuario u ON u.id = r.operador_id
       CROSS JOIN unnest($2::text[]) AS f(campo)
       WHERE ej.prueba_id = $1
         AND r.registrado_en >= $3
         -- Sin la clave, o con la clave en null: las dos formas son "falta".
         AND (r.valores -> f.campo) IS NULL
       ORDER BY r.registrado_en DESC
       LIMIT 30`,
      [p.pruebaId, requeridos.map((c) => c.id), desde],
    );

    const etiqueta = (id) => requeridos.find((c) => c.id === id);

    for (const e of encontrados) {
      faltantes.push({
        registroId: e.id,
        pruebaId: p.pruebaId,
        prueba: p.pruebaNombre,
        campo: e.campo,
        label: etiqueta(e.campo)?.label ?? e.campo,
        ejecucionNumero: e.ejecucion_numero,
        operador: e.operador,
        registradoEn: e.registrado_en,
      });
    }
  }

  return faltantes;
}

/**
 * Todo junto, con la advertencia adosada para que llegue al modelo junto con
 * los datos y no se pierda en el prompt del sistema.
 */
export async function contextoDeAnomalias({ experimentoId }) {
  const pruebas = await camposDelExperimento(experimentoId);

  const [porPrueba, silencio, faltantes] = await Promise.all([
    Promise.all(
      pruebas.map(async (p) => ({
        prueba: p.pruebaNombre,
        pruebaId: p.pruebaId,
        desvios: await detectarDesvios({ pruebaId: p.pruebaId, campos: p.campos }),
      })),
    ),
    detectarSilencio(),
    detectarCamposFaltantes({ experimentoId }),
  ]);

  const desvios = porPrueba
    .filter((p) => p.desvios.length)
    .flatMap((p) => p.desvios.map((d) => ({ ...d, prueba: p.prueba, pruebaId: p.pruebaId })));

  return {
    desvios,
    faltantes,
    silencio: silencio.filter((s) => s.experimentoId === experimentoId),
    metodo: {
      umbralZ: UMBRAL_Z,
      minimoMuestra: MIN_MUESTRA,
      advertencia:
        'Los desvíos se calculan con z-score sobre la historia de la propia prueba. '
        + 'Supone distribución aproximadamente normal, cosa que las mediciones de planta '
        + 'no tienen por qué cumplir. Presentalos como algo a revisar, nunca como un '
        + 'problema confirmado. Un valor puede ser atípico y correcto. '
        + 'Los campos faltantes no son estadística: son datos requeridos que quedaron '
        + 'sin cargar. No bloquean nada, pero afectan la comparación entre corridas.',
    },
  };
}
