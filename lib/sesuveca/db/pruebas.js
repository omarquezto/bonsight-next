import { one, rows, transaction } from './client.js';

/**
 * Pruebas y sus templates.
 *
 * Una prueba es un formato repetible dentro del experimento: "Resistencia a
 * compresión", "Tiempo de secado", "Costo por unidad". Cada una mide cosas
 * distintas, así que cada una tiene su propio template — por eso el template
 * cuelga de la prueba y no del experimento.
 *
 * El template es versionado: cada edición crea una versión nueva y los
 * registros viejos conservan la suya, así que cambiar los campos no
 * reinterpreta ni rompe lo ya cargado (regla 1 de 001_initial.sql).
 */

// ── Lectura ────────────────────────────────────────────────────────────────

/**
 * Pruebas del experimento con el contador de ejecuciones y la fecha de la
 * última, que es la línea de meta que muestra la UI ("4 ejecuciones · hace 2
 * días"). Se calcula en SQL: es un conteo, no algo que tenga que mirar nadie.
 */
export async function listPruebas({ experimentoId, estado = 'activa' } = {}) {
  const where = ['p.experimento_id = $1'];
  const params = [experimentoId];

  if (estado) {
    params.push(estado);
    where.push(`p.estado = $${params.length}`);
  }

  return rows(
    `SELECT p.id, p.nombre, p.descripcion, p.orden, p.estado, p.template_version,
            p.creado_en,
            (SELECT count(*) FROM sesuveca.ejecucion e WHERE e.prueba_id = p.id)
              AS ejecuciones_count,
            (SELECT max(e.iniciada_en) FROM sesuveca.ejecucion e WHERE e.prueba_id = p.id)
              AS ultima_ejecucion
     FROM sesuveca.prueba p
     WHERE ${where.join(' AND ')}
     ORDER BY p.orden, p.creado_en`,
    params,
  );
}

export async function getPrueba(id) {
  return one(
    `SELECT p.id, p.nombre, p.descripcion, p.orden, p.estado, p.template_version,
            p.creado_en,
            e.id AS experimento_id, e.nombre AS experimento_nombre,
            pr.id AS proyecto_id, pr.nombre AS proyecto_nombre
     FROM sesuveca.prueba p
     JOIN sesuveca.experimento e ON e.id = p.experimento_id
     JOIN sesuveca.proyecto pr ON pr.id = e.proyecto_id
     WHERE p.id = $1`,
    [id],
  );
}

/**
 * Template vigente de la prueba. Devuelve `{ version, campos }`.
 *
 * Si todavía no se configuró ninguno, devuelve campos vacíos en vez de null: el
 * operador tiene que poder registrar aunque nadie haya definido los campos
 * (P11 — la captura no bloquea, siempre queda la nota y la foto).
 */
export async function getTemplateVigente(pruebaId) {
  const t = await one(
    `SELECT t.version, t.campos
     FROM sesuveca.template t
     JOIN sesuveca.prueba p ON p.id = t.prueba_id AND p.template_version = t.version
     WHERE t.prueba_id = $1`,
    [pruebaId],
  );
  return t ?? { version: 1, campos: [] };
}

/** Una versión puntual — para leer registros viejos con los campos que tenían. */
export async function getTemplateVersion(pruebaId, version) {
  const t = await one(
    'SELECT version, campos FROM sesuveca.template WHERE prueba_id = $1 AND version = $2',
    [pruebaId, version],
  );
  return t ?? { version, campos: [] };
}

/**
 * Todos los campos numéricos del experimento, con la prueba a la que pertenecen.
 *
 * Los agregados y la detección de desvíos necesitan saber qué se puede promediar
 * y de dónde sale. Como ahora los campos viven por prueba, hay que juntarlos:
 * un experimento con 3 pruebas tiene 3 sets de campos distintos, y comparar
 * "resistencia" de una prueba contra "horas" de otra no tendría sentido.
 */
export async function camposDelExperimento(experimentoId) {
  const pruebas = await rows(
    `SELECT p.id, p.nombre, t.campos
     FROM sesuveca.prueba p
     LEFT JOIN sesuveca.template t
       ON t.prueba_id = p.id AND t.version = p.template_version
     WHERE p.experimento_id = $1
     ORDER BY p.orden`,
    [experimentoId],
  );

  return pruebas.map((p) => ({
    pruebaId: p.id,
    pruebaNombre: p.nombre,
    campos: Array.isArray(p.campos) ? p.campos : [],
  }));
}

