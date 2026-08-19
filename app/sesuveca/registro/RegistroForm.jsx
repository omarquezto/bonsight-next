'use client';

import { useState, useEffect, useRef, useCallback } from 'react';

/**
 * Captura del operador.
 *
 * Diseñada a partir de P11: hoy mandan información desordenada, por vías
 * distintas y sin formato. Un formulario rígido de campos obligatorios se
 * rechaza, así que la nota libre y la voz están siempre disponibles y los
 * campos estructurados son opcionales encima. El operador nunca queda
 * bloqueado por un campo que no sabe llenar.
 */

// El último experimento usado se recuerda: quien trabaja en Briquetas registra
// sobre Briquetas todo el día y no tiene por qué elegirlo cada vez.
const ULTIMO_EXP_KEY = 'sesuveca:ultimoExperimento';

export default function RegistroForm({ usuario, experimentos, tareas, recientes }) {
  const [experimentoId, setExperimentoId] = useState('');
  const [template, setTemplate] = useState({ version: 1, campos: [] });
  const [valores, setValores] = useState({});
  const [nota, setNota] = useState('');

  const [cargandoTpl, setCargandoTpl] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);
  const [okMsg, setOkMsg] = useState(null);
  const [ultimos, setUltimos] = useState(recientes ?? []);

  // ── Selección inicial de experimento ────────────────────────────────────
  useEffect(() => {
    let guardado = null;
    try { guardado = localStorage.getItem(ULTIMO_EXP_KEY); } catch { /* modo privado */ }

    const valido = experimentos.some((e) => e.id === guardado);
    if (valido) setExperimentoId(guardado);
    else if (experimentos.length === 1) setExperimentoId(experimentos[0].id);
  }, [experimentos]);

  // ── Carga del template al cambiar de experimento ────────────────────────
  useEffect(() => {
    if (!experimentoId) {
      setTemplate({ version: 1, campos: [] });
      return;
    }

    let cancelado = false;
    setCargandoTpl(true);

    fetch(`/api/sesuveca/experimentos/${experimentoId}`)
      .then((r) => r.json())
      .then((data) => {
        if (cancelado) return;
        setTemplate(data.template ?? { version: 1, campos: [] });
        setValores({});
      })
      .catch(() => {
        if (!cancelado) setError('No se pudo cargar el formulario del experimento.');
      })
      .finally(() => { if (!cancelado) setCargandoTpl(false); });

    try { localStorage.setItem(ULTIMO_EXP_KEY, experimentoId); } catch { /* ignorar */ }

    // Evita que una respuesta lenta de un experimento anterior pise la actual.
    return () => { cancelado = true; };
  }, [experimentoId]);

  const setValor = useCallback((campoId, valor) => {
    setValores((prev) => ({ ...prev, [campoId]: valor }));
  }, []);

  // ── Guardar ─────────────────────────────────────────────────────────────
  async function onSubmit(e) {
    e.preventDefault();
    if (guardando || !experimentoId) return;

    setGuardando(true);
    setError(null);
    setOkMsg(null);

    try {
      const res = await fetch('/api/sesuveca/registros', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ experimentoId, valores, nota }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error ?? 'No se pudo guardar.');
        setGuardando(false);
        return;
      }

      const exp = experimentos.find((x) => x.id === experimentoId);
      setUltimos((prev) => [
        {
          id: data.registro.id,
          valores: data.registro.valores,
          nota: data.registro.nota,
          registrado_en: data.registro.registrado_en,
          experimento_nombre: exp?.nombre ?? '',
          proyecto_nombre: exp?.proyecto_nombre ?? '',
        },
        ...prev,
      ].slice(0, 5));

      // Se limpia el formulario pero se mantiene el experimento: lo normal es
      // cargar varios registros seguidos sobre la misma corrida (RF-05).
      setValores({});
      setNota('');
      setOkMsg('Registro guardado.');
    } catch {
      setError('No se pudo conectar. Revisá tu conexión e intentá de nuevo.');
    } finally {
      setGuardando(false);
    }
  }

  const sinExperimentos = experimentos.length === 0;

  return (
    <div className="sv-capture">
      <header className="sv-capture-head">
        <div>
          <p className="sv-capture-hola">Hola, {usuario.nombre}</p>
          <h1 className="sv-capture-title">Registrar datos</h1>
        </div>
        <form action="/api/sesuveca/auth/logout" method="post">
          <button className="sv-linkbtn" type="submit">Salir</button>
        </form>
      </header>

      <MisTareas tareasIniciales={tareas} onError={setError} />

      <form className="sv-card" onSubmit={onSubmit}>
        {error && <p className="sv-error" role="alert">{error}</p>}
        {okMsg && <p className="sv-ok" role="status">{okMsg}</p>}

        {sinExperimentos ? (
          <p className="sv-note">
            No hay experimentos activos. Avisale a tu supervisor.
          </p>
        ) : (
          <>
            <div className="sv-field">
              <label className="sv-label" htmlFor="experimento">Experimento</label>
              <select
                id="experimento"
                className="sv-input"
                value={experimentoId}
                onChange={(e) => setExperimentoId(e.target.value)}
                required
              >
                <option value="">Elegí uno…</option>
                {experimentos.map((e) => (
                  <option key={e.id} value={e.id}>
                    {e.proyecto_nombre} · {e.nombre}
                  </option>
                ))}
              </select>
            </div>

            {cargandoTpl && <p className="sv-note">Cargando formulario…</p>}

            {!cargandoTpl && template.campos.map((campo) => (
              <CampoInput
                key={campo.id}
                campo={campo}
                valor={valores[campo.id] ?? ''}
                onChange={(v) => setValor(campo.id, v)}
              />
            ))}

            <NotaConVoz nota={nota} setNota={setNota} onError={setError} />

            <button
              className="sv-btn"
              type="submit"
              disabled={guardando || !experimentoId}
            >
              {guardando ? 'Guardando…' : 'Guardar registro'}
            </button>
          </>
        )}
      </form>

      {ultimos.length > 0 && (
        <section className="sv-card">
          <h2 className="sv-card-title">Tus últimos registros</h2>
          <ul className="sv-recientes">
            {ultimos.map((r) => (
              <li key={r.id} className="sv-reciente">
                <span className="sv-reciente-hora">
                  {new Date(r.registrado_en).toLocaleString('es', {
                    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
                  })}
                </span>
                <span className="sv-reciente-exp">{r.experimento_nombre}</span>
                {r.nota && <span className="sv-reciente-nota">{r.nota}</span>}
              </li>
            ))}
          </ul>
        </section>
      )}
    </div>
  );
}

