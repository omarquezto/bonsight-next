import React from 'react';
import {
  Document, Page, Text, View, StyleSheet, renderToBuffer,
} from '@react-pdf/renderer';

/**
 * El reporte aprobado, en PDF.
 *
 * Lo que sale de acá circula por mail y termina impreso en una reunión de
 * planta, fuera de la app y sin nadie que lo explique. Por eso el documento
 * carga TODO lo que necesita para leerse solo:
 *
 *   · la cobertura — sobre qué se apoya y qué quedó afuera
 *   · la confianza
 *   · quién lo firmó y con qué salvedad
 *   · que el cuerpo lo redactó un modelo
 *
 * Un PDF que no dice qué le falta se lee como si no le faltara nada.
 *
 * Paleta clara y de alto contraste, igual que la app: esto se imprime.
 */

const C = {
  texto: '#12181F',
  suave: '#5A6472',
  tenue: '#8A93A0',
  acento: '#0B5FBE',
  ok: '#1B7F4C',
  warn: '#9A6100',
  peligro: '#B4231C',
  borde: '#D5D9E0',
  fondo: '#F4F5F7',
  blanco: '#FFFFFF',
};

const s = StyleSheet.create({
  page: { padding: '46 52 62 52', fontFamily: 'Helvetica', backgroundColor: C.blanco },

  hdr: {
    flexDirection: 'row',
    justifyContent: 'space-between',
    alignItems: 'flex-end',
    marginBottom: 24,
    paddingBottom: 10,
    borderBottomWidth: 1.5,
    borderBottomColor: C.acento,
  },
  hdrMarca: { fontSize: 9, color: C.acento, fontFamily: 'Helvetica-Bold', letterSpacing: 2 },
  hdrMeta: { fontSize: 8, color: C.suave, fontFamily: 'Helvetica' },

  eyebrow: {
    fontSize: 8,
    color: C.acento,
    letterSpacing: 2.5,
    fontFamily: 'Helvetica-Bold',
    marginBottom: 6,
    textTransform: 'uppercase',
  },
  h1: { fontSize: 17, color: C.texto, fontFamily: 'Helvetica-Bold', marginBottom: 4, lineHeight: 1.3 },
  periodo: { fontSize: 9.5, color: C.suave, fontFamily: 'Helvetica', marginBottom: 20 },

  titular: {
    fontSize: 13,
    color: C.texto,
    fontFamily: 'Helvetica-Bold',
    lineHeight: 1.45,
    marginBottom: 14,
    paddingLeft: 12,
    borderLeftWidth: 3,
    borderLeftColor: C.acento,
  },

  h2: { fontSize: 11.5, color: C.texto, fontFamily: 'Helvetica-Bold', marginBottom: 8, marginTop: 18 },
  para: { fontSize: 9.5, color: '#2B3440', lineHeight: 1.7, fontFamily: 'Helvetica', marginBottom: 9 },

  fila: { flexDirection: 'row', marginBottom: 5, alignItems: 'flex-start' },
  vinieta: { fontSize: 9.5, color: C.acento, width: 12, fontFamily: 'Helvetica-Bold' },
  vinietaRiesgo: { fontSize: 9.5, color: C.peligro, width: 12, fontFamily: 'Helvetica-Bold' },
  vinietaOportunidad: { fontSize: 9.5, color: C.ok, width: 12, fontFamily: 'Helvetica-Bold' },
  filaTexto: { fontSize: 9.5, color: '#2B3440', flex: 1, lineHeight: 1.55, fontFamily: 'Helvetica' },

  metricas: { flexDirection: 'row', flexWrap: 'wrap', marginBottom: 6 },
  metrica: {
    width: '50%',
    paddingRight: 12,
    marginBottom: 11,
  },
  metricaLabel: { fontSize: 8, color: C.suave, fontFamily: 'Helvetica', marginBottom: 2 },
  metricaValor: { fontSize: 12, color: C.texto, fontFamily: 'Helvetica-Bold' },
  metricaDetalle: { fontSize: 8, color: C.tenue, fontFamily: 'Helvetica', marginTop: 1, lineHeight: 1.35 },

  caja: {
    backgroundColor: C.fondo,
    borderWidth: 1,
    borderColor: C.borde,
    borderRadius: 3,
    padding: '11 13',
    marginTop: 16,
  },
  cajaAviso: {
    backgroundColor: '#FCF8EF',
    borderWidth: 1,
    borderColor: '#EBD6A8',
    borderRadius: 3,
    padding: '11 13',
    marginTop: 16,
  },
  cajaTitulo: { fontSize: 9, fontFamily: 'Helvetica-Bold', color: C.texto, marginBottom: 6 },
  cajaTituloAviso: { fontSize: 9, fontFamily: 'Helvetica-Bold', color: C.warn, marginBottom: 6 },
  cajaTexto: { fontSize: 9, color: '#2B3440', lineHeight: 1.55, fontFamily: 'Helvetica' },

  firma: {
    marginTop: 20,
    paddingTop: 12,
    borderTopWidth: 1,
    borderTopColor: C.borde,
  },
  firmaLinea: { fontSize: 9.5, color: C.texto, fontFamily: 'Helvetica-Bold', marginBottom: 3 },
  firmaNota: { fontSize: 9, color: '#2B3440', fontFamily: 'Helvetica-Oblique', lineHeight: 1.5 },

  confianza: { fontSize: 9, fontFamily: 'Helvetica-Bold' },

  descargo: {
    fontSize: 7.5,
    color: C.tenue,
    fontFamily: 'Helvetica-Oblique',
    lineHeight: 1.5,
    marginTop: 14,
  },

  pie: {
    position: 'absolute',
    bottom: 30,
    left: 52,
    right: 52,
    flexDirection: 'row',
    justifyContent: 'space-between',
    borderTopWidth: 0.5,
    borderTopColor: C.borde,
    paddingTop: 7,
  },
  pieTexto: { fontSize: 7.5, color: C.tenue, fontFamily: 'Helvetica' },
});

