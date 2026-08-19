import { requireCapability } from '@/lib/sesuveca/auth/guards';
import { listUsers, createStaffUser, ROLES } from '@/lib/sesuveca/auth/users';

// Listado y alta de usuarios.
//
// GET lo usa el supervisor para elegir a quién asignar una tarea, así que pide
// `tarea:asignar` y no una capacidad de administración: es lectura de nombres,
// no del padrón completo con datos sensibles (el SELECT nunca trae password_hash).

export async function GET(req) {
  const gate = await requireCapability('tarea:asignar');
  if (gate.response) return gate.response;

  const { searchParams } = new URL(req.url);
  const rol = searchParams.get('rol');

  const usuarios = await listUsers({ rol: ROLES.includes(rol) ? rol : null });
  return Response.json({ usuarios });
}

// POST crea supervisores y gestión. Solo un supervisor puede hacerlo.
//
// Los operadores NO se dan de alta acá: se crean solos al ingresar con el
// código (RF-01). Darlos de alta a mano duplicaría personas.

export async function POST(req) {
  const gate = await requireCapability('experimento:gestionar');
  if (gate.response) return gate.response;

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Body inválido.' }, { status: 400 });
  }

  const { nombre, email, rol, password } = body ?? {};

  if (!nombre || !email || !password) {
    return Response.json({ error: 'Faltan nombre, email o contraseña.' }, { status: 400 });
  }
  if (rol !== 'supervisor' && rol !== 'gestion') {
    return Response.json(
      { error: 'Solo se pueden crear usuarios de supervisor o gestión.' },
      { status: 400 },
    );
  }

  try {
    const usuario = await createStaffUser({ nombre, email, rol, password });
    return Response.json({ usuario }, { status: 201 });
  } catch (err) {
    if (err.code === '23505') {
      return Response.json({ error: 'Ya existe un usuario con ese email.' }, { status: 409 });
    }
    // Los mensajes de validación de hashPassword son informativos para el usuario.
    if (/contraseña/i.test(err.message ?? '')) {
      return Response.json({ error: err.message }, { status: 400 });
    }
    console.error('[sesuveca/usuarios] POST:', err);
    return Response.json({ error: 'No se pudo crear el usuario.' }, { status: 500 });
  }
}
