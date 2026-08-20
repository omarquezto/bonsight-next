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

export default function Preguntar({
  experimentoId, experimentoNombre, conversacionesIniciales,
}) {
  const [conversaciones, setConversaciones] = useState(conversacionesIniciales ?? []);
  const [conversacionId, setConversacionId] = useState(null);
  const [mensajes, setMensajes] = useState([]);
  const [cargando, setCargando] = useState(false);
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
      // La conversación se crea con la primera pregunta y no al abrir la
      // pantalla: entrar a mirar y salir no debería dejar hilos vacíos en la
      // lista.
      let id = conversacionId;
      if (!id) {
        const r = await fetch(`/api/sesuveca/experimentos/${experimentoId}/conversaciones`, {
          method: 'POST',
        });
        const d = await r.json();
        id = d.conversacion?.id ?? null;
        setConversacionId(id);
      }

      const res = await fetch('/api/sesuveca/agent', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          experimentoId,
          conversacionId: id,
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

      // La lista se refresca porque el asistente pudo haberle puesto título a
      // la conversación con save_session_memory.
      fetch(`/api/sesuveca/experimentos/${experimentoId}/conversaciones`)
        .then((r) => r.json())
        .then((d) => setConversaciones(d.conversaciones ?? []))
        .catch(() => { /* la lista puede esperar al próximo render */ });
    } catch {
      setError('No se pudo conectar.');
      setEntrada(pregunta);
      setMensajes(mensajes);
    } finally {
      setPensando(false);
    }
  }

  async function abrir(id) {
    setCargando(true);
    setError(null);
    try {
      const r = await fetch(`/api/sesuveca/conversaciones/${id}`);
      const d = await r.json();
      if (!r.ok) { setError(d.error ?? 'No se pudo abrir.'); return; }

      setConversacionId(id);
      setMensajes((d.conversacion.mensajes ?? []).map((m) => ({
        role: m.rol,
        content: m.contenido,
        informe: m.informe,
      })));
    } catch {
      setError('No se pudo conectar.');
    } finally {
      setCargando(false);
    }
  }

  function nueva() {
    setConversacionId(null);
    setMensajes([]);
    setError(null);
  }

  return (
    <>
      <Historial
        conversaciones={conversaciones}
        activa={conversacionId}
        onAbrir={abrir}
        onNueva={nueva}
        cargando={cargando}
      />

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
          números salen de los registros; la interpretación, no. Esta
          conversación es tuya: nadie más la ve. Lo que valga para el equipo se
          propone como aprendizaje y lo revisa el supervisor.
        </p>
      )}

      <span ref={finRef} />
    </>
  );
}

/**
 * Las conversaciones anteriores.
 *
 * Ordenadas por actividad reciente: la que se está usando queda arriba sin
 * tener que buscarla. El título lo pone el asistente al destilar; hasta
 * entonces se muestra la fecha, que es mejor que un "Nueva conversación"
 * repetido cinco veces.
 */
function Historial({ conversaciones, activa, onAbrir, onNueva, cargando }) {
  if (!conversaciones.length && !activa) return null;

  const fecha = (f) => new Date(f).toLocaleDateString('es', {
    day: '2-digit', month: 'short',
  });

  return (
    <section className="sv-card">
      <div className="sv-proj-head">
        <h3 className="sv-card-title">Tus conversaciones</h3>
        <button type="button" className="sv-linkbtn" onClick={onNueva}>
          + Nueva
        </button>
      </div>

      {cargando && <p className="sv-note">Abriendo…</p>}

      {conversaciones.length === 0 ? (
        <p className="sv-note">Todavía no tenés ninguna guardada.</p>
      ) : (
        <ul className="sv-hilos">
          {conversaciones.map((c) => (
            <li key={c.id}>
              <button
                type="button"
                className={`sv-hilo${c.id === activa ? ' sv-hilo--activo' : ''}`}
                onClick={() => onAbrir(c.id)}
              >
                <span className="sv-hilo-titulo">
                  {c.titulo ?? `Conversación del ${fecha(c.creada_en)}`}
                </span>
                <span className="sv-meta">
                  {c.mensajes} mensajes · {fecha(c.actualizada_en)}
                  {Number(c.propuestas_pendientes) > 0
                    && ` · ${c.propuestas_pendientes} aprendizaje(s) esperando revisión`}
                </span>
              </button>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}
