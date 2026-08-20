'use client';

import { useState, useRef, useEffect } from 'react';
import ReactMarkdown from 'react-markdown';
import remarkGfm from 'remark-gfm';
import InformeCard from './InformeCard';

/**
 * Conversación con el asistente sobre el experimento.
 *
 * A diferencia de los atajos que había antes —tres botones que disparaban una
 * consulta y listo— acá se puede repreguntar, que es donde estaba el valor
 * perdido: la primera respuesta casi nunca es la pregunta real.
 *
 * El asistente NO inventa números: sus tools devuelven agregados calculados en
 * SQL y el prompt le prohíbe estimar. Cuando consultó datos responde con un
 * informe estructurado (`present_report`), no con prosa suelta.
 *
 * Solo lo ven supervisor y dirección: las tools leen el digest de conocimiento
 * y cruzan proyectos, bastante más de lo que le corresponde a un operador.
 */

// Las mismas preguntas que eran los atajos fijos del informe viejo. Ahora son
// puntos de partida: se puede seguir la conversación desde cualquiera.
const SUGERENCIAS = [
  '¿Cómo viene este experimento en los últimos 7 días?',
  '¿Hay algo raro o que merezca atención en los registros?',
  '¿Qué me falta medir para cerrar los criterios de éxito?',
  'Compará las corridas entre sí y decime qué explica las diferencias.',
];

export default function Preguntar({ experimentoId, experimentoNombre }) {
  const [mensajes, setMensajes] = useState([]);
  const [entrada, setEntrada] = useState('');
  const [pensando, setPensando] = useState(false);
  const [error, setError] = useState(null);
  const finRef = useRef(null);

  // Al llegar una respuesta la conversación crece hacia abajo; sin esto hay que
  // scrollear a mano cada vez.
  useEffect(() => {
    finRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [mensajes, pensando]);

  async function preguntar(texto) {
    const pregunta = String(texto ?? '').trim();
    if (!pregunta || pensando) return;

    // Se agrega la pregunta antes de la respuesta: la persona ve que se envió
    // aunque el modelo tarde.
    const historial = [...mensajes, { role: 'user', content: pregunta }];
    setMensajes(historial);
    setEntrada('');
    setPensando(true);
    setError(null);

    try {
      const res = await fetch('/api/sesuveca/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          experimentoId,
          // Se manda la conversación entera: sin el historial, "¿y a 160 bar?"
          // no significa nada.
          mensajes: historial.map((m) => ({ role: m.role, content: m.content })),
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error ?? 'No se pudo responder.');
        // Se devuelve la pregunta al campo para no obligar a reescribirla.
        setEntrada(pregunta);
        setMensajes(mensajes);
        return;
      }

      setMensajes([...historial, {
        role: 'assistant',
        content: data.texto ?? '',
        informe: data.informe ?? null,
      }]);
    } catch {
      setError('No se pudo conectar.');
      setEntrada(pregunta);
      setMensajes(mensajes);
    } finally {
      setPensando(false);
    }
  }

  return (
    <>
      {mensajes.length === 0 && (
        <section className="sv-card">
          <p className="sv-note">
            Preguntá sobre {experimentoNombre} y sus datos. El asistente consulta
            los registros cargados — no estima ni completa lo que no está medido.
          </p>
          <div className="sv-atajos">
            {SUGERENCIAS.map((s) => (
              <button
                key={s}
                type="button"
                className="sv-chip"
                onClick={() => preguntar(s)}
                disabled={pensando}
              >
                {s}
              </button>
            ))}
          </div>
        </section>
      )}

      {mensajes.map((m, i) => (
        <div key={i} className={`sv-turno sv-turno--${m.role}`}>
          {m.role === 'user' ? (
            <p className="sv-turno-pregunta">{m.content}</p>
          ) : (
            <div className="sv-turno-respuesta">
              {/* El modelo contesta en markdown —compara corridas con tablas y
                  resalta los números— así que se parsea. Como texto plano, una
                  comparativa sale como una hilera de pipes y se vuelve
                  ilegible, que es justo lo contrario de lo que se pidió. */}
              {m.content && (
                <div className="sv-turno-texto">
                  <ReactMarkdown
                    remarkPlugins={[remarkGfm]}
                    components={{
                      // La tabla se envuelve para que scrollee sola: una
                      // comparativa de corridas no entra a lo ancho en un
                      // celular y sin esto rompe la tarjeta.
                      table: ({ node, ...props }) => (
                        <div className="sv-turno-tabla"><table {...props} /></div>
                      ),
                    }}
                  >
                    {m.content}
                  </ReactMarkdown>
                </div>
              )}
              {m.informe && <InformeCard informe={m.informe} />}
            </div>
          )}
        </div>
      ))}

      {pensando && (
        <div className="sv-turno sv-turno--assistant">
          <p className="sv-turno-texto sv-turno-texto--pensando">
            Consultando los registros…
          </p>
        </div>
      )}

      {error && <p className="sv-error" role="alert">{error}</p>}

      <form
        className="sv-preguntar"
        onSubmit={(e) => { e.preventDefault(); preguntar(entrada); }}
      >
        <input
          className="sv-input"
          placeholder="Preguntá algo sobre el experimento…"
          value={entrada}
          onChange={(e) => setEntrada(e.target.value)}
          disabled={pensando}
          aria-label="Tu pregunta"
        />
        <button className="sv-btn sv-btn--small" type="submit" disabled={pensando || !entrada.trim()}>
          {pensando ? 'Pensando…' : 'Preguntar'}
        </button>
      </form>

      {mensajes.length > 0 && (
        <p className="sv-disclaimer">
          Las respuestas las redacta un modelo sobre los datos cargados. Los
          números salen de los registros; la interpretación, no. La conversación
          no se guarda.
        </p>
      )}

      <span ref={finRef} />
    </>
  );
}
