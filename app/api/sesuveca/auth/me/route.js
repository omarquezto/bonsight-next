import { getSession } from '@/lib/sesuveca/auth/session';
import { CAPABILITIES } from '@/lib/sesuveca/auth/guards';

// Quién está logueado. Lo usa el cliente para decidir qué mostrar.
//
// Las capacidades que devuelve son para pintar la UI, no un control de acceso:
// cada route valida por su cuenta con `requireCapability`. Ocultar un botón no
// impide llamar al endpoint.

export async function GET() {
  const session = await getSession();
  if (!session) return Response.json({ user: null }, { status: 200 });

  return Response.json({
    user: {
      id: session.userId,
      nombre: session.nombre,
      rol: session.rol,
      capabilities: CAPABILITIES[session.rol] ?? [],
    },
  });
}
