import { Pool } from 'pg';

// Vercel levanta muchas instancias de función y cada una abriría su propio pool,
// así que el límite de conexiones de Postgres se agota rápido. Dos medidas:
//
//   1. DATABASE_URL apunta al endpoint *pooler* del proveedor (Neon/Supabase lo
//      traen). El pooler multiplexa del lado del servidor.
//   2. El pool local se guarda en globalThis para sobrevivir el hot-reload de
//      dev y el reuso de instancias en serverless — sin esto, cada invocación
//      crea un pool nuevo que nunca se cierra.
//
// DATABASE_URL_UNPOOLED es la conexión directa, solo para migraciones: correr
// DDL a través de un pooler en modo transaction falla.

const globalForDb = globalThis;

function createPool(connectionString, max) {
  if (!connectionString) {
    throw new Error('Falta DATABASE_URL. Ver docs/sesuveca-plan-ejecucion.md E0.');
  }
  return new Pool({
    connectionString,
    max,
    idleTimeoutMillis: 10_000,
    connectionTimeoutMillis: 8_000,
  });
}

export function getPool() {
  if (!globalForDb.__sesuvecaPool) {
    // max bajo a propósito: con el pooler del proveedor por delante, cada
    // instancia solo necesita unas pocas conexiones.
    globalForDb.__sesuvecaPool = createPool(process.env.DATABASE_URL, 5);
  }
  return globalForDb.__sesuvecaPool;
}

/** Conexión directa (sin pooler). Solo para migraciones — no usar en requests. */
export function createDirectPool() {
  const url = process.env.DATABASE_URL_UNPOOLED || process.env.DATABASE_URL;
  return createPool(url, 1);
}

/**
 * Query parametrizada. Siempre pasar valores por `params`, nunca interpolarlos
 * en el string — es la única defensa contra inyección.
 *
 *   query('SELECT * FROM registro WHERE experimento_id = $1', [expId])
 */
export async function query(text, params = []) {
  const result = await getPool().query(text, params);
  return result;
}

/** Devuelve solo las filas. Azúcar para el caso más común. */
export async function rows(text, params = []) {
  const result = await query(text, params);
  return result.rows;
}

/** Devuelve la primera fila o null. */
export async function one(text, params = []) {
  const result = await query(text, params);
  return result.rows[0] ?? null;
}

/**
 * Corre `fn` dentro de una transacción, con commit o rollback automático.
 * La conexión se pasa a `fn`; usar `client.query` adentro, no el `query` de
 * arriba (ese toma otra conexión del pool y quedaría fuera de la transacción).
 */
export async function transaction(fn) {
  const client = await getPool().connect();
  try {
    await client.query('BEGIN');
    const result = await fn(client);
    await client.query('COMMIT');
    return result;
  } catch (err) {
    await client.query('ROLLBACK');
    throw err;
  } finally {
    client.release();
  }
}
