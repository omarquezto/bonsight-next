'use client';

import { useState } from 'react';

/**
 * Informe generado sobre los datos del experimento (RF-10, RF-11).
 *
 * Reemplaza al informe que antes llegaba con 15 días de atraso: se arma al
 * momento, sobre los registros que los operadores cargaron hoy.
 *
 * Regla de diseño: es una VISTA generada, nunca una estructura persistida. Si
 * el informe real de Percy (P14) resulta distinto, ajustarlo cuesta cambiar el
 * prompt y este componente — no una migración.
 */

const ATAJOS = [
  { label: 'Últimos 7 días', prompt: '¿Cómo viene este experimento en los últimos 7 días?' },
  { label: 'Últimas 24 h', prompt: '¿Qué pasó en las últimas 24 horas?' },
  { label: 'Qué observar', prompt: '¿Hay algo raro o que merezca atención en los registros?' },
];

const ESTADO_LABEL = {
  normal: 'Normal',
  atencion: 'Requiere atención',
  critico: 'Crítico',
};

export default function Informe({ experimentoId }) {
  const [informe, setInforme] = useState(null);
  const [texto, setTexto] = useState('');
  const [generando, setGenerando] = useState(false);
  const [error, setError] = useState(null);

  async function generar(prompt) {
    if (generando) return;

    setGenerando(true);
    setError(null);
    setInforme(null);
    setTexto('');

    try {
      const res = await fetch('/api/sesuveca/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          experimentoId,
          mensajes: [{ role: 'user', content: prompt }],
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error ?? 'No se pudo generar el informe.');
        return;
      }

      setInforme(data.informe ?? null);
      setTexto(data.texto ?? '');
    } catch {
      setError('No se pudo conectar.');
    } finally {
      setGenerando(false);
    }
  }

  return (
    <section className="sv-card">
      <h2 className="sv-card-title">Informe</h2>

      <div className="sv-atajos">
        {ATAJOS.map((a) => (
          <button
            key={a.label}
            type="button"
            className="sv-chip"
            onClick={() => generar(a.prompt)}
            disabled={generando}
          >
            {a.label}
          </button>
        ))}
      </div>

      {generando && <p className="sv-note">Leyendo los registros y armando el informe…</p>}
      {error && <p className="sv-error" role="alert">{error}</p>}

      {informe && <InformeRender informe={informe} />}

      {/* Si el modelo contestó sin present_report —típicamente porque no hay
          datos suficientes— igual se muestra lo que dijo. */}
      {!informe && texto && !generando && <p className="sv-informe-texto">{texto}</p>}
    </section>
  );
}

function InformeRender({ informe }) {
  const estado = informe.estado ?? 'normal';

  return (
    <article className="sv-informe">
      <header className={`sv-informe-head sv-informe-head--${estado}`}>
        <span className="sv-informe-estado">{ESTADO_LABEL[estado] ?? estado}</span>
        <h3 className="sv-informe-titulo">{informe.titulo}</h3>
        {informe.periodo && <span className="sv-meta">{informe.periodo}</span>}
      </header>

      <p className="sv-informe-titular">{informe.titular}</p>

      {informe.metricas?.length > 0 && (
        <div className="sv-metricas">
          {informe.metricas.map((m, i) => (
            <div key={i} className="sv-metrica">
              <span className="sv-metrica-label">{m.label}</span>
              <span className="sv-metrica-valor">{m.valor}</span>
              {m.detalle && <span className="sv-metrica-detalle">{m.detalle}</span>}
            </div>
          ))}
        </div>
      )}

      {informe.hallazgos?.length > 0 && (
        <>
          <h4 className="sv-informe-sub">Hallazgos</h4>
          <ul className="sv-hallazgos">
            {informe.hallazgos.map((h, i) => (
              <li key={i} className={`sv-hallazgo sv-hallazgo--${h.tipo ?? 'dato'}`}>
                {h.texto}
              </li>
            ))}
          </ul>
        </>
      )}

      {informe.recomendaciones?.length > 0 && (
        <>
          <h4 className="sv-informe-sub">Recomendaciones</h4>
          <ul className="sv-hallazgos">
            {informe.recomendaciones.map((r, i) => <li key={i} className="sv-hallazgo">{r}</li>)}
          </ul>
        </>
      )}

      {/* La confianza y la base van siempre visibles: un informe sobre 3
          registros no vale lo mismo que uno sobre 300, y quien decide tiene
          que poder distinguirlos de un vistazo. */}
      <footer className="sv-informe-pie">
        <span className={`sv-confianza sv-confianza--${informe.confianza ?? 'media'}`}>
          Confianza {informe.confianza ?? 'media'}
        </span>
        {informe.base && <span className="sv-meta">{informe.base}</span>}
      </footer>
    </article>
  );
}
