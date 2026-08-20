import { one } from './client.js';
import { evaluarCriterios } from './criterios.js';

/**
 * Los cinco medidores del resumen de dirección.
 *
 * El mockup los muestra como barras con una etiqueta: Hipótesis, Éxito,
 * Ejecución, Conocimiento, Documentación.
 *
 * CUATRO DE LOS CINCO SON CÁLCULOS. Al leer el mockup parecen todos juicio del
 * sistema, pero solo uno lo es de verdad:
 *
 *   ÉXITO         criterios cumplidos / criterios evaluables        [C]
 *   EJECUCIÓN     corridas cerradas / corridas totales              [C]
 *   CONOCIMIENTO  criterios con datos suficientes / evaluables      [C]
 *   DOCUMENTACIÓN corridas validadas / corridas cerradas            [C]
 *   HIPÓTESIS     ¿la evidencia la sostiene?                        [IA]
 *
 * Solo la última necesita leer el enunciado de la hipótesis contra los
 * resultados. Las otras cuatro son fracciones — mandarlas al modelo sería pagar
 * y esperar por un número que ya está en la base, y encima perder el
 * determinismo.
 *
 * La hipótesis NO se calcula acá: este módulo devuelve el resto y el material
 * que el modelo necesita. Ver lib/sesuveca/knowledge/sintetizar.js.
 */

/** Cada medidor lleva `valor` 0..1 para la barra y una etiqueta corta. */
function medidor(clave, etiqueta, valor, detalle) {
  return {
    clave,
    etiqueta,
    // Sin datos la barra queda en cero pero el texto lo aclara: una barra vacía
    // puede leerse como "va mal" cuando en realidad es "todavía no se sabe".
    valor: valor === null ? 0 : Math.max(0, Math.min(1, valor)),
    sinDatos: valor === null,
    detalle,
    origen: 'calculado',
  };
}

export async function medidoresDeterministas(experimentoId) {
  const [criterios, corridas] = await Promise.all([
    evaluarCriterios(experimentoId),
    one(
      `SELECT count(*)                                                    AS total,
              count(*) FILTER (WHERE e.estado IN ('completa','descartada')) AS cerradas,
              count(*) FILTER (WHERE e.validada_en IS NOT NULL)           AS validadas
       FROM sesuveca.ejecucion e
       JOIN sesuveca.prueba p ON p.id = e.prueba_id
       WHERE p.experimento_id = $1`,
      [experimentoId],
    ),
  ]);

  const total = Number(corridas?.total ?? 0);
  const cerradas = Number(corridas?.cerradas ?? 0);
  const validadas = Number(corridas?.validadas ?? 0);

  const { evaluables, cumplidos, sinDatos } = criterios;
  const conDatos = evaluables - sinDatos;

  return {
    exito: medidor(
      'exito', 'Éxito',
      evaluables ? cumplidos / evaluables : null,
      evaluables ? `${cumplidos} de ${evaluables} criterios` : 'Sin criterios cargados',
    ),

    ejecucion: medidor(
      'ejecucion', 'Ejecución',
      total ? cerradas / total : null,
      total
        ? `${total} ${total === 1 ? 'ejecución' : 'ejecuciones'}`
          + `${cerradas < total ? `, ${total - cerradas} en curso` : ''}`
        : 'Sin ejecuciones',
    ),

    // "Cuánto de lo que queríamos saber ya lo sabemos". Un criterio sin
    // mediciones suficientes es una pregunta todavía abierta — que es
    // exactamente lo que el mockup dice con "Costo aún abierto".
    conocimiento: medidor(
      'conocimiento', 'Conocimiento',
      evaluables ? conDatos / evaluables : null,
      sinDatos
        ? `${sinDatos} ${sinDatos === 1 ? 'criterio' : 'criterios'} sin datos suficientes`
        : (evaluables ? 'Todos los criterios tienen datos' : 'Sin criterios cargados'),
    ),

    // Sobre las cerradas y no sobre el total: una corrida en curso todavía no
    // se puede validar, y contarla como pendiente castigaría por estar
    // trabajando.
    documentacion: medidor(
      'documentacion', 'Documentación',
      cerradas ? validadas / cerradas : null,
      cerradas
        ? `${validadas} de ${cerradas} corridas cerradas validadas`
        : 'Nada cerrado todavía',
    ),

    // Material para el juicio [IA] sobre la hipótesis.
    contexto: { total, cerradas, validadas, criterios },
  };
}
