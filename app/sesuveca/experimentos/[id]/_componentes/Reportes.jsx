'use client';

import { useState } from 'react';
import Link from 'next/link';

/**
 * Reportes del experimento.
 *
 * Un reporte no se edita: se genera, se revisa, y se aprueba o se regenera con
 * otra entrada. Si hay que matizar algo, se firma una nota aparte — así nunca
 * se mezcla lo que redactó el modelo con lo que escribió una persona.
 *
 * Los pendientes se avisan ANTES de generar, no dentro del reporte terminado:
 * enterarse después de que tres informes quedaron sin leer deja a alguien
 * mirando un texto que ya no cree, con la generación ya pagada.
 */

function fecha(f) {
  if (!f) return 'el inicio';
  return new Date(f).toLocaleDateString('es', { day: '2-digit', month: 'long' });
}

const RUTA_HUECO = {
  adjuntos: 'resumen',
  en_curso: 'pruebas',
  sin_validar: 'pruebas',
  sugerencias: 'feedback',
};

export default function Reportes({
  experimentoId, ventana, cobertura, borradorInicial, historial, puedeGenerar, puedeAprobar,
}) {
  const [borrador, setBorrador] = useState(borradorInicial);
  const [generando, setGenerando] = useState(false);
  const [enfoque, setEnfoque] = useState('');
  const [mostrarEnfoque, setMostrarEnfoque] = useState(false);
  const [error, setError] = useState(null);
  const [aprobados, setAprobados] = useState(historial ?? []);

  async function generar() {
    setGenerando(true);
    setError(null);

    try {
      const res = await fetch(`/api/sesuveca/experimentos/${experimentoId}/reportes`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ enfoque: enfoque || null }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error ?? 'No se pudo generar el reporte.');
        return;
      }

      setBorrador(data.reporte);
      setMostrarEnfoque(false);
    } catch {
      setError('No se pudo conectar.');
    } finally {
      setGenerando(false);
    }
  }

  return (
    <>
      {error && <p className="sv-error" role="alert">{error}</p>}

      <section className="sv-card">
        <div className="sv-proj-head">
          <h3 className="sv-card-title">Próximo reporte</h3>
          <span className="sv-meta">
            Cubre desde {fecha(ventana.desde)} hasta hoy
          </span>
        </div>

        <div className="sv-contadores">
          <Contador n={cobertura.base.aportes} label="aportes" />
          <Contador n={cobertura.base.ejecuciones} label="ejecuciones" />
          <Contador n={cobertura.base.operadores} label="personas" />
        </div>

        {/* El aviso va ANTES del botón, con el camino para resolverlo. */}
        {cobertura.huecos.length > 0 && (
          <div className="sv-preflight">
            <p className="sv-preflight-titulo">
              Antes de generar: hay información sin procesar
            </p>
            <ul className="sv-preflight-lista">
              {cobertura.huecos.map((h) => (
                <li key={h.tipo}>
                  <span>{h.texto}</span>
                  <Link
                    className="sv-linkbtn"
                    href={`/sesuveca/experimentos/${experimentoId}/${RUTA_HUECO[h.tipo] ?? 'resumen'}`}
                  >
                    Resolver →
                  </Link>
                </li>
              ))}
            </ul>
            <p className="sv-note">
              Podés generar igual — el reporte va a dejar constancia de lo que
              quedó afuera y su confianza va a reflejarlo.
            </p>
          </div>
        )}

        {puedeGenerar && (
          <>
            {mostrarEnfoque && (
              <div className="sv-field">
                <label className="sv-label" htmlFor="enfoque">
                  Enfoque para esta versión (opcional)
                </label>
                <input
                  id="enfoque"
                  className="sv-input"
                  placeholder="Ej. enfocate en el costo por unidad"
                  value={enfoque}
                  onChange={(e) => setEnfoque(e.target.value)}
                />
                <p className="sv-note">
                  Regenerar cambia la entrada, no tira un texto distinto al azar.
                </p>
              </div>
            )}

            <div className="sv-campo-acciones">
              <button
                type="button"
                className="sv-btn sv-btn--small"
                onClick={generar}
                disabled={generando || !cobertura.base.aportes}
              >
                {generando
                  ? 'Redactando…'
                  : borrador ? 'Regenerar borrador →' : 'Generar borrador →'}
              </button>
              {!mostrarEnfoque && (
                <button
                  type="button"
                  className="sv-linkbtn"
                  onClick={() => setMostrarEnfoque(true)}
                >
                  Con un enfoque…
                </button>
              )}
            </div>

            {!cobertura.base.aportes && (
              <p className="sv-note">
                No hay aportes en este período. No hay nada que reportar todavía.
              </p>
            )}
          </>
        )}
      </section>

      {borrador && (
        <Borrador
          reporte={borrador}
          puedeAprobar={puedeAprobar}
          onError={setError}
          onAprobado={(r) => {
            setBorrador(null);
            setAprobados((prev) => [{ ...borrador, ...r, estado: 'aprobado' }, ...prev]);
          }}
        />
      )}

      {aprobados.filter((r) => r.estado === 'aprobado').length > 0 && (
        <section className="sv-card">
          <h3 className="sv-card-title">Reportes aprobados</h3>
          <ul className="sv-recientes">
            {aprobados.filter((r) => r.estado === 'aprobado').map((r) => (
              <li key={r.id} className="sv-reciente">
                <span className="sv-reciente-hora">
                  v{r.version} · {new Date(r.aprobado_en ?? r.generado_en)
                    .toLocaleDateString('es', { day: '2-digit', month: 'short', year: 'numeric' })}
                </span>
                <span className="sv-reciente-exp">{r.titular ?? 'Sin titular'}</span>
                <span className="sv-meta">
                  Aprobado por {r.aprobado_por_nombre ?? '—'}
                </span>
                {r.nota_aprobacion && (
                  <span className="sv-reciente-nota">“{r.nota_aprobacion}”</span>
                )}
                <Descargas reporteId={r.id} />
              </li>
            ))}
          </ul>
        </section>
      )}
    </>
  );
}

