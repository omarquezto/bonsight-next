import { one, rows } from './client.js';

/**
 * Experimentos — el espacio de trabajo de la app.
 *
 * Todo lo que la UI muestra cuelga de un experimento: pruebas, ejecuciones,
 * aportes, criterios de éxito, tareas.
 *
 * El template ya NO vive acá: bajó a `prueba`, porque cada prueba mide cosas
 * distintas y no entran en un único set de campos. Ver lib/sesuveca/db/pruebas.js.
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
    `SELECT e.id, e.nombre, e.descripcion, e.hipotesis, e.estado,
            e.inicio, e.fin, e.creado_en,
            p.id AS proyecto_id, p.nombre AS proyecto_nombre,
            (SELECT count(*) FROM sesuveca.registro r WHERE r.experimento_id = e.id)
              AS registros_count,
            (SELECT max(r.registrado_en) FROM sesuveca.registro r WHERE r.experimento_id = e.id)
              AS ultimo_registro,
            (SELECT count(*) FROM sesuveca.prueba pr
              WHERE pr.experimento_id = e.id AND pr.estado = 'activa')
              AS pruebas_count
     FROM sesuveca.experimento e
     JOIN sesuveca.proyecto p ON p.id = e.proyecto_id
     WHERE ${where.join(' AND ')}
     ORDER BY p.nombre, e.nombre`,
    params,
  );
}

export async function getExperimento(id) {
  return one(
    `SELECT e.id, e.nombre, e.descripcion, e.hipotesis, e.estado,
            e.inicio, e.fin, e.creado_en,
            p.id AS proyecto_id, p.nombre AS proyecto_nombre
     FROM sesuveca.experimento e
     JOIN sesuveca.proyecto p ON p.id = e.proyecto_id
     WHERE e.id = $1`,
    [id],
  );
}

/**
 * Conteos del experimento — lo que alimenta los contadores de las tres vistas
 * de Resumen ("3 pruebas activas", "8 ejecuciones", "4 aportes esta semana").
 *
 * Todo esto es SQL y no pasa por el modelo: son conteos, no interpretaciones.
 */
export async function resumenDeActividad({ experimentoId, desde = null }) {
  return one(
    `SELECT
       (SELECT count(*) FROM sesuveca.prueba p
         WHERE p.experimento_id = $1 AND p.estado = 'activa')      AS pruebas_activas,
       (SELECT count(*) FROM sesuveca.ejecucion e
         JOIN sesuveca.prueba p ON p.id = e.prueba_id
         WHERE p.experimento_id = $1)                              AS ejecuciones,
       (SELECT count(*) FROM sesuveca.registro r
         WHERE r.experimento_id = $1
           AND ($2::timestamptz IS NULL OR r.registrado_en >= $2)) AS aportes,
       (SELECT count(DISTINCT r.operador_id) FROM sesuveca.registro r
         WHERE r.experimento_id = $1
           AND ($2::timestamptz IS NULL OR r.registrado_en >= $2)) AS operadores,
       (SELECT max(r.registrado_en) FROM sesuveca.registro r
         WHERE r.experimento_id = $1)                              AS ultimo_aporte`,
    [experimentoId, desde],
  );
}

// ── Escritura ──────────────────────────────────────────────────────────────

export async function crearExperimento({
  proyectoId,
  nombre,
  descripcion = null,
  hipotesis = null,
  inicio = null,
}) {
  return one(
    `INSERT INTO sesuveca.experimento (proyecto_id, nombre, descripcion, hipotesis, inicio)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, nombre, descripcion, hipotesis, estado, inicio, creado_en`,
    [proyectoId, nombre, descripcion, hipotesis, inicio],
  );
}

export async function actualizarExperimento(id, { nombre, descripcion, hipotesis, estado, fin }) {
  return one(
    `UPDATE sesuveca.experimento
     SET nombre      = coalesce($2, nombre),
         descripcion = coalesce($3, descripcion),
         hipotesis   = coalesce($4, hipotesis),
         estado      = coalesce($5, estado),
         fin         = coalesce($6, fin)
     WHERE id = $1
     RETURNING id, nombre, descripcion, hipotesis, estado, inicio, fin`,
    [id, nombre ?? null, descripcion ?? null, hipotesis ?? null, estado ?? null, fin ?? null],
  );
}
