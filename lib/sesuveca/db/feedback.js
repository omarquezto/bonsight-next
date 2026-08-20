import { one, rows, transaction } from './client.js';

/**
 * Feedback del experimento.
 *
 * REGLA DE VISIBILIDAD — está en un solo lugar a propósito:
 *
 *   Un feedback `equipo` lo ve cualquiera del experimento.
 *   Un feedback `privado` lo ven SOLO su autor y su destinatario.
 *
 * El mockup muestra un "Privado a Daniela" dentro de la vista de un
 * registrador. No se replicó: si un privado lo puede leer un tercero, la
 * etiqueta miente. La condición se arma en `visibilidad()` y la usan todas las
 * consultas de este módulo — si viviera duplicada en cada una, tarde o temprano
 * alguna se olvida y filtra.
 */

const MAX_TEXTO = 4000;

/**
 * Fragmento SQL de visibilidad. Recibe el índice del parámetro que lleva el id
 * del usuario y devuelve la condición.
 */
function visibilidad(idxUsuario) {
  return `(f.alcance = 'equipo'
           OR f.destinatario_id = $${idxUsuario}
           OR f.autor_id = $${idxUsuario})`;
}

const SELECT_BASE = `
  SELECT f.id, f.texto, f.alcance, f.creado_en,
         f.sugerencia, f.sugerencia_estado, f.ejecucion_id,
         f.prueba_id, p.nombre AS prueba_nombre,
         a.id AS autor_id, a.nombre AS autor_nombre,
         d.id AS destinatario_id, d.nombre AS destinatario_nombre,
         (l.usuario_id IS NOT NULL) AS leido
  FROM sesuveca.feedback f
  JOIN sesuveca.usuario a ON a.id = f.autor_id
  LEFT JOIN sesuveca.usuario d ON d.id = f.destinatario_id
  LEFT JOIN sesuveca.prueba p ON p.id = f.prueba_id`;

export async function listFeedback({ experimentoId, usuarioId, limit = 50 }) {
  return rows(
    `${SELECT_BASE}
     LEFT JOIN sesuveca.feedback_lectura l
       ON l.feedback_id = f.id AND l.usuario_id = $2
     WHERE f.experimento_id = $1 AND ${visibilidad(2)}
     ORDER BY f.creado_en DESC
     LIMIT $3`,
    [experimentoId, usuarioId, Math.min(Number(limit) || 50, 200)],
  );
}

export async function getFeedback({ id, usuarioId }) {
  return one(
    `${SELECT_BASE}
     LEFT JOIN sesuveca.feedback_lectura l
       ON l.feedback_id = f.id AND l.usuario_id = $2
     WHERE f.id = $1 AND ${visibilidad(2)}`,
    [id, usuarioId],
  );
}

/** Cuántos no leyó todavía — el número del sidebar. */
export async function contarNoLeidos({ experimentoId, usuarioId }) {
  const r = await one(
    `SELECT count(*) AS n
     FROM sesuveca.feedback f
     LEFT JOIN sesuveca.feedback_lectura l
       ON l.feedback_id = f.id AND l.usuario_id = $2
     WHERE f.experimento_id = $1
       AND ${visibilidad(2)}
       AND l.usuario_id IS NULL
       -- Lo propio no cuenta como pendiente de leer.
       AND f.autor_id <> $2`,
    [experimentoId, usuarioId],
  );
  return Number(r?.n ?? 0);
}

