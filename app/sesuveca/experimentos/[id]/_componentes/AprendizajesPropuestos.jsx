'use client';

import { useState } from 'react';

/**
 * Aprendizajes propuestos desde las conversaciones con el asistente.
 *
 * Es el punto donde algo sale de un chat privado y pasa a ser conocimiento del
 * experimento. Nada cruza solo: que un modelo haya redactado algo convincente
 * en una conversación no lo convierte en algo que el equipo deba dar por
 * sabido.
 *
 * La conversación de origen NO se muestra —es privada de quien la tuvo— pero sí
 * quién lo propuso: hay que poder preguntarle de dónde salió.
 */

export default function AprendizajesPropuestos({ propuestasIniciales, puedeRevisar }) {
  const [propuestas, setPropuestas] = useState(propuestasIniciales ?? []);
  const [error, setError] = useState(null);

  async function revisar(id, estado) {
    const previo = propuestas;
    setPropuestas((prev) => prev.filter((p) => p.id !== id));

    try {
      const res = await fetch(`/api/sesuveca/aprendizajes-propuestos/${id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ estado }),
      });
      if (!res.ok) {
        const data = await res.json();
        setPropuestas(previo);
        setError(data.error ?? 'No se pudo revisar.');
      }
    } catch {
      setPropuestas(previo);
      setError('No se pudo conectar.');
    }
  }

  if (!propuestas.length) return null;

  return (
    <section className="sv-card sv-card--alerta">
      <div className="sv-proj-head">
        <h3 className="sv-card-title">Aprendizajes propuestos</h3>
        <span className="sv-meta">{propuestas.length}</span>
      </div>

      <p className="sv-note">
        Salieron de conversaciones con el asistente. Decidí si pasan al
        conocimiento del experimento — no se suman solos.
      </p>

      {error && <p className="sv-error" role="alert">{error}</p>}

      {propuestas.map((p) => (
        <div key={p.id} className="sv-atencion">
          <div className="sv-tarea-info">
            <span className="sv-tarea-desc">{p.contenido}</span>
            <span className="sv-meta">
              Propuesto por {p.propuesto_por_nombre ?? '—'} · impacto {p.impacto}
              {/* Se nombra la conversación, no su contenido: el título lo puso
                  quien la tuvo y sirve de referencia sin abrir nada. */}
              {p.conversacion_titulo && ` · de “${p.conversacion_titulo}”`}
            </span>
          </div>

          {puedeRevisar && (
            <div className="sv-campo-acciones">
              <button
                type="button"
                className="sv-btn sv-btn--small"
                onClick={() => revisar(p.id, 'sumado')}
              >
                Sumar al conocimiento
              </button>
              <button
                type="button"
                className="sv-linkbtn"
                onClick={() => revisar(p.id, 'descartado')}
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
