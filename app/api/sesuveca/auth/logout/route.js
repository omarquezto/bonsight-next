import { destroySession } from '@/lib/sesuveca/auth/session';

// POST y no GET a propósito: un GET podría dispararse desde un <img> o un
// prefetch y desloguear al usuario sin que lo pida.

export async function POST() {
  await destroySession();
  return Response.json({ ok: true });
}
