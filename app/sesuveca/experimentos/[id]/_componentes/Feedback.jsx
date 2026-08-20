'use client';

import { useState } from 'react';

/**
 * Bandeja de feedback del experimento.
 *
 * Lo que escribió una persona se muestra TEXTUAL. Lo que detectó el modelo va
 * en un bloque aparte, con borde propio y diciendo que es la IA quien lo nota —
 * nunca mezclado con el comentario, porque no tienen el mismo peso.
 */

function cuando(fecha) {
  const horas = Math.floor((Date.now() - new Date(fecha).getTime()) / 3_600_000);
  if (horas < 1) return 'hace minutos';
  if (horas < 24) return `hace ${horas} h`;

  const dias = Math.floor(horas / 24);
  if (dias === 1) return 'ayer';
  if (dias < 30) return `hace ${dias} días`;

  return new Date(fecha).toLocaleDateString('es', { day: '2-digit', month: 'short' });
}

const iniciales = (nombre) => String(nombre ?? '?')
  .split(' ').slice(0, 2).map((p) => p[0]).join('').toUpperCase();

export default function Feedback({
  experimentoId, feedbackInicial, pruebas, personas, puedeCrear, puedeResolver, usuarioId,
}) {
  const [items, setItems] = useState(feedbackInicial ?? []);
  const [error, setError] = useState(null);
  const [componiendo, setComponiendo] = useState(false);

  return (
    <>
      {error && <p className="sv-error" role="alert">{error}</p>}

      {puedeCrear && (
        componiendo ? (
          <Redactar
            experimentoId={experimentoId}
            pruebas={pruebas}
            personas={personas.filter((p) => p.id !== usuarioId)}
            onError={setError}
            onListo={(nuevo) => { setItems((prev) => [nuevo, ...prev]); setComponiendo(false); }}
            onCancelar={() => setComponiendo(false)}
          />
        ) : (
          <button
            type="button"
            className="sv-btn sv-btn--small"
            onClick={() => setComponiendo(true)}
          >
            Dejar feedback →
          </button>
        )
      )}

      {items.length === 0 && (
        <section className="sv-card">
          <p className="sv-note">Todavía no hay feedback sobre este experimento.</p>
        </section>
      )}

      {items.map((f) => (
        <Tarjeta
          key={f.id}
          feedback={f}
          puedeResolver={puedeResolver}
          onError={setError}
          onCambio={(cambios) => setItems((prev) => (
            prev.map((x) => (x.id === f.id ? { ...x, ...cambios } : x))
          ))}
        />
      ))}
    </>
  );
}

function Tarjeta({ feedback, puedeResolver, onError, onCambio }) {
  const [resolviendo, setResolviendo] = useState(false);

  async function resolver(estado) {
    setResolviendo(true);
    try {
      const res = await fetch(`/api/sesuveca/feedback/${feedback.id}/sugerencia`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ estado }),
      });
      const data = await res.json();

      if (!res.ok) {
        onError(data.error ?? 'No se pudo resolver.');
        return;
      }

      onCambio({
        sugerencia_estado: estado,
        ejecucion_id: data.ejecucion?.id ?? null,
        ejecucion_numero: data.ejecucion?.numero ?? null,
      });
    } catch {
      onError('No se pudo conectar.');
    } finally {
      setResolviendo(false);
    }
  }

  const sug = feedback.sugerencia;

  return (
    <section className={`sv-card sv-feedback${feedback.leido ? '' : ' sv-feedback--nuevo'}`}>
      <div className="sv-feedback-head">
        <span className="sv-avatar" aria-hidden="true">{iniciales(feedback.autor_nombre)}</span>
        <div className="sv-feedback-quien">
          <span className="sv-feedback-autor">{feedback.autor_nombre}</span>
          <span className={`sv-badge sv-badge--${feedback.alcance}`}>
            {feedback.alcance === 'privado'
              ? `Privado a ${feedback.destinatario_nombre}`
              : 'Todo el equipo'}
          </span>
        </div>
        <span className="sv-meta">
          {cuando(feedback.creado_en)}
          {' · '}
          {feedback.prueba_nombre ?? 'Experimento general'}
        </span>
      </div>

      {/* Textual: lo escribió una persona. */}
      <p className="sv-feedback-texto">{feedback.texto}</p>

      {sug && feedback.sugerencia_estado === 'pendiente' && (
        <div className="sv-sugerencia">
          <p className="sv-sugerencia-txt">
            <span className="sv-sugerencia-marca">La IA detecta</span> que este comentario
            podría convertirse en una nueva ejecución de “{sug.prueba}”
            {sug.motivo ? `: ${sug.motivo}` : '.'}
          </p>

          {Object.keys(sug.condiciones ?? {}).length > 0 && (
            <p className="sv-meta">
              Condiciones propuestas:{' '}
              {Object.entries(sug.condiciones)
                .map(([k, v]) => `${k.replace(/_/g, ' ')} ${v}`)
                .join(' · ')}
            </p>
          )}

          {puedeResolver && (
            <div className="sv-campo-acciones">
              <button
                type="button"
                className="sv-linkbtn"
                onClick={() => resolver('descartada')}
                disabled={resolviendo}
              >
                Descartar
              </button>
              <button
                type="button"
                className="sv-btn sv-btn--small"
                onClick={() => resolver('aceptada')}
                disabled={resolviendo}
              >
                {resolviendo ? 'Creando…' : 'Convertir en ejecución'}
              </button>
            </div>
          )}
        </div>
      )}

      {feedback.sugerencia_estado === 'aceptada' && (
        <p className="sv-note">
          Se creó una ejecución de “{sug?.prueba}” a partir de este comentario
          {feedback.ejecucion_numero ? ` (#${feedback.ejecucion_numero})` : ''}.
        </p>
      )}

      {feedback.sugerencia_estado === 'descartada' && (
        <p className="sv-note">La sugerencia se descartó.</p>
      )}
    </section>
  );
}

