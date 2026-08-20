import { one, rows, transaction } from './client.js';
import { contextoDeAnomalias } from './anomalias.js';
import { evaluarCriterios } from './criterios.js';
import { contarPendientes } from './adjuntos.js';

/**
 * "Necesita tu atención": la cola del supervisor.
 *
 * Los ítems se CALCULAN —desvíos por z-score, campos requeridos vacíos,
 * criterios que no se cumplen— y encima se aplica la decisión que ya se tomó
 * sobre cada uno. Nada de esto pasa por el modelo: son consultas.
 *
 * Cada ítem lleva una `clave` estable armada con lo que lo produjo
 * (`desvio:{registroId}:{campo}`). Es lo que permite marcar uno como revisado
 * sin guardar el ítem entero — que envejecería mal, porque el valor de
 * referencia de un desvío cambia a medida que entran registros nuevos.
 */

/**
 * Los ítems abiertos, más urgente primero.
 *
 * `incluirResueltos` trae también los ya marcados, para poder revisar qué se
 * decidió.
 */
export async function colaDeAtencion({ experimentoId, incluirResueltos = false }) {
  const [anomalias, criterios, adjuntosPendientes, decisiones] = await Promise.all([
    contextoDeAnomalias({ experimentoId }),
    evaluarCriterios(experimentoId),
    contarPendientes(experimentoId),
    listDecisiones(experimentoId),
  ]);

  const porClave = new Map(decisiones.map((d) => [d.clave, d]));
  const items = [];

  // ── Desvíos estadísticos ────────────────────────────────────────────────
  for (const d of anomalias.desvios) {
    items.push({
      clave: `desvio:${d.registroId}:${d.campo}`,
      tipo: 'desvio',
      // Urgencia solo para ordenar. No es una escala de gravedad: un valor
      // atípico puede ser correcto.
      peso: 3,
      titulo: `${d.label} se aleja de lo habitual en ${d.prueba}`,
      detalle: `${d.valor}${d.unidad ? ` ${d.unidad}` : ''} contra un promedio de `
        + `${d.media}${d.unidad ? ` ${d.unidad}` : ''} ± ${d.desvio}, sobre `
        + `${d.muestraBase} registros previos.`,
      // El origen se marca para que la UI lo presente como sospecha y no como
      // hecho: es la misma advertencia que va al modelo en anomalias.js.
      esSospecha: true,
      operador: d.operador,
      ejecucionNumero: d.ejecucionNumero,
    });
  }

  // ── Campos requeridos sin cargar ────────────────────────────────────────
  for (const f of anomalias.faltantes) {
    items.push({
      clave: `falta:${f.registroId}:${f.campo}`,
      tipo: 'falta',
      peso: 2,
      titulo: `Falta el dato de ${f.label} en un aporte de ${f.operador}`,
      detalle: 'No bloqueante, pero afecta la comparación entre corridas si se repite.',
      esSospecha: false,
      operador: f.operador,
      ejecucionNumero: f.ejecucionNumero,
      // Es el caso donde "pedirle el dato a alguien" tiene sentido.
      pedibleA: f.operador,
    });
  }

  // ── Criterios que no se cumplen, o que no alcanzan a concluir ───────────
  for (const c of criterios.detalle) {
    if (!c.evaluable) continue;

    // Medido poco y sin alcanzar: no es un incumplimiento, es una señal que
    // necesita más corridas. Presentarlo como "no cumple" sobre una medición
    // podría hacer que se abandone algo por una corrida parcial.
    if (c.insuficiente) {
      items.push({
        clave: `criterio-abierto:${c.id}`,
        tipo: 'criterio',
        peso: 3,
        titulo: `Falta medir: ${c.descripcion}`,
        detalle: `Hay ${c.mediciones} ${c.mediciones === 1 ? 'medición' : 'mediciones'} y `
          + `${c.mediciones === 1 ? 'no alcanzó' : 'ninguna alcanzó'} el umbral, pero no `
          + 'alcanza para concluir. Hace falta al menos una corrida más'
          + `${c.pruebaNombre ? ` de ${c.pruebaNombre}` : ''}.`,
        esSospecha: false,
      });
      continue;
    }

    if (c.cumplido !== false) continue;

    items.push({
      clave: `criterio:${c.id}`,
      tipo: 'criterio',
      peso: 4,
      titulo: `No se cumple: ${c.descripcion}`,
      detalle: `Ninguna de las ${c.mediciones} mediciones alcanzó el umbral`
        + `${c.pruebaNombre ? ` en ${c.pruebaNombre}` : ''}.`,
      esSospecha: false,
    });
  }

  const conEstado = items.map((i) => {
    const d = porClave.get(i.clave);
    return {
      ...i,
      estado: d?.estado ?? null,
      revisadoPor: d?.revisado_por_nombre ?? null,
      revisadoEn: d?.revisado_en ?? null,
      tareaId: d?.tarea_id ?? null,
    };
  });

  const abiertos = conEstado.filter((i) => !i.estado);

  return {
    items: incluirResueltos ? conEstado : abiertos,
    abiertos: abiertos.length,
    resueltos: conEstado.length - abiertos.length,
    // Los adjuntos por revisar son otra cola —tienen su propia pantalla— pero
    // el contador va acá porque también espera una decisión del supervisor.
    adjuntosPendientes,
    metodo: anomalias.metodo,
  };
}

