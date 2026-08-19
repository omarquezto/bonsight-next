import { randomBytes, scrypt, timingSafeEqual } from 'node:crypto';
import { promisify } from 'node:util';

const scryptAsync = promisify(scrypt);

// scrypt es una KDF memory-hard, de la misma familia que bcrypt y argon2 — nada
// que ver con sha256, que NO sirve para contraseñas porque es barato de
// paralelizar. Se eligió sobre bcrypt/argon2 por venir incorporada en Node: sin
// compilación nativa, que en Vercel es una fuente conocida de problemas.
//
// Los parámetros se guardan dentro del hash, así que se pueden endurecer más
// adelante sin invalidar las contraseñas ya almacenadas: al verificar se usan
// los del hash, no estos.
const N = 32768;   // costo CPU/memoria (2^15)
const R = 8;       // tamaño de bloque
const P = 1;       // paralelismo
const KEYLEN = 64;
const SALT_BYTES = 16;

// scrypt necesita 128 * N * r bytes. Con N=32768 y r=8 son ~33 MB, por encima
// del maxmem por defecto de Node (32 MB) — sin esto tira "memory limit exceeded".
const MAXMEM = 96 * 1024 * 1024;

function serialize({ n, r, p, salt, hash }) {
  return ['scrypt', n, r, p, salt.toString('base64'), hash.toString('base64')].join('$');
}

function parse(stored) {
  const parts = String(stored).split('$');
  if (parts.length !== 6 || parts[0] !== 'scrypt') return null;
  const [, n, r, p, salt, hash] = parts;
  return {
    n: Number(n),
    r: Number(r),
    p: Number(p),
    salt: Buffer.from(salt, 'base64'),
    hash: Buffer.from(hash, 'base64'),
  };
}

/** Devuelve el hash serializado, listo para guardar en usuario.password_hash. */
export async function hashPassword(password) {
  if (typeof password !== 'string' || password.length < 8) {
    throw new Error('La contraseña debe tener al menos 8 caracteres.');
  }
  const salt = randomBytes(SALT_BYTES);
  const hash = await scryptAsync(password, salt, KEYLEN, { N, r: R, p: P, maxmem: MAXMEM });
  return serialize({ n: N, r: R, p: P, salt, hash });
}

/**
 * Compara una contraseña contra el hash guardado.
 *
 * Usa timingSafeEqual: comparar con === filtra información por el tiempo que
 * tarda en fallar, y con eso se puede reconstruir el hash byte a byte.
 */
export async function verifyPassword(password, stored) {
  if (typeof password !== 'string' || !stored) return false;

  const parsed = parse(stored);
  if (!parsed) return false;

  try {
    const candidate = await scryptAsync(password, parsed.salt, parsed.hash.length, {
      N: parsed.n,
      r: parsed.r,
      p: parsed.p,
      maxmem: MAXMEM,
    });
    return timingSafeEqual(candidate, parsed.hash);
  } catch {
    return false;
  }
}

/**
 * true si el hash quedó con parámetros más débiles que los actuales. Si da true
 * tras un login exitoso, conviene rehashear la contraseña con los nuevos.
 */
export function needsRehash(stored) {
  const parsed = parse(stored);
  if (!parsed) return true;
  return parsed.n < N || parsed.r < R || parsed.p < P;
}
