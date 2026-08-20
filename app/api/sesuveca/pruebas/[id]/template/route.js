import { requireCapability } from '@/lib/sesuveca/auth/guards';
import { crearVersionTemplate, getTemplateVigente } from '@/lib/sesuveca/db/pruebas';

// Editor de template. Solo supervisor — es quien define qué se mide.
//
// El template cuelga de la PRUEBA, no del experimento: cada prueba mide cosas
// distintas (kgf, horas, % de costo) y no entran en un único set de campos.
//
// Cada guardado crea una VERSIÓN NUEVA, nunca modifica la vigente. Los
// registros ya cargados apuntan a su propia versión, así que cambiar los campos
// no reinterpreta datos viejos (regla 1 de 001_initial.sql). Es lo que permite
// arrancar con campos placeholder (P13) y afinarlos cuando lleguen las
// variables reales de Briquetas.

export async function GET(req, { params }) {
  const gate = await requireCapability('template:editar');
  if (gate.response) return gate.response;

  const { id } = await params;
  return Response.json({ template: await getTemplateVigente(id) });
}

export async function POST(req, { params }) {
  const gate = await requireCapability('template:editar');
  if (gate.response) return gate.response;

  const { id } = await params;

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Body inválido.' }, { status: 400 });
  }

  if (!Array.isArray(body?.campos)) {
    return Response.json({ error: 'Se esperaba una lista de campos.' }, { status: 400 });
  }

  try {
    const template = await crearVersionTemplate({
      pruebaId: id,
      campos: body.campos,
      creadoPor: gate.session.userId,
    });
    return Response.json({ template }, { status: 201 });
  } catch (err) {
    console.error('[sesuveca/template] POST:', err);
    return Response.json({ error: 'No se pudo guardar el formulario.' }, { status: 500 });
  }
}
