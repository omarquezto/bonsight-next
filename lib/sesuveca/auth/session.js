import { randomBytes } from 'node:crypto';
import { cookies } from 'next/headers';
import { Redis } from '@upstash/redis';

const kv = new Redis({
  url: process.env.KV_REST_API_URL,
  token: process.env.KV_REST_API_TOKEN,
});

// Token opaco en Redis, no JWT. Dos razones: se puede revocar de verdad
// (borrar la key mata la sesión al instante, un JWT sigue siendo válido hasta
// que expira), y el contenido nunca viaja al cliente.
const sessionKey = (token) => `sesuveca:session:${token}`;

export const COOKIE_NAME = 'sesuveca_session';

// Los operadores entran desde el celular en planta; hacerlos reloguear seguido
// es fricción que se paga en registros no cargados. Supervisión y gestión
// tienen acceso a todo el proyecto, así que su ventana es más corta.
const TTL_SECONDS = {
  operador: 60 * 60 * 24 * 30, // 30 días
  supervisor: 60 * 60 * 24 * 7, // 7 días
  gestion: 60 * 60 * 24 * 7,
};

function cookieOptions(maxAge) {
  return {
    httpOnly: true,                                  // inalcanzable desde JS: corta el robo por XSS
    secure: process.env.NODE_ENV === 'production',   // solo HTTPS en prod
    sameSite: 'lax',                                 // mitiga CSRF sin romper la navegación normal
    path: '/',
    maxAge,
  };
}

/** Crea la sesión en Redis y setea la cookie. Devuelve el token. */
export async function createSession({ userId, rol, nombre }) {
  const token = randomBytes(32).toString('base64url');
  const ttl = TTL_SECONDS[rol] ?? TTL_SECONDS.supervisor;

  await kv.set(
    sessionKey(token),
    { userId, rol, nombre, createdAt: new Date().toISOString() },
    { ex: ttl },
  );

  const cookieStore = await cookies();
  cookieStore.set(COOKIE_NAME, token, cookieOptions(ttl));

  return token;
}

/** Sesión actual, o null. Es la única fuente de verdad sobre quién está pidiendo. */
export async function getSession() {
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;
  if (!token) return null;

  const data = await kv.get(sessionKey(token));
  if (!data) return null;

  return { ...data, token };
}

/** Cierra la sesión: borra la key y limpia la cookie. */
export async function destroySession() {
  const cookieStore = await cookies();
  const token = cookieStore.get(COOKIE_NAME)?.value;

  if (token) await kv.del(sessionKey(token));
  cookieStore.delete(COOKIE_NAME);
}

/** Revoca una sesión ajena por token — para expulsar a alguien desde el admin. */
export async function revokeSession(token) {
  await kv.del(sessionKey(token));
}
