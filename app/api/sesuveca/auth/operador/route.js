import { timingSafeEqual } from 'node:crypto';
import { findOrCreateOperador } from '@/lib/sesuveca/auth/users';
import { createSession } from '@/lib/sesuveca/auth/session';
import { hit, reset } from '@/lib/sesuveca/auth/rateLimit';

// Identidad liviana para operadores (RF-01): código compartido + nombre.
// No necesitan cuenta corporativa, pero quedan identificados en cada registro
// que cargan (RF-04).
//
// El código es una credencial compartida: da acceso a registrar, nada más. Un
// operador no puede ver informes ni datos de otros — eso lo corta `guards.js`
// por capacidad, no este endpoint.

function codigoValido(recibido) {
  const esperado = process.env.SESUVECA_OPERADOR_CODE ?? '';
  if (!esperado) return false;

  const a = Buffer.from(String(recibido ?? '').trim().toUpperCase());
  const b = Buffer.from(esperado.trim().toUpperCase());

  // timingSafeEqual exige buffers del mismo largo, así que la diferencia de
  // longitud se chequea antes — no filtra nada más que el largo del código.
  if (a.length !== b.length) return false;
  return timingSafeEqual(a, b);
}

export async function POST(req) {
  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Body inválido.' }, { status: 400 });
  }

  const { codigo, nombre } = body ?? {};

  // El rate limit va por código, no por nombre: el nombre lo elige quien entra
  // y rotarlo esquivaría el límite.
  const limit = await hit('operador', codigo ?? 'sin-codigo');
  if (limit.limited) {
    return Response.json(
      { error: 'Demasiados intentos. Probá de nuevo más tarde.' },
      { status: 429, headers: { 'Retry-After': String(limit.retryAfterSeconds) } },
    );
  }

  if (!codigoValido(codigo)) {
    return Response.json({ error: 'Código incorrecto.' }, { status: 401 });
  }

  const limpio = String(nombre ?? '').trim();
  if (limpio.length < 2) {
    return Response.json({ error: 'Escribí tu nombre.' }, { status: 400 });
  }

  await reset('operador', codigo);

  const operador = await findOrCreateOperador({ nombre: limpio });

  await createSession({
    userId: operador.id,
    rol: 'operador',
    nombre: operador.nombre,
  });

  return Response.json({
    user: { id: operador.id, nombre: operador.nombre, rol: 'operador' },
  });
}
