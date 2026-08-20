import { one, rows, transaction } from './client.js';

/**
 * Conversaciones con el asistente.
 *
 * REGLA DE VISIBILIDAD: cada uno ve las suyas. Todas las funciones que leen
 * exigen `autorId` y filtran por él — no es un parámetro opcional que se pueda
 * olvidar. Si en algún momento se decide compartirlas, se cambia acá y en un
 * solo lugar.
 */

const MAX_CONTENIDO = 12_000;
const MAX_TITULO = 200;

// ── Lectura ────────────────────────────────────────────────────────────────

/** Las conversaciones del autor, más activa primero. */
export async function listConversaciones({ experimentoId, autorId, limit = 40 }) {
  return rows(
    `SELECT c.id, c.titulo, c.resumen, c.creada_en, c.actualizada_en, c.destilado_en,
            (SELECT count(*) FROM sesuveca.conversacion_mensaje m
              WHERE m.conversacion_id = c.id)                       AS mensajes,
            (SELECT count(*) FROM sesuveca.aprendizaje_propuesto a
              WHERE a.conversacion_id = c.id AND a.estado = 'pendiente') AS propuestas_pendientes
     FROM sesuveca.conversacion c
     WHERE c.experimento_id = $1 AND c.autor_id = $2
     ORDER BY c.actualizada_en DESC
     LIMIT $3`,
    [experimentoId, autorId, Math.min(Number(limit) || 40, 100)],
  );
}

/**
 * Una conversación con sus mensajes.
 *
 * Devuelve null si no es del autor: no distingue "no existe" de "no es tuya",
 * y así el id de una conversación ajena no confirma nada.
 */
export async function getConversacion({ id, autorId }) {
  const meta = await one(
    `SELECT c.id, c.experimento_id, c.titulo, c.resumen, c.preguntas_abiertas,
            c.sugerencia_proxima, c.destilado_en, c.creada_en, c.actualizada_en
     FROM sesuveca.conversacion c
     WHERE c.id = $1 AND c.autor_id = $2`,
    [id, autorId],
  );
  if (!meta) return null;

  const mensajes = await rows(
    `SELECT id, rol, contenido, informe, creado_en
     FROM sesuveca.conversacion_mensaje
     WHERE conversacion_id = $1
     ORDER BY creado_en, id`,
    [id],
  );

  return { ...meta, mensajes };
}

// ── Escritura ──────────────────────────────────────────────────────────────

export async function crearConversacion({ experimentoId, autorId }) {
  return one(
    `INSERT INTO sesuveca.conversacion (experimento_id, autor_id)
     VALUES ($1, $2)
     RETURNING id, titulo, creada_en, actualizada_en`,
    [experimentoId, autorId],
  );
}

/**
 * Agrega el turno completo: la pregunta y la respuesta.
 *
 * Van juntos en una transacción porque una pregunta sin respuesta guardada
 * dejaría la conversación en un estado que al recargar se lee como si el
 * asistente hubiera ignorado a alguien.
 *
 * La verificación de autoría va adentro: sin ella, conociendo un id se podría
 * escribir en la conversación de otro.
 */
export async function agregarTurno({ conversacionId, autorId, pregunta, respuesta, informe = null }) {
  return transaction(async (client) => {
    const { rows: [conv] } = await client.query(
      'SELECT id FROM sesuveca.conversacion WHERE id = $1 AND autor_id = $2',
      [conversacionId, autorId],
    );
    if (!conv) throw new Error('La conversación no existe o no es tuya.');

    const guardados = [];
    for (const [rol, contenido, inf] of [
      ['user', pregunta, null],
      ['assistant', respuesta, informe],
    ]) {
      const { rows: [m] } = await client.query(
        `INSERT INTO sesuveca.conversacion_mensaje (conversacion_id, rol, contenido, informe)
         VALUES ($1, $2, $3, $4::jsonb)
         RETURNING id, rol, contenido, informe, creado_en`,
        [
          conversacionId, rol,
          String(contenido ?? '').slice(0, MAX_CONTENIDO),
          inf ? JSON.stringify(inf) : null,
        ],
      );
      guardados.push(m);
    }

    await client.query(
      'UPDATE sesuveca.conversacion SET actualizada_en = now() WHERE id = $1',
      [conversacionId],
    );

    return guardados;
  });
}

/**
 * Guarda el destilado de la conversación.
 *
 * Título, resumen y preguntas abiertas son organización de lo propio: no pasan
 * por aprobación de nadie porque todavía no son conocimiento del negocio. Lo
 * que sí lo sería —un aprendizaje— va aparte, a `aprendizaje_propuesto`.
 */
