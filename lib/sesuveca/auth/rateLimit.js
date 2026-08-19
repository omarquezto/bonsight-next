import { Redis } from '@upstash/redis';

const kv = new Redis({
  url: process.env.KV_REST_API_URL,
  token: process.env.KV_REST_API_TOKEN,
});

// Sin esto, el endpoint de login acepta miles de intentos por minuto y una
// contraseña débil cae por fuerza bruta en horas. El costo del hash (scrypt)
// ayuda pero no alcanza: hay que cortar el volumen.

const WINDOW_SECONDS = 15 * 60; // 15 min
const MAX_ATTEMPTS = 8;

const attemptsKey = (scope, id) => `sesuveca:ratelimit:${scope}:${id}`;

/**
 * Registra un intento y devuelve si se pasó del límite.
 *
 *   const { limited, remaining, retryAfterSeconds } = await hit('login', email);
 *   if (limited) return 429;
 *
 * La ventana es fija, no deslizante: se resetea entera al expirar. Es menos
 * preciso que un sliding window pero cuesta un solo INCR y para frenar fuerza
 * bruta alcanza de sobra.
 */
export async function hit(scope, identifier) {
  const key = attemptsKey(scope, String(identifier).toLowerCase());

  const count = await kv.incr(key);
  if (count === 1) {
    // Primer intento de la ventana: arranca el reloj.
    await kv.expire(key, WINDOW_SECONDS);
  }

  const ttl = await kv.ttl(key);

  return {
    limited: count > MAX_ATTEMPTS,
    attempts: count,
    remaining: Math.max(0, MAX_ATTEMPTS - count),
    retryAfterSeconds: ttl > 0 ? ttl : WINDOW_SECONDS,
  };
}

/** Limpia el contador. Llamar tras un login exitoso. */
export async function reset(scope, identifier) {
  await kv.del(attemptsKey(scope, String(identifier).toLowerCase()));
}
