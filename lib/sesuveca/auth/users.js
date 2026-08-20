import { one, rows } from '../db/client.js';
import { hashPassword, verifyPassword, needsRehash } from './password.js';
import * as rateLimit from './rateLimit.js';

export const ROLES = ['operador', 'supervisor', 'gestion'];

const PUBLIC_FIELDS = 'id, nombre, email, rol, activo, creado_en';

// ── Lectura ────────────────────────────────────────────────────────────────

export async function findById(id) {
  return one(`SELECT ${PUBLIC_FIELDS} FROM sesuveca.usuario WHERE id = $1`, [id]);
}

export async function findByEmail(email) {
  return one(
    `SELECT ${PUBLIC_FIELDS}, password_hash FROM sesuveca.usuario WHERE lower(email) = lower($1)`,
    [email],
  );
}

export async function listUsers({ rol = null } = {}) {
  if (rol) {
    return rows(
      `SELECT ${PUBLIC_FIELDS} FROM sesuveca.usuario WHERE rol = $1 ORDER BY nombre`,
      [rol],
    );
  }
  return rows(`SELECT ${PUBLIC_FIELDS} FROM sesuveca.usuario ORDER BY rol, nombre`);
}

// ── Alta ───────────────────────────────────────────────────────────────────

/** Supervisor o gestión: con email y contraseña. */
export async function createStaffUser({ nombre, email, rol, password }) {
  if (!ROLES.includes(rol) || rol === 'operador') {
    throw new Error('Rol inválido para usuario con contraseña.');
  }
  if (!email) throw new Error('El email es obligatorio.');

  const passwordHash = await hashPassword(password);

  return one(
    `INSERT INTO sesuveca.usuario (nombre, email, rol, password_hash)
     VALUES ($1, lower($2), $3, $4)
     RETURNING ${PUBLIC_FIELDS}`,
    [nombre, email, rol, passwordHash],
  );
}

/**
 * Operador: sin contraseña ni email (RF-01 — no necesita cuenta corporativa).
 * Queda igual identificado en cada registro que carga (RF-04).
 */
export async function createOperador({ nombre }) {
  const limpio = String(nombre ?? '').trim().slice(0, 80);
  if (!limpio) throw new Error('El nombre es obligatorio.');

  return one(
    `INSERT INTO sesuveca.usuario (nombre, rol) VALUES ($1, 'operador')
     RETURNING ${PUBLIC_FIELDS}`,
    [limpio],
  );
}

/**
 * Busca un operador por nombre y lo crea si no existe.
 *
 * El operador se identifica escribiendo su nombre, sin cuenta. Si entra desde
 * otro teléfono o se le borra el localStorage, vuelve a escribirlo — sin este
 * dedup quedarían dos usuarios distintos y sus registros aparecerían partidos
 * entre ambos.
 *
 * La comparación ignora mayúsculas y espacios repetidos. No resuelve
 * homónimos reales: si hay dos personas con el mismo nombre, el supervisor
 * tiene que diferenciarlas al darlas de alta (ej. "Juan P." / "Juan R.").
 */
export async function findOrCreateOperador({ nombre }) {
  const limpio = String(nombre ?? '').trim().replace(/\s+/g, ' ').slice(0, 80);
  if (!limpio) throw new Error('El nombre es obligatorio.');

  const existente = await one(
    `SELECT ${PUBLIC_FIELDS} FROM sesuveca.usuario
     WHERE rol = 'operador' AND activo
       AND lower(regexp_replace(nombre, '\\s+', ' ', 'g')) = lower($1)`,
    [limpio],
  );
  if (existente) return existente;

  return createOperador({ nombre: limpio });
}

// ── Autenticación ──────────────────────────────────────────────────────────

// Hash descartable con la forma correcta. Se verifica contra este cuando el
// email no existe, para que fallar por "usuario inexistente" tarde lo mismo que
// fallar por "contraseña incorrecta". Sin esto, la diferencia de tiempo permite
// averiguar qué emails están registrados.
const DUMMY_HASH =
  'scrypt$32768$8$1$AAAAAAAAAAAAAAAAAAAAAA==$'
  + 'AAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAAA'
  + 'AAAAAAAAAAAAAAAAAAAAAA==';

/**
 * Verifica credenciales. Devuelve `{ ok, user }` o `{ ok: false, error }`.
 *
 * El mensaje de error es siempre el mismo, exista o no el email: distinguirlos
 * le regala al atacante la lista de usuarios válidos.
 */
export async function authenticate({ email, password }) {
  if (!email || !password) {
    return { ok: false, error: 'Credenciales inválidas.' };
  }

  const limit = await rateLimit.hit('login', email);
  if (limit.limited) {
    return {
      ok: false,
      error: 'Demasiados intentos. Probá de nuevo más tarde.',
      retryAfterSeconds: limit.retryAfterSeconds,
    };
  }

  const user = await findByEmail(email);

  if (!user || !user.activo || !user.password_hash) {
    await verifyPassword(password, DUMMY_HASH); // iguala el tiempo de respuesta
    return { ok: false, error: 'Credenciales inválidas.' };
  }

  const valid = await verifyPassword(password, user.password_hash);
  if (!valid) {
    return { ok: false, error: 'Credenciales inválidas.' };
  }

  await rateLimit.reset('login', email);

  // Si los parámetros de scrypt se endurecieron desde que se creó esta
  // contraseña, este es el único momento en que la tenemos en claro para
  // rehashearla.
  if (needsRehash(user.password_hash)) {
    const nuevo = await hashPassword(password);
    await one('UPDATE sesuveca.usuario SET password_hash = $1 WHERE id = $2 RETURNING id', [
      nuevo,
      user.id,
    ]);
  }

  const { password_hash: _omitido, ...publico } = user;
  return { ok: true, user: publico };
}

/** Cambio de contraseña. Exige la actual — no alcanza con tener la sesión abierta. */
export async function changePassword({ userId, actual, nueva }) {
  const user = await one('SELECT id, password_hash FROM sesuveca.usuario WHERE id = $1', [userId]);
  if (!user?.password_hash) return { ok: false, error: 'Usuario no encontrado.' };

  if (!(await verifyPassword(actual, user.password_hash))) {
    return { ok: false, error: 'La contraseña actual no es correcta.' };
  }

  const hash = await hashPassword(nueva);
  await one('UPDATE sesuveca.usuario SET password_hash = $1 WHERE id = $2 RETURNING id', [hash, userId]);
  return { ok: true };
}
