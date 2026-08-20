/**
 * Seed de demo — el experimento "Briquetas" tal como aparece en el mockup.
 *
 *   node lib/sesuveca/db/seed-demo.mjs
 *
 * Sirve para ver las pantallas con contenido real: 3 pruebas, 8 ejecuciones,
 * criterios de éxito que dan "2 de 3" y aportes repartidos en el tiempo.
 *
 * Es idempotente por nombre de experimento: si ya existe, no hace nada. Para
 * regenerarlo, borrar el experimento (el CASCADE se lleva pruebas, ejecuciones
 * y registros).
 *
 * NO crea supervisores ni gestión: esas cuentas llevan contraseña y las
 * contraseñas no se siembran desde un archivo versionado (mismo criterio que
 * seed.mjs). Los operadores sí, porque entran sin contraseña.
 *
 * Si hay un supervisor cargado, se lo usa para firmar la validación de la
 * ejecución #3. Si no hay ninguno, esa validación se omite y se avisa.
 */

import { createDirectPool } from './client.js';

const OPERADORES = ['Marisol Peña', 'Tomás Reyes'];

const HIPOTESIS =
  'Bajando la humedad al 12 % antes del prensado, la resistencia a compresión se '
  + 'mantiene y el tiempo de secado baja de 14.5 h a menos de 10 h, sin subir el '
  + 'costo por unidad más de un 1 %.';

// Las pruebas del mockup, cada una con su propio set de campos: es exactamente
// el motivo por el que el template bajó de experimento a prueba.
const PRUEBAS = [
  {
    nombre: 'Resistencia a compresión',
    descripcion: 'Carga máxima que soporta la briqueta antes de fisurar.',
    campos: [
      { id: 'humedad', label: 'Humedad', tipo: 'numero', unidad: '%', requerido: true },
      { id: 'presion', label: 'Presión de prensado', tipo: 'numero', unidad: 'bar', requerido: true },
      { id: 'resistencia', label: 'Resistencia', tipo: 'numero', unidad: 'kgf', requerido: true },
      { id: 'fisuras', label: 'Fisuras a las 48 h', tipo: 'seleccion', opciones: ['sin fisuras', 'leves', 'severas'], requerido: false },
    ],
  },
  {
    nombre: 'Tiempo de secado',
    descripcion: 'Horas hasta alcanzar la humedad objetivo.',
    campos: [
      { id: 'humedad_inicial', label: 'Humedad inicial', tipo: 'numero', unidad: '%', requerido: true },
      { id: 'horas', label: 'Horas de secado', tipo: 'numero', unidad: 'h', requerido: true },
      { id: 'secadero', label: 'Secadero', tipo: 'seleccion', opciones: ['1', '2'], requerido: false },
    ],
  },
  {
    nombre: 'Costo por unidad',
    descripcion: 'Variación de costo frente al proceso actual.',
    campos: [
      { id: 'costo_delta', label: 'Variación de costo', tipo: 'numero', unidad: '%', requerido: true },
      { id: 'lote', label: 'Tipo de lote', tipo: 'seleccion', opciones: ['piloto', 'escala'], requerido: false },
    ],
  },
];

// Dos se cumplen y uno no: da el "2 de 3 criterios" del mockup, calculado y no
// escrito a mano.
const CRITERIOS = [
  { prueba: 'Resistencia a compresión', descripcion: 'Resistencia de al menos 45 kgf', campo: 'resistencia', operador: '>=', umbral: 45 },
  { prueba: 'Tiempo de secado', descripcion: 'Secado en 10 horas o menos', campo: 'horas', operador: '<=', umbral: 10 },
  { prueba: 'Costo por unidad', descripcion: 'El costo por unidad no sube más de 1 %', campo: 'costo_delta', operador: '<=', umbral: 1 },
];

