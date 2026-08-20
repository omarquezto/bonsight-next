import { getSession } from './session.js';
import { CAPABILITIES, can } from './capabilities.js';

/**
 * Guards de servidor. Leen la sesión, así que NO se pueden importar desde un
 * componente cliente.
 *
 * La tabla de capacidades vive en `capabilities.js`, que es puro: el cliente la
 * consulta desde ahí (el sidebar la necesita) sin arrastrar la sesión al bundle.
 * Se re-exporta acá por comodidad para el código de servidor, que casi siempre
 * necesita las dos cosas juntas.
 */
export { CAPABILITIES, can };

/** Sesión actual o null. No corta el flujo. */
export async function currentUser() {
  return getSession();
}

// ── Guards para route handlers ─────────────────────────────────────────────
//
// Devuelven `{ session }` si pasa, o `{ response }` con el error listo para
// retornar. Se usa así:
//
//   const gate = await requireCapability('tarea:asignar');
//   if (gate.response) return gate.response;
//   // gate.session tiene userId y rol

function deny(status, error) {
  return { response: Response.json({ error }, { status }) };
}

export async function requireSession() {
  const session = await getSession();
  if (!session) return deny(401, 'No autenticado.');
  return { session };
}

export async function requireRole(...roles) {
  const session = await getSession();
  if (!session) return deny(401, 'No autenticado.');
  if (!roles.includes(session.rol)) return deny(403, 'Sin permisos para esta acción.');
  return { session };
}

export async function requireCapability(capability) {
  const session = await getSession();
  if (!session) return deny(401, 'No autenticado.');
  if (!can(session.rol, capability)) return deny(403, 'Sin permisos para esta acción.');
  return { session };
}
