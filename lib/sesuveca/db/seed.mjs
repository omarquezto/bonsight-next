/**
 * Seed inicial — los 4 proyectos del transcript del 18/08/2026.
 *
 *   node lib/sesuveca/db/seed.js
 *
 * Idempotente: si el proyecto ya existe por nombre, no lo duplica. Se puede
 * correr las veces que haga falta.
 *
 * No crea usuarios: eso es E2, y las contraseñas no se siembran desde un
 * archivo versionado.
 */

import { createDirectPool } from './client.js';

const PROYECTOS = [
  {
    nombre: 'Briquetas',
    descripcion:
      'Convertir polvo de antracita de bajo margen en briquetas de alto margen '
      + 'para un mercado desatendido. Laboratorio completo; planta industrial al 70%.',
  },
  {
    nombre: 'Flotación del carbón',
    descripcion:
      'Lavado de carbón con químicos, en reemplazo del método actual por gravedad.',
  },
  {
    nombre: 'Secador con cubier',
    descripcion: 'En evaluación. Marcado como alta prioridad.',
  },
  {
    nombre: 'Cribado de ultrafinos',
    descripcion: 'Proyecto relacionado; se vincula a los anteriores.',
  },
];

async function main() {
  const pool = createDirectPool();
  const client = await pool.connect();

  try {
    let creados = 0;
    for (const p of PROYECTOS) {
      const { rowCount } = await client.query(
        `INSERT INTO sesuveca.proyecto (nombre, descripcion)
         SELECT $1, $2
         WHERE NOT EXISTS (SELECT 1 FROM sesuveca.proyecto WHERE nombre = $1)`,
        [p.nombre, p.descripcion],
      );
      if (rowCount) {
        creados += 1;
        console.log(`✓ ${p.nombre}`);
      } else {
        console.log(`· ${p.nombre} (ya existía)`);
      }
    }
    console.log(`\n${creados} proyecto(s) creado(s).`);
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