function Borrador({ reporte, puedeAprobar, onError, onAprobado }) {
  const [nota, setNota] = useState('');
  const [aprobando, setAprobando] = useState(false);
  const [firmando, setFirmando] = useState(false);

  const c = reporte.contenido;
  const cob = reporte.cobertura;

  async function aprobar() {
    setAprobando(true);
    try {
      const res = await fetch(`/api/sesuveca/reportes/${reporte.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nota: nota || null }),
      });
      const data = await res.json();

      if (!res.ok) {
        onError(data.error ?? 'No se pudo aprobar.');
        return;
      }
      onAprobado(data.reporte);
    } catch {
      onError('No se pudo conectar.');
    } finally {
      setAprobando(false);
    }
  }

  return (
    <article className="sv-card sv-reporte">
      <header className="sv-reporte-head">
        <span className="sv-badge sv-badge--en_curso">Borrador · v{reporte.version}</span>
        <span className="sv-meta">
          {fecha(reporte.desde)} — hoy
          {reporte.enfoque && ` · enfoque: ${reporte.enfoque}`}
        </span>
      </header>

      <p className="sv-sintesis-titular">{c.titular}</p>
      {c.resumen && <p className="sv-sintesis-contexto">{c.resumen}</p>}

      {c.metricas?.length > 0 && (
        <div className="sv-metricas">
          {c.metricas.map((m, i) => (
            <div key={i} className="sv-metrica">
              <span className="sv-metrica-label">{m.label}</span>
              <span className="sv-metrica-valor">{m.valor}</span>
              {m.detalle && <span className="sv-metrica-detalle">{m.detalle}</span>}
            </div>
          ))}
        </div>
      )}

      {c.hallazgos?.length > 0 && (
        <>
          <h4 className="sv-informe-sub">Hallazgos</h4>
          <ul className="sv-hallazgos">
            {c.hallazgos.map((h, i) => (
              <li key={i} className={`sv-hallazgo sv-hallazgo--${h.tipo ?? 'dato'}`}>
                {h.texto}
              </li>
            ))}
          </ul>
        </>
      )}

      {c.recomendaciones?.length > 0 && (
        <>
          <h4 className="sv-informe-sub">Recomendaciones</h4>
          <ul className="sv-hallazgos">
            {c.recomendaciones.map((r, i) => <li key={i} className="sv-hallazgo">{r}</li>)}
          </ul>
        </>
      )}

      {/* La cobertura viaja DENTRO del reporte, no solo en la pantalla: el
          exportado tiene que poder declarar sus huecos dentro de seis meses. */}
      <h4 className="sv-informe-sub">Cobertura</h4>
      <ul className="sv-hallazgos">
        <li className="sv-hallazgo">
          Se apoya en {cob.base.aportes} aportes de {cob.base.operadores} persona(s)
          y {cob.base.ejecuciones} corridas.
        </li>
        {cob.huecos.map((h) => (
          <li key={h.tipo} className="sv-hallazgo sv-hallazgo--riesgo">{h.texto}</li>
        ))}
        {cob.completo && (
          <li className="sv-hallazgo">No quedó información sin procesar.</li>
        )}
      </ul>

      <footer className="sv-informe-pie">
        <span className={`sv-confianza sv-confianza--${c.confianza ?? 'media'}`}>
          Confianza {c.confianza ?? 'media'}
        </span>
        {c.base && <span className="sv-meta">{c.base}</span>}
      </footer>

      <p className="sv-disclaimer">
        Redactado por IA sobre los datos cargados. Los números salen de los
        registros; la redacción, no. No se edita: si algo no va, se regenera.
      </p>

      {puedeAprobar && (
        firmando ? (
          <div className="sv-editor-ejecucion">
            <div className="sv-field">
              <label className="sv-label" htmlFor="nota-aprob">
                Salvedad al aprobar (opcional)
              </label>
              <input
                id="nota-aprob"
                className="sv-input"
                placeholder="Ej. el dato de costo es preliminar"
                value={nota}
                onChange={(e) => setNota(e.target.value)}
              />
              <p className="sv-note">
                Queda firmada con tu nombre y aparte del cuerpo del reporte.
              </p>
            </div>
            <div className="sv-campo-acciones">
              <button
                type="button"
                className="sv-btn sv-btn--small"
                onClick={aprobar}
                disabled={aprobando}
              >
                {aprobando ? 'Aprobando…' : 'Aprobar y firmar'}
              </button>
              <button type="button" className="sv-linkbtn" onClick={() => setFirmando(false)}>
                Cancelar
              </button>
            </div>
          </div>
        ) : (
          <div className="sv-campo-acciones">
            <button
              type="button"
              className="sv-btn sv-btn--small"
              onClick={() => setFirmando(true)}
            >
              Aprobar
            </button>
            <Descargas reporteId={reporte.id} borrador />
          </div>
        )
      )}

      {/* Quien genera pero no aprueba igual necesita poder mandarlo a revisar. */}
      {!puedeAprobar && <Descargas reporteId={reporte.id} borrador />}
    </article>
  );
}

function Contador({ n, label }) {
  return (
    <div className="sv-contador">
      <span className="sv-contador-n">{n}</span>
      <span className="sv-contador-label">{label}</span>
    </div>
  );
}

/**
 * Descargar el reporte.
 *
 * Se ofrecen las dos salidas porque se usan distinto: el PDF se adjunta, el
 * texto se pega en el cuerpo de un mail. Sin la segunda, quien no quiere
 * adjuntar copia del navegador y pierde la cobertura y la firma — que son
 * justo lo que evita que el reporte se lea como más sólido de lo que es.
 *
 * Son links y no fetch: el navegador maneja la descarga solo, y el
 * Content-Disposition del servidor pone el nombre del archivo.
 */
function Descargas({ reporteId, borrador = false }) {
  const base = `/api/sesuveca/reportes/${reporteId}/export`;

  return (
    <span className="sv-descargas">
      <a className="sv-linkbtn" href={`${base}?formato=pdf`} download>
        Descargar PDF
      </a>
      <a className="sv-linkbtn" href={`${base}?formato=txt`} download>
        Como texto
      </a>
      {borrador && (
        <span className="sv-meta">
          El archivo va a decir “BORRADOR” en el nombre y en cada página.
        </span>
      )}
    </span>
  );
}