const COLOR_CONFIANZA = { alta: C.ok, media: C.warn, baja: C.peligro };

const VINIETA = {
  riesgo: s.vinietaRiesgo,
  oportunidad: s.vinietaOportunidad,
  dato: s.vinieta,
};

function fecha(f) {
  if (!f) return 'el inicio del experimento';
  return new Date(f).toLocaleDateString('es', {
    day: '2-digit', month: 'long', year: 'numeric',
  });
}

function Lista({ items, tipo }) {
  return items.map((t, i) => (
    <View key={i} style={s.fila}>
      <Text style={VINIETA[tipo] ?? s.vinieta}>•</Text>
      <Text style={s.filaTexto}>{t}</Text>
    </View>
  ));
}

function ReporteDoc({ reporte }) {
  const c = reporte.contenido ?? {};
  const cob = reporte.cobertura ?? { base: {}, huecos: [] };
  const aprobado = reporte.estado === 'aprobado';

  const titulo = `${reporte.experimento_nombre} — reporte v${reporte.version}`;

  return (
    <Document title={titulo} author="SESUVECA">
      <Page size="A4" style={s.page}>
        <View style={s.hdr}>
          <Text style={s.hdrMarca}>SESUVECA</Text>
          <Text style={s.hdrMeta}>
            {aprobado ? 'Reporte aprobado' : 'BORRADOR — sin aprobar'} · v{reporte.version}
          </Text>
        </View>

        <Text style={s.eyebrow}>{reporte.proyecto_nombre}</Text>
        <Text style={s.h1}>{reporte.experimento_nombre}</Text>
        <Text style={s.periodo}>
          Cubre desde {fecha(reporte.desde)} hasta {fecha(reporte.hasta)}
          {reporte.enfoque ? ` · enfoque: ${reporte.enfoque}` : ''}
        </Text>

        {c.titular && <Text style={s.titular}>{c.titular}</Text>}

        {c.resumen && (
          <>
            <Text style={s.h2}>Resumen</Text>
            {String(c.resumen).split('\n').filter((p) => p.trim()).map((p, i) => (
              <Text key={i} style={s.para}>{p.trim()}</Text>
            ))}
          </>
        )}

        {c.metricas?.length > 0 && (
          <>
            <Text style={s.h2}>Números del período</Text>
            <View style={s.metricas}>
              {c.metricas.map((m, i) => (
                <View key={i} style={s.metrica}>
                  <Text style={s.metricaLabel}>{m.label}</Text>
                  <Text style={s.metricaValor}>{m.valor}</Text>
                  {m.detalle && <Text style={s.metricaDetalle}>{m.detalle}</Text>}
                </View>
              ))}
            </View>
          </>
        )}

        {c.hallazgos?.length > 0 && (
          <>
            <Text style={s.h2}>Hallazgos</Text>
            {c.hallazgos.map((h, i) => (
              <View key={i} style={s.fila}>
                <Text style={VINIETA[h.tipo] ?? s.vinieta}>•</Text>
                <Text style={s.filaTexto}>{h.texto}</Text>
              </View>
            ))}
          </>
        )}

        {c.recomendaciones?.length > 0 && (
          <>
            <Text style={s.h2}>Recomendaciones</Text>
            <Lista items={c.recomendaciones} tipo="dato" />
          </>
        )}

        {/* La cobertura va SIEMPRE, tenga huecos o no. Un reporte que solo
            avisa cuando le falta algo enseña a no buscar la sección. */}
        <View style={cob.huecos?.length ? s.cajaAviso : s.caja} wrap={false}>
          <Text style={cob.huecos?.length ? s.cajaTituloAviso : s.cajaTitulo}>
            Sobre qué se apoya este reporte
          </Text>
          <Text style={s.cajaTexto}>
            {cob.base.aportes} aportes de {cob.base.operadores} persona(s),
            {' '}{cob.base.ejecuciones} corridas.
          </Text>

          {cob.huecos?.length > 0 && (
            <>
              <Text style={[s.cajaTexto, { marginTop: 6, fontFamily: 'Helvetica-Bold' }]}>
                Quedó sin procesar al momento de generarlo:
              </Text>
              {cob.huecos.map((h) => (
                <View key={h.tipo} style={[s.fila, { marginTop: 3 }]}>
                  <Text style={s.vinietaRiesgo}>•</Text>
                  <Text style={s.filaTexto}>{h.texto}</Text>
                </View>
              ))}
            </>
          )}

          {c.confianza && (
            <Text style={[s.cajaTexto, { marginTop: 8 }]}>
              <Text style={[s.confianza, { color: COLOR_CONFIANZA[c.confianza] ?? C.warn }]}>
                Confianza {c.confianza}
              </Text>
              {c.base ? ` — ${c.base}` : ''}
            </Text>
          )}
        </View>

        {aprobado && (
          <View style={s.firma} wrap={false}>
            <Text style={s.firmaLinea}>
              Aprobado por {reporte.aprobado_por_nombre ?? '—'} el{' '}
              {new Date(reporte.aprobado_en).toLocaleDateString('es', {
                day: '2-digit', month: 'long', year: 'numeric',
              })}
            </Text>
            {/* La salvedad de quien firma va aparte del cuerpo redactado: son
                dos voces distintas y no pueden confundirse. */}
            {reporte.nota_aprobacion && (
              <Text style={s.firmaNota}>“{reporte.nota_aprobacion}”</Text>
            )}
          </View>
        )}

        <Text style={s.descargo}>
          El cuerpo de este reporte fue redactado por IA a partir de los datos
          cargados en el sistema. Los números provienen de los registros de planta;
          la redacción y la interpretación, no. Generado el{' '}
          {new Date(reporte.generado_en).toLocaleDateString('es', {
            day: '2-digit', month: 'long', year: 'numeric',
          })}
          {reporte.generado_por_nombre ? ` por ${reporte.generado_por_nombre}` : ''}.
        </Text>

        <View style={s.pie} fixed>
          <Text style={s.pieTexto}>
            SESUVECA · {reporte.experimento_nombre} · v{reporte.version}
            {aprobado ? '' : ' · BORRADOR'}
          </Text>
          <Text
            style={s.pieTexto}
            render={({ pageNumber, totalPages }) => `${pageNumber} / ${totalPages}`}
          />
        </View>
      </Page>
    </Document>
  );
}

