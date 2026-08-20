import { rows } from './client.js';

/**
 * La historia del experimento.
 *
 * "No se escribe a mano — emerge de los aportes, validaciones y decisiones del
 * equipo." Eso está tomado literal: NO hay tabla de eventos. El timeline se
 * DERIVA de las tablas que ya existen, uniendo sus marcas de tiempo.
 *
 * Por qué así y no con un log de eventos:
 *
 *   · No puede desincronizarse. Un log paralelo se desvía apenas alguien
 *     escribe por otra vía —un script, una corrección a mano en la base— y a
 *     partir de ahí la historia miente sin que nadie se entere.
 *   · Funciona hacia atrás. Todo lo cargado antes de que existiera esta
 *     pantalla ya aparece, sin backfill.
 *   · Borrar borra de verdad. Si se elimina una ejecución, su entrada
 *     desaparece sola; con un log habría que acordarse de limpiarla.
 *
 * El costo: solo se pueden contar hechos que dejaron una fila con fecha. Un
 * cambio de estado sin columna propia —"pasó de parcial a completa"— no se
 * puede reconstruir. Si alguna vez hace falta registrar eso, ahí sí conviene
 * una tabla de eventos; hasta entonces sería mantenerla por nada.
 *
 * La redacción NO pasa por el modelo. Cada tipo de hecho tiene su plantilla
 * (lib/sesuveca/historia/narrar.js): es determinístico, gratis e instantáneo.
 */

// Cada rama trae hasta esto antes de unir. Sin el tope, un experimento con
// 15.000 registros ordenaría las 15.000 filas para mostrar 50.
const POR_RAMA = 200;

/**
 * Devuelve los hechos del experimento, más nuevo primero.
 *
 * Todas las ramas del UNION tienen que producir exactamente las mismas
 * columnas y en el mismo orden: Postgres las une por posición, no por nombre.
 * Las que no aplican a una rama van en NULL con su cast explícito, porque sin
 * el cast el planner no puede inferir el tipo de una columna que arranca en
 * NULL en la primera rama.
 */
