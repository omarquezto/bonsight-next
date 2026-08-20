/**
 * Runner de migraciones — SQL plano, sin dependencias nuevas.
 *
 *   node lib/sesuveca/db/migrate.js          aplica las pendientes
 *   node lib/sesuveca/db/migrate.js --status lista sin aplicar
 *
 * Cada archivo de ./migrations se aplica una sola vez, en orden alfabético, y
 * queda anotado en la tabla `migracion`. Los archivos ya aplicados no se
 * editan nunca: se agrega uno nuevo.
 *
 * Corre contra la conexión directa (DATABASE_URL_UNPOOLED): el DDL a través de
 * un pooler en modo transaction falla.
 */

import { readdir, readFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createDirectPool } from './client.js';

const MIGRATIONS_DIR = join(dirname(fileURLToPath(import.meta.url)), 'migrations');

async function ensureMigrationTable(client) {
  // El schema se crea acá y no solo en 001: el registro de migraciones tiene
  // que existir antes de correr la primera.
  await client.query('CREATE SCHEMA IF NOT EXISTS sesuveca');
  await client.query(`
    CREATE TABLE IF NOT EXISTS sesuveca.migracion (
      nombre      text PRIMARY KEY,
      aplicada_en timestamptz NOT NULL DEFAULT now()
    )
  `);
}

async function listMigrationFiles() {
  const files = await readdir(MIGRATIONS_DIR);
  return files.filter((f) => f.endsWith('.sql')).sort();
}

async function listApplied(client) {
  const { rows } = await client.query('SELECT nombre FROM sesuveca.migracion');
  return new Set(rows.map((r) => r.nombre));
}

async function main() {
  const statusOnly = process.argv.includes('--status');
  const pool = createDirectPool();
  const client = await pool.connect();

  try {
    await ensureMigrationTable(client);

    const files = await listMigrationFiles();
    const applied = await listApplied(client);
    const pending = files.filter((f) => !applied.has(f));

    if (statusOnly) {
      for (const f of files) {
        console.log(`${applied.has(f) ? '✓' : '·'} ${f}`);
      }
      console.log(`\n${applied.size} aplicadas, ${pending.length} pendientes.`);
      return;
    }

    if (!pending.length) {
      console.log('Sin migraciones pendientes.');
      return;
    }

    for (const file of pending) {
      const sql = await readFile(join(MIGRATIONS_DIR, file), 'utf8');
      // Cada migración es atómica: o entra entera, o no entra.
      await client.query('BEGIN');
      try {
        await client.query(sql);
        await client.query('INSERT INTO sesuveca.migracion (nombre) VALUES ($1)', [file]);
        await client.query('COMMIT');
        console.log(`✓ ${file}`);
      } catch (err) {
        await client.query('ROLLBACK');
        console.error(`✗ ${file}\n  ${err.message}`);
        process.exitCode = 1;
        return;
      }
    }

    console.log(`\n${pending.length} migración(es) aplicada(s).`);
  } finally {
    client.release();
    await pool.end();
  }
}

main().catch((err) => {
  console.error(err);
  process.exitCode = 1;
});
