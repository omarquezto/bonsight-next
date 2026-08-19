import { requireSession, requireCapability } from '@/lib/sesuveca/auth/guards';
import { listExperimentos, crearExperimento } from '@/lib/sesuveca/db/experimentos';

// Experimentos activos. Los tres roles pueden listarlos: el operador necesita
// elegir sobre cuál registra. Lo que cambia por rol es qué puede hacer después,
// no qué experimentos existen.

export async function GET(req) {
  const gate = await requireSession();
  if (gate.response) return gate.response;

  const { searchParams } = new URL(req.url);
  const proyectoId = searchParams.get('proyectoId');
  const estado = searchParams.get('estado') ?? 'activo';

  const experimentos = await listExperimentos({
    proyectoId: proyectoId || null,
    estado: estado === 'todos' ? null : estado,
  });

  return Response.json({ experimentos });
}

// Alta de experimento. Solo supervisor: es quien define qué corridas existen.

export async function POST(req) {
  const gate = await requireCapability('experimento:gestionar');
  if (gate.response) return gate.response;

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Body inválido.' }, { status: 400 });
  }

  const { proyectoId, nombre, descripcion } = body ?? {};

  if (!proyectoId || !String(nombre ?? '').trim()) {
    return Response.json({ error: 'Falta el proyecto o el nombre.' }, { status: 400 });
  }

  try {
    const experimento = await crearExperimento({
      proyectoId,
      nombre: String(nombre).trim().slice(0, 120),
      descripcion: descripcion ? String(descripcion).trim().slice(0, 2000) : null,
      inicio: new Date().toISOString(),
    });
    return Response.json({ experimento }, { status: 201 });
  } catch (err) {
    console.error('[sesuveca/experimentos] POST:', err);
    return Response.json({ error: 'No se pudo crear el experimento.' }, { status: 500 });
  }
}
