import { one, rows } from './client.js';

/**
 * Adjuntos: archivos que se procesan al subirlos.
 *
 * No se guarda el binario. El objetivo del adjunto es que la información entre
 * al sistema —de un PDF de laboratorio salen los valores del ensayo—, no tener
 * un depósito de archivos para mirar después. Por eso lo que persiste es el
 * texto extraído más la referencia de qué archivo lo produjo.
 *
 * El estado es lo que hace falta tabla aparte: el supervisor revisa cada
 * adjunto y decide si su contenido pasa al conocimiento del negocio. Nada entra
 * al digest solo.
 */

const MAX_TEXTO = 60_000;

export async function crearAdjunto({
  registroId, nombre, mime = null, bytes = null, texto = null, truncado = false,
}) {
  return one(
    `INSERT INTO sesuveca.adjunto (registro_id, nombre, mime, bytes, texto, truncado)
     VALUES ($1, $2, $3, $4, $5, $6)
     RETURNING id, nombre, mime, bytes, truncado, estado, creado_en`,
    [
      registroId,
      String(nombre).slice(0, 300),
      mime,
      bytes,
      texto ? String(texto).slice(0, MAX_TEXTO) : null,
      truncado === true,
    ],
  );
}

/** Los adjuntos de un registro. Sin el texto: la lista no lo necesita. */
export async function listAdjuntosDeRegistro(registroId) {
  return rows(
    `SELECT id, nombre, mime, bytes, truncado, estado, creado_en,
            length(texto) AS chars
     FROM sesuveca.adjunto
     WHERE registro_id = $1
     ORDER BY creado_en`,
    [registroId],
  );
}

export async function getAdjunto(id) {
  return one(
    `SELECT a.id, a.registro_id, a.nombre, a.mime, a.bytes, a.texto, a.truncado,
            a.estado, a.revisado_en, a.creado_en,
            r.experimento_id,
            u.nombre AS operador_nombre,
            rev.nombre AS revisado_por_nombre
     FROM sesuveca.adjunto a
     JOIN sesuveca.registro r ON r.id = a.registro_id
     JOIN sesuveca.usuario u ON u.id = r.operador_id
     LEFT JOIN sesuveca.usuario rev ON rev.id = a.revisado_por
     WHERE a.id = $1`,
    [id],
  );
}

/**
 * Los adjuntos de un experimento, para la cola de revisión del supervisor.
 *
 * Trae un recorte del texto y no el texto entero: la cola muestra de qué se
 * trata cada uno, y cargar 20 informes completos para pintar una lista es
 * desperdicio. El texto completo se pide al abrir uno.
 */
export async function listAdjuntosDeExperimento({ experimentoId, estado = null, limit = 50 }) {
  const where = ['r.experimento_id = $1'];
  const params = [experimentoId];

  if (estado) {
    params.push(estado);
    where.push(`a.estado = $${params.length}`);
  }

  params.push(Math.min(Number(limit) || 50, 200));

  return rows(
    `SELECT a.id, a.nombre, a.mime, a.bytes, a.truncado, a.estado, a.creado_en,
            length(a.texto) AS chars,
            left(a.texto, 400) AS preview,
            r.id AS registro_id, r.registrado_en,
            u.nombre AS operador_nombre,
            e.numero AS ejecucion_numero,
            p.nombre AS prueba_nombre
     FROM sesuveca.adjunto a
     JOIN sesuveca.registro r ON r.id = a.registro_id
     JOIN sesuveca.usuario u ON u.id = r.operador_id
     LEFT JOIN sesuveca.ejecucion e ON e.id = r.ejecucion_id
     LEFT JOIN sesuveca.prueba p ON p.id = e.prueba_id
     WHERE ${where.join(' AND ')}
     ORDER BY a.creado_en DESC
     LIMIT $${params.length}`,
    params,
  );
}

/**
 * Marca el adjunto como revisado.
 *
 * `sumado` significa que su contenido pasó al conocimiento del negocio;
 * `descartado`, que se miró y no aportaba. Las dos son decisiones tomadas por
 * una persona — que es justamente el punto: nada entra al digest solo.
 */
export async function revisarAdjunto({ adjuntoId, estado, revisadoPor }) {
  if (!['sumado', 'descartado'].includes(estado)) {
    throw new Error('Estado inválido: usá "sumado" o "descartado".');
  }

  return one(
    `UPDATE sesuveca.adjunto
     SET estado = $2, revisado_por = $3, revisado_en = now()
     WHERE id = $1
     RETURNING id, estado, revisado_en`,
    [adjuntoId, estado, revisadoPor],
  );
}

/** Cuántos esperan revisión — alimenta el contador del resumen del supervisor. */
export async function contarPendientes(experimentoId) {
  const r = await one(
    `SELECT count(*) AS n
     FROM sesuveca.adjunto a
     JOIN sesuveca.registro r ON r.id = a.registro_id
     WHERE r.experimento_id = $1 AND a.estado = 'pendiente'`,
    [experimentoId],
  );
  return Number(r?.n ?? 0);
}