export async function listHistoria({ experimentoId, limit = 60 } = {}) {
  const tope = Math.min(Number(limit) || 60, 200);

  const resultado = await rows(
    `WITH hechos AS (
       -- Aportes cargados por los operadores
       (SELECT 'aporte'::text        AS tipo,
               r.id                  AS ref_id,
               r.registrado_en       AS ocurrido_en,
               u.nombre              AS actor,
               p.nombre              AS prueba,
               e.numero              AS ejecucion_numero,
               r.nota                AS texto,
               r.valores             AS datos,
               NULL::text            AS extra
        FROM sesuveca.registro r
        JOIN sesuveca.usuario u ON u.id = r.operador_id
        LEFT JOIN sesuveca.ejecucion e ON e.id = r.ejecucion_id
        LEFT JOIN sesuveca.prueba p ON p.id = e.prueba_id
        WHERE r.experimento_id = $1
        ORDER BY r.registrado_en DESC
        LIMIT $2)

       UNION ALL

       -- Validaciones del supervisor sobre una corrida
       (SELECT 'validacion', e.id, e.validada_en, u.nombre, p.nombre, e.numero,
               e.validacion_nota, NULL::jsonb, NULL::text
        FROM sesuveca.ejecucion e
        JOIN sesuveca.prueba p ON p.id = e.prueba_id
        LEFT JOIN sesuveca.usuario u ON u.id = e.validada_por
        WHERE p.experimento_id = $1 AND e.validada_en IS NOT NULL
        ORDER BY e.validada_en DESC
        LIMIT $2)

       UNION ALL

       -- Corridas abiertas
       (SELECT 'ejecucion_creada', e.id, e.iniciada_en, u.nombre, p.nombre, e.numero,
               e.resumen, e.condiciones, e.estado
        FROM sesuveca.ejecucion e
        JOIN sesuveca.prueba p ON p.id = e.prueba_id
        LEFT JOIN sesuveca.usuario u ON u.id = e.creado_por
        WHERE p.experimento_id = $1
        ORDER BY e.iniciada_en DESC
        LIMIT $2)

       UNION ALL

       -- Pruebas definidas
       (SELECT 'prueba_creada', p.id, p.creado_en, u.nombre, p.nombre, NULL::integer,
               p.descripcion, NULL::jsonb, NULL::text
        FROM sesuveca.prueba p
        LEFT JOIN sesuveca.usuario u ON u.id = p.creado_por
        WHERE p.experimento_id = $1
        ORDER BY p.creado_en DESC
        LIMIT $2)

       UNION ALL

       -- Criterios de éxito definidos
       (SELECT 'criterio_creado', c.id, c.creado_en, u.nombre, p.nombre, NULL::integer,
               c.descripcion, NULL::jsonb, NULL::text
        FROM sesuveca.criterio_exito c
        LEFT JOIN sesuveca.prueba p ON p.id = c.prueba_id
        LEFT JOIN sesuveca.usuario u ON u.id = c.creado_por
        WHERE c.experimento_id = $1
        ORDER BY c.creado_en DESC
        LIMIT $2)

       UNION ALL

       -- Archivos procesados
       (SELECT 'adjunto', a.id, a.creado_en, u.nombre, p.nombre, e.numero,
               a.nombre, NULL::jsonb, a.estado
        FROM sesuveca.adjunto a
        JOIN sesuveca.registro r ON r.id = a.registro_id
        JOIN sesuveca.usuario u ON u.id = r.operador_id
        LEFT JOIN sesuveca.ejecucion e ON e.id = r.ejecucion_id
        LEFT JOIN sesuveca.prueba p ON p.id = e.prueba_id
        WHERE r.experimento_id = $1
        ORDER BY a.creado_en DESC
        LIMIT $2)

       UNION ALL

       -- Feedback de la dirección.
       -- SOLO el de alcance 'equipo': la Historia la lee cualquiera del
       -- experimento, así que un privado acá sería filtrarlo por la puerta de
       -- atrás. Los privados se leen en su sección, con el filtro puesto.
       (SELECT 'feedback', f.id, f.creado_en, u.nombre, p.nombre, NULL::integer,
               f.texto, NULL::jsonb, f.alcance
        FROM sesuveca.feedback f
        JOIN sesuveca.usuario u ON u.id = f.autor_id
        LEFT JOIN sesuveca.prueba p ON p.id = f.prueba_id
        WHERE f.experimento_id = $1 AND f.alcance = 'equipo'
        ORDER BY f.creado_en DESC
        LIMIT $2)
     )
     SELECT * FROM hechos
     WHERE ocurrido_en IS NOT NULL
     -- El desempate por tipo e id no es cosmético: sin él, dos hechos del mismo
     -- instante —lo normal al definir varias pruebas de una sentada— salen en
     -- orden distinto en cada carga y la lista "salta" al refrescar.
     ORDER BY ocurrido_en DESC, tipo, ref_id
     LIMIT $3`,
    [experimentoId, POR_RAMA, tope],
  );

  return resultado.map((h) => ({
    // El id de la fila no alcanza como key: una ejecución aparece dos veces
    // (creada y validada) con el mismo uuid.
    id: `${h.tipo}:${h.ref_id}`,
    tipo: h.tipo,
    clase: CLASE_POR_TIPO[h.tipo] ?? 'aporte',
    ocurridoEn: h.ocurrido_en,
    actor: h.actor,
    prueba: h.prueba,
    ejecucionNumero: h.ejecucion_numero,
    texto: h.texto,
    datos: h.datos,
    extra: h.extra,
  }));
}

/**
 * El color del punto en el timeline, según el mockup:
 * verde para lo que se aporta, azul para las decisiones que dan estructura,
 * ámbar para el feedback.
 */
const CLASE_POR_TIPO = {
  aporte: 'aporte',
  adjunto: 'aporte',
  validacion: 'decision',
  prueba_creada: 'decision',
  ejecucion_creada: 'decision',
  criterio_creado: 'decision',
  feedback: 'feedback',
};
