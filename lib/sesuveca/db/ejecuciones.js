import { one, rows, transaction } from './client.js';

/**
 * Ejecuciones — una corrida concreta de una prueba.
 *
 * La #3 a 160 bar y la #4 a 180 bar son dos ejecuciones de "Resistencia a
 * compresión". El `numero` es correlativo por prueba y visible en toda la app
 * ("la ejecución #3 contradice la hipótesis"), así que tiene que ser estable:
 * se asigna al crear y no se reordena nunca.
 *
 * La validación del supervisor vive en la misma fila. Lo que escribe al validar
 * —"el fallo a 160 bar es por presión, no por humedad"— es dato ingresado por
 * alguien que conoce el proceso, no texto generado.
 */

const MAX_RESUMEN = 2000;
const MAX_NOTA = 2000;

const ESTADOS = ['en_curso', 'parcial', 'completa', 'descartada'];

// ── Lectura ────────────────────────────────────────────────────────────────

export async function listEjecuciones({ pruebaId, limit = 50 } = {}) {
  return rows(
    `SELECT e.id, e.numero, e.condiciones, e.estado, e.resumen,
            e.validada_en, e.validacion_nota,
            e.iniciada_en, e.cerrada_en,
            u.nombre AS validada_por_nombre,
            (SELECT count(*) FROM sesuveca.registro r WHERE r.ejecucion_id = e.id)
              AS registros_count
     FROM sesuveca.ejecucion e
     LEFT JOIN sesuveca.usuario u ON u.id = e.validada_por
     WHERE e.prueba_id = $1
     ORDER BY e.numero DESC
     LIMIT $2`,
    [pruebaId, Math.min(Number(limit) || 50, 200)],
  );
}

/**
 * Todas las ejecuciones del experimento, atravesando las pruebas.
 *
 * Es lo que necesitan el contador del Director ("8 ejecuciones") y la Historia,
 * que mezclan ejecuciones de todas las pruebas en una sola línea de tiempo.
 */
export async function listEjecucionesDeExperimento({ experimentoId, limit = 100 } = {}) {
  return rows(
    `SELECT e.id, e.numero, e.condiciones, e.estado, e.resumen,
            e.validada_en, e.validacion_nota, e.iniciada_en, e.cerrada_en,
            p.id AS prueba_id, p.nombre AS prueba_nombre,
            u.nombre AS validada_por_nombre
     FROM sesuveca.ejecucion e
     JOIN sesuveca.prueba p ON p.id = e.prueba_id
     LEFT JOIN sesuveca.usuario u ON u.id = e.validada_por
     WHERE p.experimento_id = $1
     ORDER BY e.iniciada_en DESC
     LIMIT $2`,
    [experimentoId, Math.min(Number(limit) || 100, 500)],
  );
}

export async function getEjecucion(id) {
  return one(
    `SELECT e.id, e.numero, e.condiciones, e.estado, e.resumen,
            e.validada_por, e.validada_en, e.validacion_nota,
            e.iniciada_en, e.cerrada_en,
            p.id AS prueba_id, p.nombre AS prueba_nombre, p.template_version,
            x.id AS experimento_id, x.nombre AS experimento_nombre,
            u.nombre AS validada_por_nombre
     FROM sesuveca.ejecucion e
     JOIN sesuveca.prueba p ON p.id = e.prueba_id
     JOIN sesuveca.experimento x ON x.id = p.experimento_id
     LEFT JOIN sesuveca.usuario u ON u.id = e.validada_por
     WHERE e.id = $1`,
    [id],
  );
}

// ── Escritura ──────────────────────────────────────────────────────────────

/**
 * Crea una ejecución con el siguiente número de la prueba.
 *
 * En transacción y con `FOR UPDATE` sobre la prueba: dos supervisores creando
 * a la vez calcularían el mismo `max(numero) + 1` y el UNIQUE los rechazaría.
 * Bloquear la fila de la prueba serializa el cálculo del correlativo.
 */
export async function crearEjecucion({
  pruebaId, condiciones = {}, resumen = null, creadoPor = null,
}) {
  return transaction(async (client) => {
    await client.query('SELECT id FROM sesuveca.prueba WHERE id = $1 FOR UPDATE', [pruebaId]);

    const { rows: [{ siguiente }] } = await client.query(
      `SELECT coalesce(max(numero), 0) + 1 AS siguiente
       FROM sesuveca.ejecucion WHERE prueba_id = $1`,
      [pruebaId],
    );

    const { rows: [ejecucion] } = await client.query(
      `INSERT INTO sesuveca.ejecucion (prueba_id, numero, condiciones, resumen, creado_por)
       VALUES ($1, $2, $3::jsonb, $4, $5)
       RETURNING id, numero, condiciones, estado, resumen, iniciada_en`,
      [
        pruebaId, siguiente, JSON.stringify(condiciones ?? {}),
        limpiar(resumen, MAX_RESUMEN), creadoPor,
      ],
    );

    return ejecucion;
  });
}

export async function actualizarEjecucion(id, { condiciones, estado, resumen }) {
  if (estado && !ESTADOS.includes(estado)) {
    throw new Error(`Estado inválido: ${estado}.`);
  }

  return one(
    `UPDATE sesuveca.ejecucion
     SET condiciones = coalesce($2::jsonb, condiciones),
         estado      = coalesce($3, estado),
         resumen     = coalesce($4, resumen),
         -- Cerrar es un efecto de pasar a un estado terminal, no un campo que
         -- el cliente mande: así no queda una ejecución "completa" sin fecha.
         --
         -- "parcial" cuenta como ABIERTA: se le siguen cargando aportes, y
         -- RegistroForm la ofrece junto con "en_curso". Por eso reabrir una
         -- corrida cerrada tiene que limpiar la fecha — conservarla dejaba
         -- ejecuciones abiertas con fecha de cierre.
         cerrada_en  = CASE
                         WHEN $3 IS NULL THEN cerrada_en
                         WHEN $3 IN ('completa', 'descartada') THEN coalesce(cerrada_en, now())
                         ELSE NULL
                       END
     WHERE id = $1
     RETURNING id, numero, condiciones, estado, resumen, iniciada_en, cerrada_en`,
    [
      id,
      condiciones === undefined ? null : JSON.stringify(condiciones),
      estado ?? null,
      limpiar(resumen, MAX_RESUMEN),
    ],
  );
}

/**
 * El supervisor valida la ejecución y deja su conclusión.
 *
 * La nota es obligatoria: una validación sin fundamento no aporta nada al
 * historial, y es justo lo que después se lee para entender por qué se decidió
 * lo que se decidió.
 */
export async function validarEjecucion({ ejecucionId, validadaPor, nota }) {
  const limpia = limpiar(nota, MAX_NOTA);
  if (!limpia) {
    throw new Error('La validación necesita una nota: qué se concluyó y por qué.');
  }

  return one(
    `UPDATE sesuveca.ejecucion
     SET validada_por = $2, validada_en = now(), validacion_nota = $3
     WHERE id = $1
     RETURNING id, numero, validada_en, validacion_nota`,
    [ejecucionId, validadaPor, limpia],
  );
}

function limpiar(texto, max) {
  if (texto === null || texto === undefined) return null;
  return String(texto).trim().slice(0, max) || null;
}