export async function crearFeedback({
  experimentoId, autorId, texto, pruebaId = null,
  alcance = 'equipo', destinatarioId = null, sugerencia = null,
}) {
  const limpio = String(texto ?? '').trim().slice(0, MAX_TEXTO);
  if (!limpio) throw new Error('El feedback necesita un texto.');

  if (alcance === 'privado' && !destinatarioId) {
    throw new Error('Un feedback privado necesita un destinatario.');
  }
  if (alcance !== 'privado' && alcance !== 'equipo') {
    throw new Error('Alcance inválido: usá "equipo" o "privado".');
  }

  return one(
    `INSERT INTO sesuveca.feedback
       (experimento_id, autor_id, prueba_id, alcance, destinatario_id, texto,
        sugerencia, sugerencia_estado)
     VALUES ($1, $2, $3, $4, $5, $6, $7::jsonb, $8)
     RETURNING id, texto, alcance, prueba_id, creado_en, sugerencia, sugerencia_estado`,
    [
      experimentoId,
      autorId,
      pruebaId,
      alcance,
      alcance === 'privado' ? destinatarioId : null,
      limpio,
      sugerencia ? JSON.stringify(sugerencia) : null,
      sugerencia ? 'pendiente' : null,
    ],
  );
}

/**
 * Marca como leído.
 *
 * `ON CONFLICT DO NOTHING` en vez de comprobar antes: dos pestañas abiertas
 * marcan lo mismo a la vez y no hay nada que resolver — ya estaba leído.
 * Guarda la primera lectura, que es la que importa.
 */
export async function marcarLeido({ feedbackId, usuarioId }) {
  await one(
    `INSERT INTO sesuveca.feedback_lectura (feedback_id, usuario_id)
     VALUES ($1, $2)
     ON CONFLICT (feedback_id, usuario_id) DO NOTHING
     RETURNING feedback_id`,
    [feedbackId, usuarioId],
  );
}

/** Marca todo lo visible como leído — al abrir la sección. */
export async function marcarTodoLeido({ experimentoId, usuarioId }) {
  const r = await rows(
    `INSERT INTO sesuveca.feedback_lectura (feedback_id, usuario_id)
     SELECT f.id, $2
     FROM sesuveca.feedback f
     WHERE f.experimento_id = $1 AND ${visibilidad(2)}
     ON CONFLICT (feedback_id, usuario_id) DO NOTHING
     RETURNING feedback_id`,
    [experimentoId, usuarioId],
  );
  return r.length;
}

/**
 * Acepta la sugerencia del modelo: crea la ejecución que proponía.
 *
 * Va en transacción porque son dos escrituras que sólo valen juntas. Si se
 * creara la ejecución sin marcar el feedback, el botón seguiría ofreciendo
 * "convertir" y se generarían corridas duplicadas cada vez que alguien lo toca.
 */
export async function aceptarSugerencia({ feedbackId, pruebaId, condiciones, creadoPor }) {
  return transaction(async (client) => {
    const { rows: [fb] } = await client.query(
      `SELECT id, sugerencia_estado FROM sesuveca.feedback
       WHERE id = $1 FOR UPDATE`,
      [feedbackId],
    );
    if (!fb) throw new Error('El feedback no existe.');
    if (fb.sugerencia_estado !== 'pendiente') {
      throw new Error('Esta sugerencia ya se resolvió.');
    }

    await client.query('SELECT id FROM sesuveca.prueba WHERE id = $1 FOR UPDATE', [pruebaId]);

    const { rows: [{ siguiente }] } = await client.query(
      `SELECT coalesce(max(numero), 0) + 1 AS siguiente
       FROM sesuveca.ejecucion WHERE prueba_id = $1`,
      [pruebaId],
    );

    const { rows: [ejecucion] } = await client.query(
      `INSERT INTO sesuveca.ejecucion (prueba_id, numero, condiciones, creado_por)
       VALUES ($1, $2, $3::jsonb, $4)
       RETURNING id, numero, condiciones, estado`,
      [pruebaId, siguiente, JSON.stringify(condiciones ?? {}), creadoPor],
    );

    await client.query(
      `UPDATE sesuveca.feedback
       SET sugerencia_estado = 'aceptada', ejecucion_id = $2
       WHERE id = $1`,
      [feedbackId, ejecucion.id],
    );

    return ejecucion;
  });
}

export async function descartarSugerencia(feedbackId) {
  return one(
    `UPDATE sesuveca.feedback
     SET sugerencia_estado = 'descartada'
     WHERE id = $1 AND sugerencia_estado = 'pendiente'
     RETURNING id, sugerencia_estado`,
    [feedbackId],
  );
}
