import { one, rows } from './client.js';

/** Proyectos — la raíz del modelo. Los 4 del transcript vienen del seed. */

export async function listProyectos({ estado = 'activo' } = {}) {
  const where = estado ? 'WHERE p.estado = $1' : '';
  const params = estado ? [estado] : [];

  return rows(
    `SELECT p.id, p.nombre, p.descripcion, p.estado, p.creado_en,
            count(DISTINCT e.id) FILTER (WHERE e.estado = 'activo') AS experimentos_activos,
            count(r.id) AS registros_count,
            max(r.registrado_en) AS ultimo_registro
     FROM sesuveca.proyecto p
     LEFT JOIN sesuveca.experimento e ON e.proyecto_id = p.id
     LEFT JOIN sesuveca.registro r ON r.experimento_id = e.id
     ${where}
     GROUP BY p.id
     ORDER BY p.nombre`,
    params,
  );
}

export async function getProyecto(id) {
  return one(
    'SELECT id, nombre, descripcion, estado, creado_en FROM sesuveca.proyecto WHERE id = $1',
    [id],
  );
}

export async function crearProyecto({ nombre, descripcion = null, estado = 'activo' }) {
  return one(
    `INSERT INTO sesuveca.proyecto (nombre, descripcion, estado) VALUES ($1, $2, $3)
     RETURNING id, nombre, descripcion, estado, creado_en`,
    [nombre, descripcion, estado],
  );
}

export async function actualizarEstadoProyecto(id, estado) {
  return one(
    `UPDATE sesuveca.proyecto SET estado = $2 WHERE id = $1
     RETURNING id, nombre, descripcion, estado, creado_en`,
    [id, estado],
  );
}
