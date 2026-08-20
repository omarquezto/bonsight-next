import { after } from 'next/server';
import { requireCapability } from '@/lib/sesuveca/auth/guards';
import { getExperimento } from '@/lib/sesuveca/db/experimentos';
import { contextoDeInforme } from '@/lib/sesuveca/db/agregados';
import { evaluarCriterios } from '@/lib/sesuveca/db/criterios';
import { calcularCobertura } from '@/lib/sesuveca/db/cobertura';
import {
  ventanaSiguiente, listReportes, borradorVigente, guardarBorrador,
} from '@/lib/sesuveca/db/reportes';
import { generarReporte } from '@/lib/sesuveca/knowledge/generarReporte';
import { trackUsage } from '@/lib/kai/usage';

// Redactar el reporte de un período es una llamada larga al modelo.
export const maxDuration = 120;

/**
 * Estado previo a generar: qué ventana cubre, sobre qué se apoyaría y QUÉ
 * QUEDARÍA AFUERA.
 *
 * Los huecos se informan ACÁ, antes de generar, y no dentro del reporte
 * terminado: enterarse después de que tres informes quedaron sin leer deja al
 * usuario mirando un texto que ya no cree, y con la generación pagada.
 */
export async function GET(req, { params }) {
  const gate = await requireCapability('informe:ver');
  if (gate.response) return gate.response;

  const { id } = await params;

  const ventana = await ventanaSiguiente(id);
  const [cobertura, borrador, historial] = await Promise.all([
    calcularCobertura({ experimentoId: id, desde: ventana.desde, hasta: ventana.hasta }),
    borradorVigente(id),
    listReportes({ experimentoId: id }),
  ]);

  return Response.json({ ventana, cobertura, borrador, historial });
}

export async function POST(req, { params }) {
  // Genera quien conoce el detalle de la operación. Firmar es `reporte:aprobar`
  // y la tiene solo la dirección: son dos capacidades separadas para que el
  // reporte no pueda redactarse y aprobarse desde la misma silla.
  const gate = await requireCapability('reporte:generar');
  if (gate.response) return gate.response;

  const { id } = await params;

  let body = {};
  try {
    body = await req.json();
  } catch { /* generar sin enfoque es válido */ }

  const experimento = await getExperimento(id);
  if (!experimento) {
    return Response.json({ error: 'Experimento no encontrado.' }, { status: 404 });
  }

  const ventana = await ventanaSiguiente(id);

  const [informe, criterios, cobertura] = await Promise.all([
    contextoDeInforme({ experimentoId: id, desde: ventana.desde, hasta: ventana.hasta }),
    evaluarCriterios(id),
    calcularCobertura({ experimentoId: id, desde: ventana.desde, hasta: ventana.hasta }),
  ]);

  if (!cobertura.base.aportes) {
    return Response.json(
      { error: 'No hay aportes en este período. No hay nada que reportar todavía.' },
      { status: 400 },
    );
  }

  const datos = {
    criterios,
    pruebas: informe.pruebas,
    notas: informe.notas,
    operadores: informe.operadores,
    resumen: informe.resumen,
    // Los totales viajan con el reporte para poder detectar después si quedó
    // viejo ("se generó sobre 8 ejecuciones, hoy hay 11").
    totales: cobertura.totales,
  };

  const generado = await generarReporte({
    experimento,
    datos,
    cobertura,
    periodo: ventana,
    enfoque: body?.enfoque || null,
  });

  if (!generado) {
    return Response.json(
      { error: 'No se pudo redactar el reporte. Probá de nuevo en un momento.' },
      { status: 502 },
    );
  }

  after(() => trackUsage({
    tenant: 'sesuveca',
    product: 'kai',
    feature: 'reporte',
    model: 'claude-sonnet-4-6',
    inputTokens: generado.usage.input,
    outputTokens: generado.usage.output,
  }).catch(() => { /* el tracking no debe romper la respuesta */ }));

  const reporte = await guardarBorrador({
    experimentoId: id,
    desde: ventana.desde,
    hasta: ventana.hasta,
    contenido: generado.contenido,
    datos,
    cobertura,
    enfoque: body?.enfoque || null,
    generadoPor: gate.session.userId,
  });

  return Response.json({ reporte }, { status: 201 });
}
