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
     FROM tarea t
     JOIN experimento e ON e.id = t.experimento_id
     JOIN proyecto p ON p.id = e.proyecto_id
     WHERE t.asignado_a = $1 AND t.estado IN ('pendiente', 'en_curso')
     ORDER BY t.vence_en NULLS LAST, t.creada_en`,
    [operadorId],
  );
}

export async function listTareasDeExperimento(experimentoId) {
  return rows(
    `SELECT t.id, t.descripcion, t.estado, t.vence_en, t.creada_en, t.completada_en,
            u.id AS asignado_id, u.nombre AS asignado_nombre
     FROM tarea t
     LEFT JOIN usuario u ON u.id = t.asignado_a
     WHERE t.experimento_id = $1
     ORDER BY t.estado, t.vence_en NULLS LAST, t.creada_en`,
    [experimentoId],
  );
}

export async function getTarea(id) {
  return one('SELECT * FROM tarea WHERE id = $1', [id]);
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
    `UPDATE tarea
     SET estado = $1,
         completada_en = CASE WHEN $1 = 'hecha' THEN now() ELSE NULL END
     WHERE id = $2
     RETURNING id, descripcion, estado, completada_en`,
    [estado, tareaId],
  );
}