// ── Escritura ──────────────────────────────────────────────────────────────

export async function crearPrueba({
  experimentoId, nombre, descripcion = null, orden = null, creadoPor = null,
}) {
  return one(
    `INSERT INTO sesuveca.prueba (experimento_id, nombre, descripcion, orden, creado_por)
     VALUES ($1, $2, $3,
             coalesce($4, (SELECT coalesce(max(orden), 0) + 1
                           FROM sesuveca.prueba WHERE experimento_id = $1)),
             $5)
     RETURNING id, nombre, descripcion, orden, estado, template_version, creado_en`,
    [experimentoId, nombre, descripcion, orden, creadoPor],
  );
}

export async function actualizarPrueba(id, { nombre, descripcion, orden, estado }) {
  return one(
    `UPDATE sesuveca.prueba
     SET nombre      = coalesce($2, nombre),
         descripcion = coalesce($3, descripcion),
         orden       = coalesce($4, orden),
         estado      = coalesce($5, estado)
     WHERE id = $1
     RETURNING id, nombre, descripcion, orden, estado, template_version`,
    [id, nombre ?? null, descripcion ?? null, orden ?? null, estado ?? null],
  );
}

/**
 * Crea una versión nueva del template y la deja vigente.
 *
 * Va en transacción porque son dos escrituras que tienen que pasar juntas: si
 * se insertara la versión sin actualizar la prueba, los registros nuevos
 * seguirían apuntando a la versión vieja.
 */
export async function crearVersionTemplate({ pruebaId, campos, creadoPor = null }) {
  const normalizados = normalizarCampos(campos);

  return transaction(async (client) => {
    const { rows: [{ siguiente }] } = await client.query(
      `SELECT coalesce(max(version), 0) + 1 AS siguiente
       FROM sesuveca.template WHERE prueba_id = $1`,
      [pruebaId],
    );

    const { rows: [tpl] } = await client.query(
      `INSERT INTO sesuveca.template (prueba_id, version, campos, creado_por)
       VALUES ($1, $2, $3::jsonb, $4)
       RETURNING version, campos`,
      [pruebaId, siguiente, JSON.stringify(normalizados), creadoPor],
    );

    await client.query('UPDATE sesuveca.prueba SET template_version = $1 WHERE id = $2', [
      siguiente,
      pruebaId,
    ]);

    return tpl;
  });
}

const TIPOS = ['texto', 'numero', 'seleccion'];

/**
 * Deriva el id a partir de la etiqueta: "Temperatura Máxima" → temperatura_maxima.
 *
 * NFD separa la letra de su acento y \p{Diacritic} borra el acento suelto.
 */
function idDesdeLabel(label) {
  return String(label)
    .toLowerCase()
    .normalize('NFD').replace(/\p{Diacritic}/gu, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
}

/**
 * Valida y normaliza los campos del template.
 *
 * Es la única puerta de entrada al JSONB, así que acá se corta cualquier forma
 * inválida — una vez adentro no hay schema que la detecte.
 *
 * El id se deriva de la etiqueta cuando viene vacío. La derivación vive acá y
 * no solo en el editor del cliente: si otro llamador —el agente, un script,
 * otra UI— manda campos sin id, antes se descartaban en silencio y el
 * formulario quedaba vacío sin ningún error.
 */
export function normalizarCampos(campos) {
  if (!Array.isArray(campos)) return [];

  const vistos = new Set();

  return campos.reduce((acc, campo) => {
    const label = String(campo?.label ?? '').trim();
    if (!label) return acc;

    const idCrudo = String(campo?.id ?? '').trim() || idDesdeLabel(label);
    const id = idCrudo.toLowerCase().replace(/[^a-z0-9_]/g, '_').replace(/^_+|_+$/g, '');

    if (!id || vistos.has(id)) return acc;
    vistos.add(id);

    const tipo = TIPOS.includes(campo?.tipo) ? campo.tipo : 'texto';

    const normalizado = { id, label, tipo, requerido: campo?.requerido === true };

    if (tipo === 'numero' && campo?.unidad) {
      normalizado.unidad = String(campo.unidad).trim().slice(0, 16);
    }
    if (tipo === 'seleccion') {
      normalizado.opciones = Array.isArray(campo?.opciones)
        ? campo.opciones.map((o) => String(o).trim()).filter(Boolean).slice(0, 30)
        : [];
    }

    acc.push(normalizado);
    return acc;
  }, []);
}
