import { after } from 'next/server';
import { requireCapability } from '@/lib/sesuveca/auth/guards';
import { correrAgente } from '@/lib/sesuveca/agent/loop';
import { getExperimento } from '@/lib/sesuveca/db/experimentos';
import { camposDelExperimento } from '@/lib/sesuveca/db/pruebas';
import { agregarTurno } from '@/lib/sesuveca/db/conversaciones';
import { trackUsage } from '@/lib/kai/usage';

// El asistente. Genera el informe que reemplaza al de 15 días (RF-10/RF-11).
//
// El operador no entra: la capacidad `informe:ver` la tienen supervisor y
// gestión. Un operador registra, no analiza.

export const maxDuration = 60;

const MAX_MENSAJES = 20;

export async function POST(req) {
  // `agente:usar` y no `informe:ver`: las tools leen el digest de conocimiento
  // y cruzan proyectos, o sea bastante más que un informe. Ver la nota en
  // lib/sesuveca/auth/capabilities.js.
  const gate = await requireCapability('agente:usar');
  if (gate.response) return gate.response;

  let body;
  try {
    body = await req.json();
  } catch {
    return Response.json({ error: 'Body inválido.' }, { status: 400 });
  }

  const { mensajes, experimentoId, conversacionId = null } = body ?? {};

  if (!Array.isArray(mensajes) || mensajes.length === 0) {
    return Response.json({ error: 'Falta el mensaje.' }, { status: 400 });
  }

  // Se corta el historial que manda el cliente: sin tope, cualquiera puede
  // inflar el contexto y con eso el costo por llamada.
  const historial = mensajes.slice(-MAX_MENSAJES).map((m) => ({
    role: m.role === 'assistant' ? 'assistant' : 'user',
    content: String(m.content ?? '').slice(0, 4000),
  }));

  // Si la consulta viene desde la pantalla de un experimento, se le dice cuál
  // es: evita que pregunte "¿de cuál?" cuando ya está a la vista.
  let contextoExperimento = null;
  if (experimentoId) {
    const exp = await getExperimento(experimentoId);
    if (exp) {
      const pruebas = await camposDelExperimento(experimentoId);

      // Se listan los campos por prueba y no todos juntos: qué se mide depende
      // de la prueba, y mezclarlos haría que el modelo crea que puede comparar
      // kgf con horas de secado.
      const detalle = pruebas.length
        ? pruebas.map((p) => {
          const campos = p.campos.length
            ? p.campos.map((c) => `${c.label}${c.unidad ? ` (${c.unidad})` : ''}`).join(', ')
            : 'sin campos definidos';
          return `  · ${p.pruebaNombre}: ${campos}`;
        }).join('\n')
        : '  (todavía sin pruebas; los operadores cargan observaciones libres)';

      contextoExperimento = [
        `${exp.nombre} (proyecto ${exp.proyecto_nombre}), id ${exp.id}.`,
        exp.hipotesis ? `Hipótesis: ${exp.hipotesis}` : 'Sin hipótesis cargada.',
        'Pruebas y sus campos:',
        detalle,
      ].join('\n');
    }
  }

  try {
    const { texto, informe, usage } = await correrAgente({
      mensajes: historial,
      contextoExperimento,
      // El contexto lo arma el servidor desde la sesión, nunca el modelo: una
      // propuesta de aprendizaje no se puede firmar a nombre de otro ni colgar
      // de un experimento ajeno.
      contexto: {
        usuarioId: gate.session.userId,
        experimentoId: experimentoId ?? null,
        conversacionId,
      },
    });

    // El turno se persiste DESPUÉS de responder: si falla el guardado, la
    // persona igual ve la respuesta. Perder el historial de un turno es mucho
    // menos grave que perder la respuesta que se acaba de pagar.
    if (conversacionId) {
      after(() => agregarTurno({
        conversacionId,
        autorId: gate.session.userId,
        pregunta: historial[historial.length - 1]?.content ?? '',
        respuesta: texto ?? '',
        informe: informe ?? null,
      }).catch((e) => console.error('[sesuveca/agent] no se pudo guardar el turno:', e.message)));
    }

    after(() => trackUsage({
      tenant: 'sesuveca',
      product: 'kai',
      feature: 'chat',
      model: 'claude-sonnet-4-6',
      inputTokens: usage.input,
      outputTokens: usage.output,
    }).catch(() => { /* el tracking no debe romper la respuesta */ }));

    return Response.json({ texto, informe });
  } catch (err) {
    console.error('[sesuveca/agent] POST:', err);
    return Response.json({ error: 'No se pudo generar la respuesta.' }, { status: 500 });
  }
}
