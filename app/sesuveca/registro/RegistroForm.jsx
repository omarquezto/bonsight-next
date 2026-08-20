'use client';

import { useState, useEffect, useCallback } from 'react';

/**
 * Captura del operador.
 *
 * Diseñada a partir de P11: hoy mandan información desordenada, por vías
 * distintas y sin formato. Un formulario rígido de campos obligatorios se
 * rechaza, así que la nota libre está siempre disponible y los campos
 * estructurados son opcionales encima. El operador nunca queda bloqueado por un
 * campo que no sabe llenar.
 *
 * La cadena es experimento → prueba → ejecución. La ejecución es opcional: una
 * incidencia de planta —"se cayó el secadero 2"— no pertenece a ninguna corrida
 * y tiene que poder cargarse igual.
 */

// El último experimento usado se recuerda: quien trabaja en Briquetas registra
// sobre Briquetas todo el día y no tiene por qué elegirlo cada vez.
const ULTIMO_EXP_KEY = 'sesuveca:ultimoExperimento';

export default function RegistroForm({
  usuario,
  experimentos,
  tareas,
  recientes,
  // Cuando se embebe dentro del espacio de un experimento, el shell ya pone
  // encabezado y el experimento viene fijado: no hay nada que elegir ni que
  // repetir arriba.
  embebido = false,
  experimentoFijo = null,
}) {
  const [experimentoId, setExperimentoId] = useState(experimentoFijo ?? '');
  const [pruebas, setPruebas] = useState([]);
  const [pruebaId, setPruebaId] = useState('');
  const [ejecuciones, setEjecuciones] = useState([]);
  const [ejecucionId, setEjecucionId] = useState('');
  const [template, setTemplate] = useState({ version: 1, campos: [] });
  const [valores, setValores] = useState({});
  const [nota, setNota] = useState('');
  const [adjuntos, setAdjuntos] = useState([]);
  // De qué archivo salió cada valor precargado. Se muestra al lado del campo
  // para que confirmar sea verificar y no creer.
  const [evidencia, setEvidencia] = useState({});

  const [cargandoTpl, setCargandoTpl] = useState(false);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);
  const [okMsg, setOkMsg] = useState(null);
  const [ultimos, setUltimos] = useState(recientes ?? []);

  // ── Selección inicial de experimento ────────────────────────────────────
  useEffect(() => {
    // Embebido no hay nada que recordar ni que elegir: lo fija la ruta.
    if (experimentoFijo) return;

    let guardado = null;
    try { guardado = localStorage.getItem(ULTIMO_EXP_KEY); } catch { /* modo privado */ }

    const valido = experimentos.some((e) => e.id === guardado);
    if (valido) setExperimentoId(guardado);
    else if (experimentos.length === 1) setExperimentoId(experimentos[0].id);
  }, [experimentos, experimentoFijo]);

  // ── Pruebas del experimento ─────────────────────────────────────────────
  useEffect(() => {
    setPruebaId('');
    setEjecucionId('');
    setEjecuciones([]);
    setTemplate({ version: 1, campos: [] });
    setValores({});

    if (!experimentoId) {
      setPruebas([]);
      return;
    }

    let cancelado = false;

    fetch(`/api/sesuveca/experimentos/${experimentoId}/pruebas`)
      .then((r) => r.json())
      .then((data) => {
        if (cancelado) return;
        const lista = data.pruebas ?? [];
        setPruebas(lista);
        // Con una sola prueba no tiene sentido hacerlo elegir.
        if (lista.length === 1) setPruebaId(lista[0].id);
      })
      .catch(() => {
        if (!cancelado) setError('No se pudieron cargar las pruebas.');
      });

    if (!experimentoFijo) {
      try { localStorage.setItem(ULTIMO_EXP_KEY, experimentoId); } catch { /* ignorar */ }
    }

    // Evita que una respuesta lenta de un experimento anterior pise la actual.
    return () => { cancelado = true; };
  }, [experimentoId]);

  // ── Template y ejecuciones de la prueba ─────────────────────────────────
  useEffect(() => {
    setEjecucionId('');
    setValores({});

    if (!pruebaId) {
      setTemplate({ version: 1, campos: [] });
      setEjecuciones([]);
      return;
    }

    let cancelado = false;
    setCargandoTpl(true);

    Promise.all([
      fetch(`/api/sesuveca/pruebas/${pruebaId}`).then((r) => r.json()),
      fetch(`/api/sesuveca/pruebas/${pruebaId}/ejecuciones`).then((r) => r.json()),
    ])
      .then(([tplData, ejData]) => {
        if (cancelado) return;
        setTemplate(tplData.template ?? { version: 1, campos: [] });

        // Solo las corridas abiertas: cargar sobre una ejecución ya cerrada
        // reescribiría el resultado de algo que ya se dio por terminado.
        const abiertas = (ejData.ejecuciones ?? []).filter(
          (e) => e.estado === 'en_curso' || e.estado === 'parcial',
        );
        setEjecuciones(abiertas);
        if (abiertas.length === 1) setEjecucionId(abiertas[0].id);
      })
      .catch(() => {
        if (!cancelado) setError('No se pudo cargar el formulario de la prueba.');
      })
      .finally(() => { if (!cancelado) setCargandoTpl(false); });

    return () => { cancelado = true; };
  }, [pruebaId]);

  const setValor = useCallback((campoId, valor) => {
    setValores((prev) => ({ ...prev, [campoId]: valor }));
    // Si la persona edita un campo precargado, la evidencia deja de
    // corresponder: el valor ya no es el que decía el documento.
    setEvidencia((prev) => {
      if (!(campoId in prev)) return prev;
      const { [campoId]: _, ...resto } = prev;
      return resto;
    });
  }, []);

  /**
   * Precarga lo que el modelo encontró en el archivo.
   *
   * Precarga, no guarda: los valores quedan en el formulario para que el
   * operador los vea, los verifique contra la evidencia y confirme. Si se
   * escribieran solos, el registro diría que los cargó él cuando en realidad
   * los dedujo un modelo, y la trazabilidad de quién cargó qué dejaría de valer.
   *
   * No pisa lo que ya haya escrito a mano: lo tipeado gana siempre.
   */
  const aplicarPropuesta = useCallback((propuesta) => {
    if (!propuesta?.valores) return;

    setValores((prev) => {
      const siguiente = { ...prev };
      for (const [k, v] of Object.entries(propuesta.valores)) {
        if (siguiente[k] === undefined || siguiente[k] === '') siguiente[k] = String(v);
      }
      return siguiente;
    });
    setEvidencia((prev) => ({ ...prev, ...(propuesta.evidencia ?? {}) }));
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
        body: JSON.stringify({
          experimentoId,
          ejecucionId: ejecucionId || null,
          valores,
          nota,
          adjuntos,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error ?? 'No se pudo guardar.');
        setGuardando(false);
        return;
      }

      const exp = experimentos.find((x) => x.id === experimentoId);
      const prueba = pruebas.find((p) => p.id === pruebaId);
      const ejecucion = ejecuciones.find((x) => x.id === ejecucionId);

      setUltimos((prev) => [
        {
          id: data.registro.id,
          valores: data.registro.valores,
          nota: data.registro.nota,
          registrado_en: data.registro.registrado_en,
          experimento_nombre: exp?.nombre ?? '',
          proyecto_nombre: exp?.proyecto_nombre ?? '',
          prueba_nombre: prueba?.nombre ?? null,
          ejecucion_numero: ejecucion?.numero ?? null,
        },
        ...prev,
      ].slice(0, 5));

      // Se limpian los valores pero se mantiene la selección: lo normal es
      // cargar varios registros seguidos sobre la misma corrida (RF-05).
      setValores({});
      setNota('');
      setAdjuntos([]);
      setEvidencia({});
      setOkMsg('Aporte guardado.');
    } catch {
      setError('No se pudo conectar. Revisá tu conexión e intentá de nuevo.');
    } finally {
      setGuardando(false);
    }
  }

  const sinExperimentos = experimentos.length === 0;

  return (
    <div className={embebido ? '' : 'sv-capture'}>
      {!embebido && (
        <header className="sv-capture-head">
          <div>
            <p className="sv-capture-hola">Hola, {usuario.nombre}</p>
            <h1 className="sv-capture-title">Contanos qué pasó</h1>
          </div>
          <form action="/api/sesuveca/auth/logout" method="post">
            <button className="sv-linkbtn" type="submit">Salir</button>
          </form>
        </header>
      )}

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
            {!experimentoFijo && (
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
            )}

            {experimentoId && (
              <div className="sv-field">
                <label className="sv-label" htmlFor="prueba">Prueba</label>
                <select
                  id="prueba"
                  className="sv-input"
                  value={pruebaId}
                  onChange={(e) => setPruebaId(e.target.value)}
                >
                  {/* Sin prueba también se puede cargar: es el caso de la
                      incidencia suelta, que no corresponde a ninguna corrida. */}
                  <option value="">Ninguna — es una observación suelta</option>
                  {pruebas.map((p) => (
                    <option key={p.id} value={p.id}>{p.nombre}</option>
                  ))}
                </select>
              </div>
            )}

            {pruebaId && (
              <div className="sv-field">
                <label className="sv-label" htmlFor="ejecucion">Ejecución</label>
                <select
                  id="ejecucion"
                  className="sv-input"
                  value={ejecucionId}
                  onChange={(e) => setEjecucionId(e.target.value)}
                >
                  <option value="">Ninguna</option>
                  {ejecuciones.map((e) => (
                    <option key={e.id} value={e.id}>
                      #{e.numero}
                      {Object.entries(e.condiciones ?? {})
                        .map(([k, v]) => ` · ${k} ${v}`)
                        .join('')}
                    </option>
                  ))}
                </select>
                {ejecuciones.length === 0 && (
                  <p className="sv-note">
                    Esta prueba no tiene ejecuciones abiertas. Podés dejar la nota
                    igual: tu supervisor la va a ver.
                  </p>
                )}
              </div>
            )}

            {cargandoTpl && <p className="sv-note">Cargando formulario…</p>}

            {/* Los campos solo tienen sentido con una ejecución elegida: sin
                corrida no hay contra qué guardar los valores. */}
            {!cargandoTpl && ejecucionId && template.campos.map((campo) => (
              <CampoInput
                key={campo.id}
                campo={campo}
                valor={valores[campo.id] ?? ''}
                evidencia={evidencia[campo.id]}
                onChange={(v) => setValor(campo.id, v)}
              />
            ))}

            <Adjuntos
              pruebaId={pruebaId}
              adjuntos={adjuntos}
              setAdjuntos={setAdjuntos}
              onError={setError}
              onPropuesta={aplicarPropuesta}
            />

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
            </div>

            <button
              className="sv-btn"
              type="submit"
              disabled={guardando || !experimentoId}
            >
              {guardando ? 'Guardando…' : 'Guardar aporte'}
            </button>
          </>
        )}
      </form>

      {ultimos.length > 0 && (
        <section className="sv-card">
          <h2 className="sv-card-title">Tus últimos aportes</h2>
          <ul className="sv-recientes">
            {ultimos.map((r) => (
              <li key={r.id} className="sv-reciente">
                <span className="sv-reciente-hora">
                  {new Date(r.registrado_en).toLocaleString('es', {
                    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
                  })}
                </span>
                <span className="sv-reciente-exp">
                  {r.experimento_nombre}
                  {r.prueba_nombre && ` · ${r.prueba_nombre}`}
                  {r.ejecucion_numero && ` · #${r.ejecucion_numero}`}
                </span>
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

// ── Adjuntar y procesar archivos ──────────────────────────────────────────

/**
 * Adjuntar un archivo: se procesa al subirlo y precarga el formulario.
 *
 * El archivo no se guarda en ningún lado. Se lee —Haiku transcribe el PDF, y
 * después otro llamado busca en ese texto los campos del ensayo—, se descarta
 * el binario y queda el texto más el nombre como referencia de dónde salió cada
 * dato.
 */
function Adjuntos({ pruebaId, adjuntos, setAdjuntos, onError, onPropuesta }) {
  const [procesando, setProcesando] = useState(null);
  const [aviso, setAviso] = useState(null);

  async function subir(e) {
    const archivo = e.target.files?.[0];
    if (!archivo) return;

    onError(null);
    setAviso(null);
    // Son dos llamadas al modelo y un informe largo tarda. Sin este estado la
    // pantalla queda quieta y se asume que se colgó.
    setProcesando(archivo.name);

    const fd = new FormData();
    fd.append('archivo', archivo);
    if (pruebaId) fd.append('pruebaId', pruebaId);

    try {
      const res = await fetch('/api/sesuveca/adjuntos/analizar', { method: 'POST', body: fd });
      const data = await res.json();

      if (!res.ok) {
        onError(data.error ?? 'No se pudo procesar el archivo.');
        return;
      }

      setAdjuntos((prev) => [...prev, data.adjunto]);

      const encontrados = Object.keys(data.propuesta?.valores ?? {}).length;
      if (data.propuesta?.error) {
        setAviso('Se guardó el texto, pero no se pudieron proponer valores. Cargalos a mano.');
      } else if (encontrados) {
        onPropuesta(data.propuesta);
        setAviso(
          `Se completaron ${encontrados} campo(s) desde el archivo. `
          + 'Revisalos antes de guardar.',
        );
      } else if (pruebaId) {
        setAviso('No se encontraron valores del ensayo en el archivo. Cargalos a mano.');
      }

      if (data.aviso) setAviso((prev) => `${prev ? `${prev} ` : ''}${data.aviso}`);
    } catch {
      onError('No se pudo conectar.');
    } finally {
      setProcesando(null);
      // Se limpia para poder volver a elegir el mismo archivo si hizo falta.
      e.target.value = '';
    }
  }

  return (
    <div className="sv-field">
      <label className="sv-label">Adjuntar informe o planilla</label>
      <p className="sv-note">
        El archivo se lee y se completa lo que se pueda del formulario. No se
        guarda el archivo: queda su contenido y el nombre como referencia.
      </p>

      <label className={`sv-upload ${procesando ? 'sv-upload--off' : ''}`}>
        <input
          type="file"
          accept=".pdf,.docx,.doc,.xlsx,.xls,.csv,.txt,.md"
          onChange={subir}
          disabled={!!procesando}
          hidden
        />
        <span className="sv-voice">
          {procesando ? 'Leyendo el archivo…' : '+ Adjuntar archivo'}
        </span>
      </label>

      {procesando && (
        <p className="sv-note" role="status">
          Leyendo <strong>{procesando}</strong>. Se transcribe con IA y después se
          buscan los datos del ensayo, así que puede tardar. No cierres la página.
        </p>
      )}

      {aviso && <p className="sv-warn" role="status">{aviso}</p>}

      {adjuntos.map((a, i) => (
        <div key={`${a.nombre}-${i}`} className="sv-doc">
          <div className="sv-tarea-info">
            <span className="sv-tarea-desc">
              {a.nombre}
              {a.truncado && (
                <span className="sv-badge-warn" title="Se leyó solo una parte del documento">
                  incompleto
                </span>
              )}
            </span>
            <span className="sv-meta">
              {Math.round((a.bytes ?? 0) / 1024)} KB · {a.texto?.length ?? 0} caracteres leídos
            </span>
          </div>
          <button
            type="button"
            className="sv-linkbtn sv-linkbtn--danger"
            onClick={() => setAdjuntos((prev) => prev.filter((_, idx) => idx !== i))}
          >
            Quitar
          </button>
        </div>
      ))}
    </div>
  );
}

// ── Campo dinámico según el template ──────────────────────────────────────

function CampoInput({ campo, valor, evidencia, onChange }) {
  const id = `campo-${campo.id}`;

  // La evidencia es la frase del documento de donde salió el valor precargado.
  // Se muestra para que confirmar sea verificar y no creer — y desaparece
  // apenas la persona edita el campo, porque ya no corresponde.
  const pie = evidencia && (
    <p className="sv-evidencia">
      <span className="sv-evidencia-marca">Del archivo:</span> “{evidencia}”
    </p>
  );

  if (campo.tipo === 'seleccion') {
    return (
      <div className="sv-field">
        <label className="sv-label" htmlFor={id}>{campo.label}</label>
        <select
          id={id}
          className={`sv-input${evidencia ? ' sv-input--propuesto' : ''}`}
          value={valor}
          onChange={(e) => onChange(e.target.value)}
          required={campo.requerido}
        >
          <option value="">—</option>
          {(campo.opciones ?? []).map((o) => <option key={o} value={o}>{o}</option>)}
        </select>
        {pie}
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
          className={`sv-input${evidencia ? ' sv-input--propuesto' : ''}`}
          // `text` con inputMode decimal en vez de type="number": en planta se
          // escribe con coma ("12,5") y type="number" lo rechaza según el locale
          // del teléfono. El backend acepta las dos formas.
          type="text"
          inputMode="decimal"
          value={valor}
          onChange={(e) => onChange(e.target.value)}
          required={campo.requerido}
        />
        {pie}
      </div>
    );
  }

  return (
    <div className="sv-field">
      <label className="sv-label" htmlFor={id}>{campo.label}</label>
      <input
        id={id}
        className={`sv-input${evidencia ? ' sv-input--propuesto' : ''}`}
        type="text"
        value={valor}
        onChange={(e) => onChange(e.target.value)}
        required={campo.requerido}
      />
      {pie}
    </div>
  );
}
