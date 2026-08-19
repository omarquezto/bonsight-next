import { getSession } from './session.js';

// Los tres roles NO forman una jerarquía: gestión ve los 4 proyectos pero no
// asigna tareas, mientras que supervisor asigna pero opera sobre su proyecto.
// Modelarlos como niveles (operador < supervisor < gestion) daría permisos
// equivocados, así que se declaran capacidades explícitas.
export const CAPABILITIES = {
  operador: [
    'registro:crear',
    'registro:ver_propios',
    'tarea:ver_asignadas',
    'tarea:completar',
  ],
  supervisor: [
    'registro:crear',
    'registro:ver_todos',
    'tarea:ver_todas',
    'tarea:asignar',
    'tarea:completar',
    'experimento:gestionar',
    'template:editar',
    'informe:ver',
    'documento:gestionar',
  ],
  gestion: [
    'registro:ver_todos',
    'tarea:ver_todas',
    'informe:ver',
    'proyecto:ver_todos',
  ],
};

export function can(rol, capability) {
  return CAPABILITIES[rol]?.includes(capability) ?? false;
}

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