// Cada ejecución con sus condiciones y los aportes que le corresponden.
// `dias` es cuántos días atrás ocurrió, para que los "hace X" tengan sentido.
const EJECUCIONES = [
  {
    prueba: 'Resistencia a compresión',
    condiciones: { presion_bar: 180, humedad_objetivo: 16 }, estado: 'completa', dias: 20,
    aportes: [{ dias: 20, valores: { humedad: 16, presion: 180, resistencia: 46.1, fisuras: 'sin fisuras' } }],
  },
  {
    prueba: 'Resistencia a compresión',
    condiciones: { presion_bar: 180, humedad_objetivo: 14 }, estado: 'completa', dias: 14,
    aportes: [{ dias: 14, valores: { humedad: 14, presion: 180, resistencia: 46.8, fisuras: 'sin fisuras' } }],
  },
  {
    prueba: 'Resistencia a compresión',
    condiciones: { presion_bar: 160, humedad_objetivo: 12 }, estado: 'completa', dias: 3,
    validacion: 'Confirmado: el fallo a 160 bar se debe a presión insuficiente, no a la humedad. Sugiero no bajar de 175 bar.',
    aportes: [{
      dias: 3,
      valores: { humedad: 12, presion: 160, resistencia: 38.4, fisuras: 'severas' },
      nota: 'A 160 bar la briqueta se abre por el canto. Se repitió dos veces con el mismo resultado.',
    }],
  },
  {
    prueba: 'Resistencia a compresión',
    condiciones: { presion_bar: 180, humedad_objetivo: 12 }, estado: 'completa', dias: 0,
    resumen: 'Humedad 12 %, 180 bar → 47.2 kgf, sin fisuras a las 48 h.',
    aportes: [{
      dias: 0,
      valores: { humedad: 12, presion: 180, resistencia: 47.2, fisuras: 'sin fisuras' },
      nota: 'Lote prensado a 180 bar. Sin fisuras visibles a las 48 h.',
    }],
  },
  {
    prueba: 'Tiempo de secado', condiciones: { humedad_objetivo: 16 }, estado: 'completa', dias: 18,
    aportes: [{ dias: 18, valores: { humedad_inicial: 22, horas: 14.5, secadero: '1' } }],
  },
  {
    prueba: 'Tiempo de secado', condiciones: { humedad_objetivo: 14 }, estado: 'completa', dias: 9,
    aportes: [{ dias: 9, valores: { humedad_inicial: 22, horas: 11.8, secadero: '1' } }],
  },
  {
    prueba: 'Tiempo de secado', condiciones: { humedad_objetivo: 12 }, estado: 'completa', dias: 1,
    resumen: 'Con deshumidificación previa el secado baja a 9.4 h.',
    aportes: [{
      dias: 1,
      valores: { humedad_inicial: 22, horas: 9.4, secadero: '1' },
      nota: 'El secadero 2 estuvo fuera de servicio media jornada — se usó el secadero 1 para el lote de prueba.',
    }],
  },
  {
    prueba: 'Costo por unidad', condiciones: { lote: 'piloto' }, estado: 'parcial', dias: 6,
    resumen: 'Secado adicional por deshumidificación previa → costo estimado +3.1 % vs. proceso actual.',
    aportes: [{
      dias: 6,
      valores: { costo_delta: 3.1, lote: 'piloto' },
      nota: 'Estimado sobre la muestra piloto. Falta confirmarlo con un lote más grande.',
    }],
  },
];

// Un aporte suelto, sin ejecución: es el caso que justifica que
// `registro.ejecucion_id` sea NULL-able.
const INCIDENCIA = {
  dias: 1,
  nota: 'El secadero 2 quedó fuera de servicio media jornada. Se documentó el cambio de '
    + 'secadero para no perder trazabilidad del lote.',
  tipo: 'bloqueo',
};

const hace = (dias) => `now() - interval '${dias} days'`;

