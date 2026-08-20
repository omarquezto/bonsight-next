import { one, rows } from './client.js';

/**
 * Tareas asignadas por el supervisor (RF-03).
 *
 * Sin sprints, story points ni tablero: no aplican a una corrida de planta.
 * Acá va solo lo que necesita la pantalla de captura; el alta y la asignación
 * completas son E6.
 */

export const ESTADOS = ['pendiente', 'en_curso', 'hecha', 'cancelada'];

/** Tareas abiertas de un operador — lo que ve al entrar a registrar. */
export async function listTareasDeOperador(operadorId) {
  return rows(
    `SELECT t.id, t.descripcion, t.estado, t.vence_en, t.creada_en,
            e.id AS experimento_id, e.nombre AS experimento_nombre,
            p.nombre AS proyecto_nombre
     FROM sesuveca.tarea t
     JOIN sesuveca.experimento e ON e.id = t.experimento_id
     JOIN sesuveca.proyecto p ON p.id = e.proyecto_id
     WHERE t.asignado_a = $1 AND t.estado IN ('pendiente', 'en_curso')
     ORDER BY t.vence_en NULLS LAST, t.creada_en`,
    [operadorId],
  );
}

export async function listTareasDeExperimento(experimentoId) {
  return rows(
    `SELECT t.id, t.descripcion, t.estado, t.vence_en, t.creada_en, t.completada_en,
            u.id AS asignado_id, u.nombre AS asignado_nombre
     FROM sesuveca.tarea t
     LEFT JOIN sesuveca.usuario u ON u.id = t.asignado_a
     WHERE t.experimento_id = $1
     ORDER BY t.estado, t.vence_en NULLS LAST, t.creada_en`,
    [experimentoId],
  );
}

export async function getTarea(id) {
  return one('SELECT * FROM sesuveca.tarea WHERE id = $1', [id]);
}

export async function crearTarea({
  experimentoId,
  descripcion,
  asignadoA = null,
  creadaPor,
  venceEn = null,
}) {
  const limpia = String(descripcion ?? '').trim().slice(0, 1000);
  if (!limpia) throw new Error('La descripción es obligatoria.');

  return one(
    `INSERT INTO sesuveca.tarea (experimento_id, descripcion, asignado_a, creada_por, vence_en)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, descripcion, estado, asignado_a, vence_en, creada_en`,
    [experimentoId, limpia, asignadoA, creadaPor, venceEn],
  );
}

export async function asignarTarea({ tareaId, asignadoA }) {
  return one(
    `UPDATE sesuveca.tarea SET asignado_a = $1 WHERE id = $2
     RETURNING id, descripcion, estado, asignado_a`,
    [asignadoA, tareaId],
  );
}

export async function eliminarTarea(id) {
  return one('DELETE FROM sesuveca.tarea WHERE id = $1 RETURNING id', [id]);
}

/**
 * Cambia el estado de una tarea.
 *
 * `completada_en` se sella o se limpia según el estado, para que no quede una
 * fecha de completado en una tarea que volvió a pendiente.
 */
export async function cambiarEstado({ tareaId, estado }) {
  if (!ESTADOS.includes(estado)) throw new Error('Estado inválido.');

  return one(
    `UPDATE sesuveca.tarea
     SET estado = $1,
         completada_en = CASE WHEN $1 = 'hecha' THEN now() ELSE NULL END
     WHERE id = $2
     RETURNING id, descripcion, estado, completada_en`,
    [estado, tareaId],
  );
}
