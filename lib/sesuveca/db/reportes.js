import { one, rows, transaction } from './client.js';

/**
 * Reportes: fotos del experimento en un período.
 *
 * No se editan. Se generan, se revisan y se aprueban — o se regeneran con otra
 * entrada. Ver la nota de 005_reportes.sql.
 */

const MAX_NOTA = 2000;

/**
 * Desde cuándo cubre el próximo reporte.
 *
 * Arranca donde terminó el último APROBADO, no el último generado: los
 * borradores descartados no deberían mover el corte y dejar un hueco de días
 * que nunca entró en ningún reporte firmado.
 *
 * `null` cuando no hay ninguno aprobado — el primero cubre todo.
 */
export async function ventanaSiguiente(experimentoId) {
  const r = await one(
    `SELECT hasta FROM sesuveca.reporte
     WHERE experimento_id = $1 AND estado = 'aprobado'
     ORDER BY hasta DESC LIMIT 1`,
    [experimentoId],
  );
  return { desde: r?.hasta ?? null, hasta: new Date().toISOString() };
}

export async function listReportes({ experimentoId, limit = 20 }) {
  return rows(
    `SELECT r.id, r.version, r.desde, r.hasta, r.estado, r.enfoque,
            r.generado_en, r.aprobado_en, r.nota_aprobacion,
            r.contenido -> 'titular' AS titular,
            r.cobertura,
            g.nombre AS generado_por_nombre,
            a.nombre AS aprobado_por_nombre
     FROM sesuveca.reporte r
     LEFT JOIN sesuveca.usuario g ON g.id = r.generado_por
     LEFT JOIN sesuveca.usuario a ON a.id = r.aprobado_por
     WHERE r.experimento_id = $1
     ORDER BY r.generado_en DESC
     LIMIT $2`,
    [experimentoId, Math.min(Number(limit) || 20, 100)],
  );
}

export async function getReporte(id) {
  return one(
    `SELECT r.*, g.nombre AS generado_por_nombre, a.nombre AS aprobado_por_nombre,
            e.nombre AS experimento_nombre, p.nombre AS proyecto_nombre
     FROM sesuveca.reporte r
     JOIN sesuveca.experimento e ON e.id = r.experimento_id
     JOIN sesuveca.proyecto p ON p.id = e.proyecto_id
     LEFT JOIN sesuveca.usuario g ON g.id = r.generado_por
     LEFT JOIN sesuveca.usuario a ON a.id = r.aprobado_por
     WHERE r.id = $1`,
    [id],
  );
}

/** El borrador vigente, si hay uno. */
export async function borradorVigente(experimentoId) {
  return one(
    `SELECT id, version, desde, hasta, contenido, datos, cobertura, enfoque,
            generado_en, estado
     FROM sesuveca.reporte
     WHERE experimento_id = $1 AND estado = 'borrador'
     ORDER BY generado_en DESC LIMIT 1`,
    [experimentoId],
  );
}

/**
 * Guarda un borrador nuevo.
 *
 * Los borradores anteriores pasan a `reemplazado` en la misma transacción: dos
 * borradores vigentes a la vez dejarían la pantalla sin saber cuál mostrar, y
 * aprobar el equivocado sería fácil. Los APROBADOS no se tocan nunca — son
 * historia firmada.
 */
export async function guardarBorrador({
  experimentoId, desde, hasta, contenido, datos, cobertura, enfoque = null, generadoPor,
}) {
  return transaction(async (client) => {
    await client.query(
      `UPDATE sesuveca.reporte SET estado = 'reemplazado'
       WHERE experimento_id = $1 AND estado = 'borrador'`,
      [experimentoId],
    );

    const { rows: [{ siguiente }] } = await client.query(
      `SELECT coalesce(max(version), 0) + 1 AS siguiente
       FROM sesuveca.reporte WHERE experimento_id = $1`,
      [experimentoId],
    );

    const { rows: [reporte] } = await client.query(
      `INSERT INTO sesuveca.reporte
         (experimento_id, version, desde, hasta, contenido, datos, cobertura,
          enfoque, generado_por)
       VALUES ($1, $2, $3, $4, $5::jsonb, $6::jsonb, $7::jsonb, $8, $9)
       RETURNING id, version, desde, hasta, contenido, datos, cobertura, enfoque,
                 estado, generado_en`,
      [
        experimentoId, siguiente, desde, hasta,
        JSON.stringify(contenido), JSON.stringify(datos), JSON.stringify(cobertura),
        enfoque, generadoPor,
      ],
    );

    return reporte;
  });
}

/**
 * Aprobar es firmar: queda inmutable.
 *
 * No bloquea si hay trabajo pendiente. En una planta siempre hay algo en vuelo,
 * y trabar la aprobación empujaría a marcar cosas como revisadas sin revisarlas
 * solo para destrabar el reporte — que es peor que aprobar sabiendo.
 *
 * Lo que sí pasa: el reporte declara sus huecos en `cobertura`, esa declaración
 * viaja al export, y queda congelada acá junto a la firma.
 */
export async function aprobarReporte({ reporteId, aprobadoPor, nota = null }) {
  const r = await one(
    `UPDATE sesuveca.reporte
     SET estado = 'aprobado', aprobado_por = $2, aprobado_en = now(),
         nota_aprobacion = $3
     WHERE id = $1 AND estado = 'borrador'
     RETURNING id, version, estado, aprobado_en, nota_aprobacion`,
    [reporteId, aprobadoPor, nota ? String(nota).trim().slice(0, MAX_NOTA) || null : null],
  );

  if (!r) throw new Error('Solo se puede aprobar un borrador vigente.');
  return r;
}

/**
 * ¿El reporte quedó viejo?
 *
 * Compara los conteos con que se generó contra los de hoy. Un PDF de agosto se
 * ve igual esté vigente o no; esto es lo que permite decirlo.
 */
export async function desactualizacion(reporte) {
  const actual = await one(
    `SELECT
       (SELECT count(*) FROM sesuveca.registro r
         WHERE r.experimento_id = $1)                        AS aportes,
       (SELECT count(*) FROM sesuveca.ejecucion e
         JOIN sesuveca.prueba p ON p.id = e.prueba_id
         WHERE p.experimento_id = $1)                        AS ejecuciones`,
    [reporte.experimento_id],
  );

  const antes = reporte.datos?.totales ?? {};
  const cambios = [];

  const aportes = Number(actual?.aportes ?? 0) - Number(antes.aportes ?? 0);
  const ejecuciones = Number(actual?.ejecuciones ?? 0) - Number(antes.ejecuciones ?? 0);

  if (aportes > 0) cambios.push(`${aportes} ${aportes === 1 ? 'aporte nuevo' : 'aportes nuevos'}`);
  if (ejecuciones > 0) {
    cambios.push(`${ejecuciones} ${ejecuciones === 1 ? 'ejecución nueva' : 'ejecuciones nuevas'}`);
  }

  return { viejo: cambios.length > 0, cambios };
}
