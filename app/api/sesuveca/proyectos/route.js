import { requireCapability } from '@/lib/sesuveca/auth/guards';
import { crearProyecto } from '@/lib/sesuveca/db/proyectos';

// Alta de proyecto. Solo gestión: es la raíz de las FK y quien decide qué
// corridas industriales existen en la empresa.

const ESTADOS = ['activo', 'pausado', 'cerrado'];

export async function POST(req) {
  const gate = await requireCapability('proyecto:gestionar');
  if (gate.response) return gate.response;

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Body inválido.' }, { status: 400 });
  }

  const { nombre, descripcion, estado } = body ?? {};

  if (!String(nombre ?? '').trim()) {
    return Response.json({ error: 'Falta el nombre.' }, { status: 400 });
  }

  try {
    const proyecto = await crearProyecto({
      nombre: String(nombre).trim().slice(0, 120),
      descripcion: descripcion ? String(descripcion).trim().slice(0, 2000) : null,
      estado: ESTADOS.includes(estado) ? estado : 'activo',
    });
    return Response.json({ proyecto }, { status: 201 });
  } catch (err) {
    console.error('[sesuveca/proyectos] POST:', err);
    return Response.json({ error: 'No se pudo crear el proyecto.' }, { status: 500 });
  }
}
