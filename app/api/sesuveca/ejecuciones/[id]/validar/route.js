import { requireCapability } from '@/lib/sesuveca/auth/guards';
import { validarEjecucion } from '@/lib/sesuveca/db/ejecuciones';

// El supervisor revisa una corrida y deja asentado qué concluyó.
//
// La nota es obligatoria y es DATO INGRESADO, no texto generado: la escribe
// quien conoce el proceso ("el fallo a 160 bar es por presión, no por humedad").
// Es lo que después se lee en la Historia para entender por qué se decidió lo
// que se decidió.

export async function POST(req, { params }) {
  const gate = await requireCapability('ejecucion:validar');
  if (gate.response) return gate.response;

  const { id } = await params;

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Body inválido.' }, { status: 400 });
  }

  try {
    const ejecucion = await validarEjecucion({
      ejecucionId: id,
      validadaPor: gate.session.userId,
      nota: body?.nota,
    });
    if (!ejecucion) {
      return Response.json({ error: 'Ejecución no encontrada.' }, { status: 404 });
    }
    return Response.json({ ejecucion });
  } catch (err) {
    const esValidacion = /necesita una nota/i.test(err.message ?? '');
    if (!esValidacion) console.error('[sesuveca/validar] POST:', err);
    return Response.json(
      { error: esValidacion ? err.message : 'No se pudo validar la ejecución.' },
      { status: esValidacion ? 400 : 500 },
    );
  }
}