async function listDecisiones(experimentoId) {
  return rows(
    `SELECT a.clave, a.estado, a.tarea_id, a.revisado_en, u.nombre AS revisado_por_nombre
     FROM sesuveca.atencion_revisada a
     LEFT JOIN sesuveca.usuario u ON u.id = a.revisado_por
     WHERE a.experimento_id = $1`,
    [experimentoId],
  );
}

/**
 * Marca un ítem como resuelto.
 *
 * `ON CONFLICT DO UPDATE` y no un INSERT a secas: quien ignoró algo puede
 * después marcarlo revisado, y al revés.
 */
export async function resolverItem({ experimentoId, clave, estado, revisadoPor, tareaId = null }) {
  if (!['revisado', 'ignorado', 'pedido'].includes(estado)) {
    throw new Error('Estado inválido: usá "revisado", "ignorado" o "pedido".');
  }

  return one(
    `INSERT INTO sesuveca.atencion_revisada
       (experimento_id, clave, estado, tarea_id, revisado_por)
     VALUES ($1, $2, $3, $4, $5)
     ON CONFLICT (experimento_id, clave) DO UPDATE
     SET estado = EXCLUDED.estado,
         tarea_id = EXCLUDED.tarea_id,
         revisado_por = EXCLUDED.revisado_por,
         revisado_en = now()
     RETURNING clave, estado, revisado_en`,
    [experimentoId, clave, estado, tareaId, revisadoPor],
  );
}

/**
 * "Pedir a X": crea la tarea y marca el ítem, en una sola transacción.
 *
 * Si se crearan por separado y fallara la marca, quedaría la tarea creada y el
 * ítem seguiría en la cola — y al segundo intento habría dos tareas pidiendo lo
 * mismo.
 */
export async function pedirDato({
  experimentoId, clave, descripcion, asignadoA, creadaPor,
}) {
  return transaction(async (client) => {
    const { rows: [tarea] } = await client.query(
      `INSERT INTO sesuveca.tarea (experimento_id, asignado_a, creada_por, descripcion)
       VALUES ($1, $2, $3, $4)
       RETURNING id, descripcion, estado`,
      [experimentoId, asignadoA, creadaPor, descripcion],
    );

    await client.query(
      `INSERT INTO sesuveca.atencion_revisada
         (experimento_id, clave, estado, tarea_id, revisado_por)
       VALUES ($1, $2, 'pedido', $3, $4)
       ON CONFLICT (experimento_id, clave) DO UPDATE
       SET estado = 'pedido', tarea_id = EXCLUDED.tarea_id,
           revisado_por = EXCLUDED.revisado_por, revisado_en = now()`,
      [experimentoId, clave, tarea.id, creadaPor],
    );

    return tarea;
  });
}