export async function guardarDestilado({
  conversacionId, autorId, titulo, resumen, preguntasAbiertas = [], sugerenciaProxima = null,
}) {
  return one(
    `UPDATE sesuveca.conversacion
     SET titulo = coalesce($3, titulo),
         resumen = coalesce($4, resumen),
         preguntas_abiertas = coalesce($5::jsonb, preguntas_abiertas),
         sugerencia_proxima = coalesce($6, sugerencia_proxima),
         destilado_en = now()
     WHERE id = $1 AND autor_id = $2
     RETURNING id, titulo, resumen, preguntas_abiertas, sugerencia_proxima, destilado_en`,
    [
      conversacionId, autorId,
      titulo ? String(titulo).slice(0, MAX_TITULO) : null,
      resumen ?? null,
      Array.isArray(preguntasAbiertas) ? JSON.stringify(preguntasAbiertas) : null,
      sugerenciaProxima ?? null,
    ],
  );
}

export async function borrarConversacion({ id, autorId }) {
  return one(
    'DELETE FROM sesuveca.conversacion WHERE id = $1 AND autor_id = $2 RETURNING id',
    [id, autorId],
  );
}

// ── Aprendizajes propuestos ────────────────────────────────────────────────

/**
 * Propone un aprendizaje. NO lo guarda en el conocimiento.
 *
 * Que un modelo haya redactado algo convincente dentro de un chat privado no lo
 * convierte en conocimiento del negocio: eso lo decide una persona, en la cola
 * de revisión.
 */
export async function proponerAprendizaje({
  experimentoId, conversacionId = null, propuestoPor, contenido, impacto = 'medio',
}) {
  const texto = String(contenido ?? '').trim();
  if (!texto) throw new Error('El aprendizaje necesita un contenido.');

  return one(
    `INSERT INTO sesuveca.aprendizaje_propuesto
       (experimento_id, conversacion_id, propuesto_por, contenido, impacto)
     VALUES ($1, $2, $3, $4, $5)
     RETURNING id, contenido, impacto, estado, creado_en`,
    [
      experimentoId, conversacionId, propuestoPor, texto.slice(0, 2000),
      ['alto', 'medio', 'bajo'].includes(impacto) ? impacto : 'medio',
    ],
  );
}

/**
 * La cola de propuestas del experimento.
 *
 * A diferencia de las conversaciones, esto NO se filtra por autor: una vez que
 * algo se propone como conocimiento del equipo, deja de ser privado. Es el
 * punto donde el contenido sale del chat de una persona.
 */
export async function listAprendizajesPropuestos({ experimentoId, estado = 'pendiente' }) {
  const where = ['a.experimento_id = $1'];
  const params = [experimentoId];

  if (estado) {
    params.push(estado);
    where.push(`a.estado = $${params.length}`);
  }

  return rows(
    `SELECT a.id, a.contenido, a.impacto, a.estado, a.creado_en, a.revisado_en,
            u.nombre AS propuesto_por_nombre,
            r.nombre AS revisado_por_nombre,
            c.titulo AS conversacion_titulo
     FROM sesuveca.aprendizaje_propuesto a
     LEFT JOIN sesuveca.usuario u ON u.id = a.propuesto_por
     LEFT JOIN sesuveca.usuario r ON r.id = a.revisado_por
     LEFT JOIN sesuveca.conversacion c ON c.id = a.conversacion_id
     WHERE ${where.join(' AND ')}
     ORDER BY a.creado_en DESC
     LIMIT 100`,
    params,
  );
}

export async function getAprendizajePropuesto(id) {
  return one(
    `SELECT a.*, e.proyecto_id
     FROM sesuveca.aprendizaje_propuesto a
     JOIN sesuveca.experimento e ON e.id = a.experimento_id
     WHERE a.id = $1`,
    [id],
  );
}

export async function revisarPropuesta({ id, estado, revisadoPor }) {
  if (!['sumado', 'descartado'].includes(estado)) {
    throw new Error('Estado inválido: usá "sumado" o "descartado".');
  }

  return one(
    `UPDATE sesuveca.aprendizaje_propuesto
     SET estado = $2, revisado_por = $3, revisado_en = now()
     WHERE id = $1 AND estado = 'pendiente'
     RETURNING id, estado, revisado_en`,
    [id, estado, revisadoPor],
  );
}

/** Cuántas esperan revisión — para el contador del resumen. */
export async function contarPropuestasPendientes(experimentoId) {
  const r = await one(
    `SELECT count(*) AS n FROM sesuveca.aprendizaje_propuesto
     WHERE experimento_id = $1 AND estado = 'pendiente'`,
    [experimentoId],
  );
  return Number(r?.n ?? 0);
}
