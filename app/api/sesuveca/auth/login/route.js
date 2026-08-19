import { authenticate } from '@/lib/sesuveca/auth/users';
import { createSession } from '@/lib/sesuveca/auth/session';

// Login de supervisor y gestión. Los operadores entran por /auth/operador.

export async function POST(req) {
  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Body inválido.' }, { status: 400 });
  }

  const { email, password } = body ?? {};

  const result = await authenticate({ email, password });

  if (!result.ok) {
    // 429 cuando lo cortó el rate limit, 401 cuando fueron credenciales malas.
    const status = result.retryAfterSeconds ? 429 : 401;
    const headers = result.retryAfterSeconds
      ? { 'Retry-After': String(result.retryAfterSeconds) }
      : undefined;
    return Response.json({ error: result.error }, { status, headers });
  }

  await createSession({
    userId: result.user.id,
    rol: result.user.rol,
    nombre: result.user.nombre,
  });

  // Nunca devolver el hash ni nada derivado de la contraseña.
  return Response.json({
    user: {
      id: result.user.id,
      nombre: result.user.nombre,
      rol: result.user.rol,
    },
  });
}
