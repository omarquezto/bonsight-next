'use client';

import { useState } from 'react';

/**
 * Cola de archivos procesados esperando revisión.
 *
 * Nada de lo que sube un operador entra al conocimiento del negocio solo. El
 * digest que consume el asistente tiene un techo duro de 40.000 caracteres:
 * llenarlo automáticamente con material operativo desplazaría los informes de
 * proceso que sí importan. Y qué vale la pena recordar es un juicio de negocio,
 * no un efecto secundario de adjuntar un archivo.
 *
 * Por eso el supervisor ve acá qué entró, lee de qué se trata, y decide.
 */

export default function AdjuntosPorRevisar({ adjuntosIniciales, puedeRevisar }) {
  const [adjuntos, setAdjuntos] = useState(adjuntosIniciales ?? []);
  const [abierto, setAbierto] = useState(null);
  const [texto, setTexto] = useState(null);
  const [error, setError] = useState(null);

  async function verTexto(id) {
    if (abierto === id) { setAbierto(null); return; }

    setAbierto(id);
    setTexto(null);

    try {
      const res = await fetch(`/api/sesuveca/adjuntos/${id}`);
      const data = await res.json();
      setTexto(data.adjunto?.texto ?? '');
    } catch {
      setError('No se pudo cargar el contenido.');
    }
  }

  async function revisar(id, estado) {
    const previo = adjuntos;
    setAdjuntos((prev) => prev.filter((a) => a.id !== id));

    try {
      const res = await fetch(`/api/sesuveca/adjuntos/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ estado }),
      });

      if (!res.ok) {
        const data = await res.json();
        setAdjuntos(previo);
        setError(data.error ?? 'No se pudo revisar.');
      }
    } catch {
      setAdjuntos(previo);
      setError('No se pudo conectar.');
    }
  }

  if (!adjuntos.length) return null;

  return (
    <section className="sv-card sv-card--alerta">
      <div className="sv-proj-head">
        <h3 className="sv-card-title">Archivos por revisar</h3>
        <span className="sv-meta">{adjuntos.length}</span>
      </div>

      <p className="sv-note">
        Entraron con un aporte y ya se leyeron. Decidí si su contenido pasa al
        conocimiento del sistema — no se suma solo.
      </p>

      {error && <p className="sv-error" role="alert">{error}</p>}

      {adjuntos.map((a) => (
        <div key={a.id} className="sv-adjunto">
          <div className="sv-tarea-info">
            <span className="sv-tarea-desc">
              {a.nombre}
              {a.truncado && (
                <span className="sv-badge-warn" title="Se leyó solo una parte">incompleto</span>
              )}
            </span>
            <span className="sv-meta">
              {a.operador_nombre}
              {a.prueba_nombre && ` · ${a.prueba_nombre}`}
              {a.ejecucion_numero && ` · ejecución #${a.ejecucion_numero}`}
              {' · '}
              {a.chars} caracteres
            </span>

            {a.preview && (
              <p className="sv-adjunto-preview">
                {a.preview}
                {a.chars > 400 && '…'}
              </p>
            )}

            {abierto === a.id && (
              <pre className="sv-adjunto-texto">
                {texto === null ? 'Cargando…' : texto}
              </pre>
            )}

            <button type="button" className="sv-linkbtn" onClick={() => verTexto(a.id)}>
              {abierto === a.id ? 'Ocultar contenido' : 'Ver contenido completo'}
            </button>
          </div>

          {puedeRevisar && (
            <div className="sv-campo-acciones">
              <button
                type="button"
                className="sv-btn sv-btn--small"
                onClick={() => revisar(a.id, 'sumado')}
              >
                Sumar al conocimiento
              </button>
              <button
                type="button"
                className="sv-linkbtn"
                onClick={() => revisar(a.id, 'descartado')}
              >
                Descartar
              </button>
            </div>
          )}
        </div>
      ))}
    </section>
  );
}