function Redactar({ experimentoId, pruebas, personas, onError, onListo, onCancelar }) {
  const [texto, setTexto] = useState('');
  const [pruebaId, setPruebaId] = useState('');
  const [alcance, setAlcance] = useState('equipo');
  const [destinatarioId, setDestinatarioId] = useState('');
  const [enviando, setEnviando] = useState(false);

  async function enviar(e) {
    e.preventDefault();
    if (enviando || !texto.trim()) return;

    setEnviando(true);
    onError(null);

    try {
      const res = await fetch(`/api/sesuveca/experimentos/${experimentoId}/feedback`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          texto,
          pruebaId: pruebaId || null,
          alcance,
          destinatarioId: alcance === 'privado' ? destinatarioId : null,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        onError(data.error ?? 'No se pudo enviar.');
        return;
      }

      onListo({
        ...data.feedback,
        autor_nombre: 'Vos',
        prueba_nombre: pruebas.find((p) => p.id === pruebaId)?.nombre ?? null,
        destinatario_nombre: personas.find((p) => p.id === destinatarioId)?.nombre ?? null,
        leido: true,
      });
    } catch {
      onError('No se pudo conectar.');
    } finally {
      setEnviando(false);
    }
  }

  return (
    <form className="sv-card" onSubmit={enviar}>
      <div className="sv-field">
        <label className="sv-label" htmlFor="fb-texto">Tu comentario</label>
        <textarea
          id="fb-texto"
          className="sv-input sv-textarea"
          rows={4}
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          placeholder="Qué mirar, qué falta, qué te preocupa."
          required
        />
      </div>

      <div className="sv-field">
        <label className="sv-label" htmlFor="fb-prueba">Sobre qué</label>
        <select
          id="fb-prueba"
          className="sv-input"
          value={pruebaId}
          onChange={(e) => setPruebaId(e.target.value)}
        >
          <option value="">El experimento en general</option>
          {pruebas.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
        </select>
      </div>

      <div className="sv-field">
        <label className="sv-label" htmlFor="fb-alcance">Quién lo ve</label>
        <select
          id="fb-alcance"
          className="sv-input"
          value={alcance}
          onChange={(e) => setAlcance(e.target.value)}
        >
          <option value="equipo">Todo el equipo</option>
          <option value="privado">Una sola persona</option>
        </select>
      </div>

      {alcance === 'privado' && (
        <div className="sv-field">
          <label className="sv-label" htmlFor="fb-dest">Para quién</label>
          <select
            id="fb-dest"
            className="sv-input"
            value={destinatarioId}
            onChange={(e) => setDestinatarioId(e.target.value)}
            required
          >
            <option value="">Elegí a alguien…</option>
            {personas.map((p) => (
              <option key={p.id} value={p.id}>{p.nombre} ({p.rol})</option>
            ))}
          </select>
        </div>
      )}

      <div className="sv-campo-acciones">
        <button className="sv-btn sv-btn--small" type="submit" disabled={enviando}>
          {enviando ? 'Enviando…' : 'Enviar'}
        </button>
        <button type="button" className="sv-linkbtn" onClick={onCancelar}>Cancelar</button>
      </div>
    </form>
  );
}