export async function generarReportePdf(reporte) {
  return renderToBuffer(<ReporteDoc reporte={reporte} />);
}

/**
 * El mismo reporte como texto plano.
 *
 * En la práctica mucha gente no adjunta un PDF: pega el contenido en el cuerpo
 * de un mail. Sin esta salida, esa persona copia del navegador y se le pierde
 * la cobertura y la firma, que son justo lo que evita que el reporte se lea
 * como más sólido de lo que es.
 */
export function reporteComoTexto(reporte) {
  const c = reporte.contenido ?? {};
  const cob = reporte.cobertura ?? { base: {}, huecos: [] };
  const L = [];

  L.push(`${reporte.experimento_nombre} — reporte v${reporte.version}`);
  L.push(`${reporte.proyecto_nombre} · SESUVECA`);
  L.push(`Cubre desde ${fecha(reporte.desde)} hasta ${fecha(reporte.hasta)}`);
  if (reporte.estado !== 'aprobado') L.push('BORRADOR — sin aprobar');
  L.push('');

  if (c.titular) { L.push(c.titular); L.push(''); }
  if (c.resumen) { L.push(c.resumen); L.push(''); }

  if (c.metricas?.length) {
    L.push('NÚMEROS DEL PERÍODO');
    for (const m of c.metricas) {
      L.push(`  ${m.label}: ${m.valor}${m.detalle ? ` (${m.detalle})` : ''}`);
    }
    L.push('');
  }

  if (c.hallazgos?.length) {
    L.push('HALLAZGOS');
    for (const h of c.hallazgos) L.push(`  - ${h.texto}`);
    L.push('');
  }

  if (c.recomendaciones?.length) {
    L.push('RECOMENDACIONES');
    for (const r of c.recomendaciones) L.push(`  - ${r}`);
    L.push('');
  }

  L.push('SOBRE QUÉ SE APOYA');
  L.push(`  ${cob.base.aportes} aportes de ${cob.base.operadores} persona(s), `
    + `${cob.base.ejecuciones} corridas.`);
  if (cob.huecos?.length) {
    L.push('  Quedó sin procesar al momento de generarlo:');
    for (const h of cob.huecos) L.push(`    - ${h.texto}`);
  }
  if (c.confianza) L.push(`  Confianza ${c.confianza}${c.base ? ` — ${c.base}` : ''}`);
  L.push('');

  if (reporte.estado === 'aprobado') {
    L.push(`Aprobado por ${reporte.aprobado_por_nombre ?? '—'} el `
      + `${new Date(reporte.aprobado_en).toLocaleDateString('es')}`);
    if (reporte.nota_aprobacion) L.push(`  "${reporte.nota_aprobacion}"`);
    L.push('');
  }

  L.push('El cuerpo de este reporte fue redactado por IA a partir de los datos '
    + 'cargados. Los números provienen de los registros de planta; la redacción '
    + 'y la interpretación, no.');

  return L.join('\n');
}