async function main() {
  const pool = createDirectPool();
  const client = await pool.connect();

  try {
    await client.query('BEGIN');

    const { rows: [proyecto] } = await client.query(
      "SELECT id FROM sesuveca.proyecto WHERE nombre = 'Briquetas'",
    );
    if (!proyecto) {
      throw new Error('Falta el proyecto Briquetas. Corré primero: npm run sesuveca:seed');
    }

    const { rows: [yaExiste] } = await client.query(
      'SELECT id FROM sesuveca.experimento WHERE proyecto_id = $1 AND nombre = $2',
      [proyecto.id, 'Briquetas 12 % de humedad'],
    );

    const { rows: [supervisorActual] } = await client.query(
      "SELECT id, nombre FROM sesuveca.usuario WHERE rol = 'supervisor' AND activo LIMIT 1",
    );

    if (yaExiste) {
      // Correr el seed sin supervisor cargado deja las decisiones de estructura
      // sin autor, y en la Historia se leen como "Alguien creó la prueba". Como
      // el supervisor se da de alta a mano y suele venir después, volver a
      // correr esto completa la autoría en vez de no hacer nada — así no hay
      // que borrar el experimento entero para arreglar un dato.
      if (!supervisorActual) {
        console.log('· El experimento de demo ya existe, y sigue sin haber supervisor.');
        await client.query('ROLLBACK');
        return;
      }

      let tocadas = 0;
      for (const tabla of ['prueba', 'ejecucion', 'criterio_exito']) {
        const scope = tabla === 'ejecucion'
          ? `prueba_id IN (SELECT id FROM sesuveca.prueba WHERE experimento_id = $2)`
          : 'experimento_id = $2';

        const { rowCount } = await client.query(
          `UPDATE sesuveca.${tabla} SET creado_por = $1
           WHERE creado_por IS NULL AND ${scope}`,
          [supervisorActual.id, yaExiste.id],
        );
        tocadas += rowCount;
      }

      // La validación tampoco se pudo firmar sin supervisor, y es la entrada más
      // interesante de la Historia: es donde queda escrito por qué falló la
      // corrida de 160 bar.
      const validada = EJECUCIONES.find((e) => e.validacion);
      const { rowCount: firmadas } = await client.query(
        `UPDATE sesuveca.ejecucion e
         SET validada_por = $1, validada_en = e.iniciada_en, validacion_nota = $2
         FROM sesuveca.prueba p
         WHERE p.id = e.prueba_id
           AND p.experimento_id = $3
           AND p.nombre = $4
           AND e.numero = 3
           AND e.validada_en IS NULL`,
        [supervisorActual.id, validada.validacion, yaExiste.id, validada.prueba],
      );
      tocadas += firmadas;

      await client.query('COMMIT');
      console.log(tocadas
        ? `✓ Autoría completada en ${tocadas} fila(s) a nombre de ${supervisorActual.nombre}.`
        : '· El experimento de demo ya existe y está completo. Nada que hacer.');
      return;
    }

    // ── Operadores ────────────────────────────────────────────────────────
    const operadorIds = [];
    for (const nombre of OPERADORES) {
      const { rows: [u] } = await client.query(
        `INSERT INTO sesuveca.usuario (nombre, rol)
         SELECT $1, 'operador'
         WHERE NOT EXISTS (
           SELECT 1 FROM sesuveca.usuario WHERE nombre = $1 AND rol = 'operador'
         )
         RETURNING id`,
        [nombre],
      );
      if (u) {
        operadorIds.push(u.id);
        console.log(`✓ operador ${nombre}`);
      } else {
        const { rows: [existente] } = await client.query(
          "SELECT id FROM sesuveca.usuario WHERE nombre = $1 AND rol = 'operador'",
          [nombre],
        );
        operadorIds.push(existente.id);
        console.log(`· operador ${nombre} (ya existía)`);
      }
    }

    const supervisor = supervisorActual;

    // ── Experimento ───────────────────────────────────────────────────────
    const { rows: [experimento] } = await client.query(
      `INSERT INTO sesuveca.experimento (proyecto_id, nombre, descripcion, hipotesis, inicio)
       VALUES ($1, $2, $3, $4, ${hace(24)})
       RETURNING id`,
      [
        proyecto.id,
        'Briquetas 12 % de humedad',
        'Bajar la humedad de entrada al secadero para acortar el ciclo sin perder dureza.',
        HIPOTESIS,
      ],
    );
    console.log('✓ experimento "Briquetas 12 % de humedad"');

    // ── Pruebas + templates ───────────────────────────────────────────────
    const pruebaIds = {};
    for (const [i, p] of PRUEBAS.entries()) {
      // Las decisiones de estructura las firma el supervisor: es lo que después
      // muestra la Historia ("Daniela creó la prueba Tiempo de secado").
      //
      // Se fechan escalonadas hacia atrás y no todas con `now()`: un
      // experimento real define sus pruebas a medida que avanza, y con todas en
      // el mismo instante la Historia sale como un bloque sin secuencia.
      const { rows: [prueba] } = await client.query(
        `INSERT INTO sesuveca.prueba
           (experimento_id, nombre, descripcion, orden, creado_por, creado_en)
         VALUES ($1, $2, $3, $4, $5, ${hace(24 - i * 5)}) RETURNING id`,
        [experimento.id, p.nombre, p.descripcion, i + 1, supervisor?.id ?? null],
      );
      pruebaIds[p.nombre] = prueba.id;

      await client.query(
        `INSERT INTO sesuveca.template (prueba_id, version, campos)
         VALUES ($1, 1, $2::jsonb)`,
        [prueba.id, JSON.stringify(p.campos)],
      );
      console.log(`✓ prueba "${p.nombre}" (${p.campos.length} campos)`);
    }

    // ── Criterios de éxito ────────────────────────────────────────────────
    for (const [i, c] of CRITERIOS.entries()) {
      await client.query(
        `INSERT INTO sesuveca.criterio_exito
           (experimento_id, prueba_id, descripcion, campo, operador, umbral, orden,
            creado_por, creado_en)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, ${hace(23 - i)})`,
        [
          experimento.id, pruebaIds[c.prueba], c.descripcion, c.campo,
          c.operador, c.umbral, i + 1, supervisor?.id ?? null,
        ],
      );
    }
    console.log(`✓ ${CRITERIOS.length} criterios de éxito`);

    // ── Ejecuciones + aportes ─────────────────────────────────────────────
    const numeroPorPrueba = {};
    let aportes = 0;

    for (const e of EJECUCIONES) {
      const pruebaId = pruebaIds[e.prueba];
      numeroPorPrueba[e.prueba] = (numeroPorPrueba[e.prueba] ?? 0) + 1;
      const numero = numeroPorPrueba[e.prueba];

      const { rows: [ejecucion] } = await client.query(
        `INSERT INTO sesuveca.ejecucion
           (prueba_id, numero, condiciones, estado, resumen, iniciada_en, cerrada_en,
            validada_por, validada_en, validacion_nota, creado_por)
         VALUES ($1, $2, $3::jsonb, $4, $5, ${hace(e.dias)},
                 CASE WHEN $4 IN ('completa','descartada') THEN ${hace(e.dias)} END,
                 $6::uuid,
                 CASE WHEN $6::uuid IS NULL THEN NULL ELSE ${hace(e.dias)} END, $7, $8)
         RETURNING id`,
        [
          pruebaId, numero, JSON.stringify(e.condiciones), e.estado, e.resumen ?? null,
          e.validacion && supervisor ? supervisor.id : null,
          e.validacion && supervisor ? e.validacion : null,
          supervisor?.id ?? null,
        ],
      );

      for (const [j, a] of e.aportes.entries()) {
        await client.query(
          `INSERT INTO sesuveca.registro
             (experimento_id, ejecucion_id, operador_id, template_version, tipo,
              valores, nota, registrado_en)
           VALUES ($1, $2, $3, 1, 'resultado', $4::jsonb, $5, ${hace(a.dias)})`,
          [
            experimento.id, ejecucion.id,
            operadorIds[j % operadorIds.length],
            JSON.stringify(a.valores), a.nota ?? null,
          ],
        );
        aportes += 1;
      }
    }
    console.log(`✓ ${EJECUCIONES.length} ejecuciones, ${aportes} aportes`);

    // ── Incidencia sin ejecución ──────────────────────────────────────────
    await client.query(
      `INSERT INTO sesuveca.registro
         (experimento_id, operador_id, tipo, nota, registrado_en)
       VALUES ($1, $2, $3, $4, ${hace(INCIDENCIA.dias)})`,
      [experimento.id, operadorIds[1] ?? operadorIds[0], INCIDENCIA.tipo, INCIDENCIA.nota],
    );
    console.log('✓ 1 incidencia sin ejecución');

    // ── Tarea abierta ─────────────────────────────────────────────────────
    await client.query(
      `INSERT INTO sesuveca.tarea (experimento_id, asignado_a, creada_por, descripcion, creada_en)
       VALUES ($1, $2, $3, $4, ${hace(2)})`,
      [
        experimento.id, operadorIds[0], supervisor?.id ?? null,
        'Repetir la corrida de 160 bar con prensa a 170 para aislar el efecto de la presión.',
      ],
    );
    console.log('✓ 1 tarea asignada');

    await client.query('COMMIT');

    console.log('\nListo. Entrá a /sesuveca/proyectos → Briquetas.');
    if (!supervisor) {
      console.log(
        '\n⚠ No hay ningún supervisor cargado, así que las decisiones de estructura\n'
        + '  (pruebas, criterios, validación de la #3) quedaron sin autor y la Historia\n'
        + '  las muestra como "Alguien". Creá uno y volvé a correr este seed —completa\n'
        + '  la autoría sin borrar nada:\n'
        + '  npm run sesuveca:usuario "Daniela Vargas" daniela@sesuveca.com supervisor\n'
        + '  npm run sesuveca:seed:demo',
      );
    } else {
      console.log(`  Validación de la ejecución #3 firmada por ${supervisor.nombre}.`);
    }
  } catch (err) {
    await client.query('ROLLBACK');
    console.error(err.message);
    process.exitCode = 1;
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
