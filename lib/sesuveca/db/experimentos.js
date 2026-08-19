import { one, rows, transaction } from './client.js';

/**
 * Experimentos y sus templates.
 *
 * El template define qué campos se le piden al operador. Es versionado: cada
 * edición crea una versión nueva y los registros viejos conservan la suya, así
 * que cambiar los campos no reinterpreta ni rompe lo ya cargado (regla 1 de
 * docs/sesuveca-arquitectura-unificada.md §11).
 */

// ── Lectura ────────────────────────────────────────────────────────────────

export async function listExperimentos({ proyectoId = null, estado = 'activo' } = {}) {
  const where = ['1=1'];
  const params = [];

  if (proyectoId) {
    params.push(proyectoId);
    where.push(`e.proyecto_id = $${params.length}`);
  }
  if (estado) {
    params.push(estado);
    where.push(`e.estado = $${params.length}`);
  }

  return rows(
    `SELECT e.id, e.nombre, e.descripcion, e.estado, e.template_version,
            e.inicio, e.fin, e.creado_en,
            p.id AS proyecto_id, p.nombre AS proyecto_nombre,
            (SELECT count(*) FROM registro r WHERE r.experimento_id = e.id) AS registros_count,
            (SELECT max(r.registrado_en) FROM registro r WHERE r.experimento_id = e.id) AS ultimo_registro
     FROM experimento e
     JOIN proyecto p ON p.id = e.proyecto_id
     WHERE ${where.join(' AND ')}
     ORDER BY p.nombre, e.nombre`,
    params,
  );
}

export async function getExperimento(id) {
  return one(
    `SELECT e.id, e.nombre, e.descripcion, e.estado, e.template_version,
            e.inicio, e.fin, e.creado_en,
            p.id AS proyecto_id, p.nombre AS proyecto_nombre
     FROM experimento e
     JOIN proyecto p ON p.id = e.proyecto_id
     WHERE e.id = $1`,
    [id],
  );
}

/**
 * Template vigente del experimento. Devuelve `{ version, campos }`.
 *
 * Si todavía no se configuró ninguno, devuelve campos vacíos en vez de null: el
 * operador tiene que poder registrar aunque nadie haya definido los campos
 * (P11 — la captura no bloquea, siempre quedan nota, voz y foto).
 */
export async function getTemplateVigente(experimentoId) {
  const t = await one(
    `SELECT t.version, t.campos
     FROM template t
     JOIN experimento e ON e.id = t.experimento_id AND e.template_version = t.version
     WHERE t.experimento_id = $1`,
    [experimentoId],
  );
  return t ?? { version: 1, campos: [] };
}

/** Una versión puntual — para leer registros viejos con los campos que tenían. */
export async function getTemplateVersion(experimentoId, version) {
  const t = await one(
    'SELECT version, campos FROM template WHERE experimento_id = $1 AND version = $2',
    [experimentoId, version],
  );
  return t ?? { version, campos: [] };
}

// ── Escritura ──────────────────────────────────────────────────────────────

export async function crearExperimento({ proyectoId, nombre, descripcion = null, inicio = null }) {
  return one(
    `INSERT INTO experimento (proyecto_id, nombre, descripcion, inicio)
     VALUES ($1, $2, $3, $4)
     RETURNING id, nombre, descripcion, estado, template_version, inicio, creado_en`,
    [proyectoId, nombre, descripcion, inicio],
  );
}

/**
 * Crea una versión nueva del template y la deja vigente.
 *
 * Va en transacción porque son dos escrituras que tienen que pasar juntas: si
 * se insertara la versión sin actualizar el experimento, los registros nuevos
 * seguirían apuntando a la versión vieja.
 */
export async function crearVersionTemplate({ experimentoId, campos, creadoPor = null }) {
  const normalizados = normalizarCampos(campos);

  return transaction(async (client) => {
    const { rows: [{ siguiente }] } = await client.query(
      `SELECT coalesce(max(version), 0) + 1 AS siguiente
       FROM template WHERE experimento_id = $1`,
      [experimentoId],
    );

    const { rows: [tpl] } = await client.query(
      `INSERT INTO template (experimento_id, version, campos, creado_por)
       VALUES ($1, $2, $3::jsonb, $4)
       RETURNING version, campos`,
      [experimentoId, siguiente, JSON.stringify(normalizados), creadoPor],
    );

    await client.query('UPDATE experimento SET template_version = $1 WHERE id = $2', [
      siguiente,
      experimentoId,
    ]);

    return tpl;
  });
}

const TIPOS = ['texto', 'numero', 'seleccion'];

/**
 * Valida y normaliza los campos del template.
 *
 * Es la única puerta de entrada al JSONB, así que acá se corta cualquier forma
 * inválida — una vez adentro no hay schema que la detecte.
 */
export function normalizarCampos(campos) {
  if (!Array.isArray(campos)) return [];

  const vistos = new Set();

  return campos.reduce((acc, campo) => {
    const id = String(campo?.id ?? '').trim().toLowerCase().replace(/[^a-z0-9_]/g, '_');
    const label = String(campo?.label ?? '').trim();

    if (!id || !label || vistos.has(id)) return acc;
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