// ── Tareas asignadas ──────────────────────────────────────────────────────

/**
 * Las tareas del operador, con un botón para marcarlas hechas.
 *
 * Se actualiza de forma optimista y se revierte si el servidor rechaza: en
 * planta la conexión es irregular y esperar la confirmación para pintar el
 * cambio hace que la app se sienta trabada.
 */
function MisTareas({ tareasIniciales, onError }) {
  const [tareas, setTareas] = useState(tareasIniciales ?? []);

  async function completar(tareaId) {
    const previo = tareas;
    setTareas((prev) => prev.filter((t) => t.id !== tareaId));

    try {
      const res = await fetch(`/api/sesuveca/tareas/${tareaId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ estado: 'hecha' }),
      });
      if (!res.ok) {
        setTareas(previo);
        onError('No se pudo marcar la tarea.');
      }
    } catch {
      setTareas(previo);
      onError('No se pudo conectar.');
    }
  }

  if (!tareas.length) return null;

  return (
    <section className="sv-card">
      <h2 className="sv-card-title">Tus tareas</h2>
      <ul className="sv-tareas">
        {tareas.map((t) => (
          <li key={t.id} className="sv-tarea">
            <div className="sv-tarea-info">
              <span className="sv-tarea-desc">{t.descripcion}</span>
              <span className="sv-tarea-exp">{t.experimento_nombre}</span>
            </div>
            <button
              type="button"
              className="sv-check-btn"
              onClick={() => completar(t.id)}
              aria-label={`Marcar como hecha: ${t.descripcion}`}
            >
              ✓ Hecha
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

// ── Campo dinámico según el template ──────────────────────────────────────

function CampoInput({ campo, valor, onChange }) {
  const id = `campo-${campo.id}`;

  if (campo.tipo === 'seleccion') {
    return (
      <div className="sv-field">
        <label className="sv-label" htmlFor={id}>{campo.label}</label>
        <select
          id={id}
          className="sv-input"
          value={valor}
          onChange={(e) => onChange(e.target.value)}
          required={campo.requerido}
        >
          <option value="">—</option>
          {(campo.opciones ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
      </div>
    );
  }

  if (campo.tipo === 'numero') {
    return (
      <div className="sv-field">
        <label className="sv-label" htmlFor={id}>
          {campo.label}
          {campo.unidad && <span className="sv-unidad"> ({campo.unidad})</span>}
        </label>
        <input
          id={id}
          className="sv-input"
          // `text` con inputMode decimal en vez de type="number": en planta se
          // escribe con coma ("12,5") y type="number" lo rechaza según el locale
          // del teléfono. El backend acepta las dos formas.
          type="text"
          inputMode="decimal"
          value={valor}
          onChange={(e) => onChange(e.target.value)}
          required={campo.requerido}
        />
      </div>
    );
  }

  return (
    <div className="sv-field">
      <label className="sv-label" htmlFor={id}>{campo.label}</label>
      <input
        id={id}
        className="sv-input"
        type="text"
        value={valor}
        onChange={(e) => onChange(e.target.value)}
        required={campo.requerido}
      />
    </div>
  );
}

// ── Nota libre con dictado ────────────────────────────────────────────────

function NotaConVoz({ nota, setNota, onError }) {
  const [grabando, setGrabando] = useState(false);
  const [transcribiendo, setTranscribiendo] = useState(false);
  const recorderRef = useRef(null);
  const chunksRef = useRef([]);

  // Si el componente se desmonta grabando, hay que soltar el micrófono a mano:
  // el navegador lo deja tomado y queda el indicador prendido.
  useEffect(() => () => {
    const rec = recorderRef.current;
    if (rec?.state === 'recording') {
      rec.stop();
      rec.stream?.getTracks().forEach((t) => t.stop());
    }
  }, []);

  async function alternarGrabacion() {
    if (grabando) {
      recorderRef.current?.stop();
      return;
    }

    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      recorderRef.current = rec;
      chunksRef.current = [];

      rec.ondataavailable = (e) => { if (e.data.size) chunksRef.current.push(e.data); };

      rec.onstop = async () => {
        stream.getTracks().forEach((t) => t.stop());
        setGrabando(false);

        const blob = new Blob(chunksRef.current, { type: 'audio/webm' });
        if (blob.size < 1000) return; // toque accidental, no hay audio real

        setTranscribiendo(true);
        try {
          const fd = new FormData();
          fd.append('audio', blob);
          const res = await fetch('/api/sesuveca/transcribe', { method: 'POST', body: fd });
          const data = await res.json();

          if (data.text) {
            setNota((prev) => (prev ? `${prev} ${data.text}` : data.text));
          }
        } catch {
          onError('No se pudo transcribir el audio. Escribí la nota a mano.');
        } finally {
          setTranscribiendo(false);
        }
      };

      rec.start();
      setGrabando(true);
    } catch {
      onError('No se pudo acceder al micrófono. Revisá los permisos del navegador.');
    }
  }

  return (
    <div className="sv-field">
      <label className="sv-label" htmlFor="nota">Observaciones</label>
      <textarea
        id="nota"
        className="sv-input sv-textarea"
        value={nota}
        onChange={(e) => setNota(e.target.value)}
        rows={4}
        placeholder="Qué pasó, qué observaste, cualquier detalle que valga la pena."
      />
      <button
        type="button"
        className={`sv-voice ${grabando ? 'sv-voice--on' : ''}`}
        onClick={alternarGrabacion}
        disabled={transcribiendo}
      >
        {transcribiendo ? 'Transcribiendo…' : grabando ? '■ Detener' : '🎤 Dictar'}
      </button>
    </div>
  );
}
