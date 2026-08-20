'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import TemplateEditor from './TemplateEditor';

/**
 * Pruebas y ejecuciones del experimento.
 *
 * Una prueba es un formato repetible ("Resistencia a compresión"); una ejecución
 * es una corrida concreta con sus condiciones (#3 a 160 bar, #4 a 180 bar).
 *
 * Se cargan las ejecuciones al expandir y no todas de entrada: un experimento
 * largo puede tener decenas y casi nunca se miran todas.
 */

const ESTADOS = [
  { valor: 'en_curso', label: 'En curso' },
  { valor: 'parcial', label: 'Parcial' },
  { valor: 'completa', label: 'Completa' },
  { valor: 'descartada', label: 'Descartada' },
];

const ESTADO_LABEL = Object.fromEntries(ESTADOS.map((e) => [e.valor, e.label]));

const plural = (n, singular, plural_) => `${n} ${n === 1 ? singular : plural_}`;

function haceCuanto(fecha) {
  if (!fecha) return 'sin ejecuciones';

  const horas = Math.floor((Date.now() - new Date(fecha).getTime()) / 3_600_000);
  if (horas < 1) return 'hace minutos';
  if (horas < 24) return `hace ${horas} h`;

  const dias = Math.floor(horas / 24);
  return dias === 1 ? 'ayer' : `hace ${dias} días`;
}

/** "presion_bar" → "presion bar". Las condiciones se tipean a mano, no salen
 *  de un template, así que se muestran lo más legibles posible sin inventar. */
const legible = (clave) => String(clave).replace(/_/g, ' ');

const fechaCorta = (fecha) => new Date(fecha).toLocaleString('es', {
  day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
});

function IconChevron({ className }) {
  return (
    <svg
      className={className}
      width="16"
      height="16"
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      aria-hidden="true"
    >
      <polyline points="6 9 12 15 18 9" />
    </svg>
  );
}

export default function Pruebas({
  experimentoId,
  pruebasIniciales,
  puedeGestionar,
  puedeValidar,
}) {
  const router = useRouter();
  const [pruebas, setPruebas] = useState(pruebasIniciales ?? []);
  const [nombre, setNombre] = useState('');
  const [creando, setCreando] = useState(false);
  const [error, setError] = useState(null);

  async function crear(e) {
    e.preventDefault();
    if (creando || !nombre.trim()) return;

    setCreando(true);
    setError(null);

    try {
      const res = await fetch(`/api/sesuveca/experimentos/${experimentoId}/pruebas`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nombre }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error ?? 'No se pudo crear.');
        return;
      }

      setPruebas((prev) => [...prev, { ...data.prueba, ejecuciones_count: 0 }]);
      setNombre('');
      // CriteriosEditor recibe la lista de pruebas como snapshot del server
      // (para elegir contra qué campo definir un criterio); sin esto, una
      // prueba recién creada acá no aparecía ahí hasta recargar la página.
      router.refresh();
    } catch {
      setError('No se pudo conectar.');
    } finally {
      setCreando(false);
    }
  }

  return (
    <section className="sv-card">
      {error && <p className="sv-error" role="alert">{error}</p>}

      {pruebas.length === 0 && <p className="sv-note">Todavía no hay pruebas.</p>}

      {pruebas.map((p) => (
        <PruebaRow
          key={p.id}
          prueba={p}
          puedeGestionar={puedeGestionar}
          puedeValidar={puedeValidar}
          onError={setError}
        />
      ))}

      {puedeGestionar && (
        <form className="sv-nuevo-exp" onSubmit={crear}>
          <input
            className="sv-input"
            placeholder="Nombre de la prueba (ej. Resistencia a compresión)"
            value={nombre}
            onChange={(e) => setNombre(e.target.value)}
          />
          <button className="sv-btn sv-btn--small" type="submit" disabled={creando}>
            {creando ? 'Creando…' : 'Agregar prueba'}
          </button>
        </form>
      )}
    </section>
  );
}

function PruebaRow({ prueba, puedeGestionar, puedeValidar, onError }) {
  const [abierta, setAbierta] = useState(false);
  const [ejecuciones, setEjecuciones] = useState(null);
  const [template, setTemplate] = useState(null);
  const [cargando, setCargando] = useState(false);

  async function alternar() {
    const proxima = !abierta;
    setAbierta(proxima);

    // Solo la primera apertura pega al servidor; después ya está en memoria.
    if (!proxima || ejecuciones !== null) return;

    setCargando(true);
    try {
      const [ejRes, tplRes] = await Promise.all([
        fetch(`/api/sesuveca/pruebas/${prueba.id}/ejecuciones`),
        fetch(`/api/sesuveca/pruebas/${prueba.id}`),
      ]);
      const [ejData, tplData] = await Promise.all([ejRes.json(), tplRes.json()]);

      setEjecuciones(ejData.ejecuciones ?? []);
      setTemplate(tplData.template ?? { version: 1, campos: [] });
    } catch {
      onError('No se pudieron cargar las ejecuciones.');
      setEjecuciones([]);
    } finally {
      setCargando(false);
    }
  }

  async function nuevaEjecucion() {
    try {
      const res = await fetch(`/api/sesuveca/pruebas/${prueba.id}/ejecuciones`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ condiciones: {} }),
      });
      const data = await res.json();

      if (!res.ok) {
        onError(data.error ?? 'No se pudo crear la ejecución.');
        return;
      }

      setEjecuciones((prev) => [data.ejecucion, ...(prev ?? [])]);
    } catch {
      onError('No se pudo conectar.');
    }
  }

  // Las claves ya usadas en esta prueba se ofrecen como sugerencia al cargar una
  // ejecución nueva. Las condiciones son texto libre, y si cada corrida las
  // nombra distinto ("presion" vs "presion_bar") la comparación entre
  // ejecuciones queda partida en dos columnas que no se cruzan.
  const clavesUsadas = [
    ...new Set((ejecuciones ?? []).flatMap((e) => Object.keys(e.condiciones ?? {}))),
  ];

  return (
    <div className="sv-prueba">
      <button
        type="button"
        className="sv-prueba-head"
        onClick={alternar}
        aria-expanded={abierta}
      >
        <span className="sv-prueba-head-main">
          <IconChevron className={`sv-chevron${abierta ? ' sv-chevron--open' : ''}`} />
          <span className="sv-prueba-nombre">{prueba.nombre}</span>
        </span>
        <span className="sv-meta">
          {plural(Number(prueba.ejecuciones_count), 'ejecución', 'ejecuciones')}
          {' · '}
          {haceCuanto(prueba.ultima_ejecucion)}
        </span>
      </button>

      {abierta && (
        <div className="sv-prueba-body">
          {cargando && <p className="sv-note">Cargando…</p>}

          {ejecuciones?.length === 0 && !cargando && (
            <p className="sv-note">Sin ejecuciones todavía.</p>
          )}

          {ejecuciones?.map((e) => (
            <EjecucionRow
              key={e.id}
              ejecucion={e}
              clavesSugeridas={clavesUsadas}
              campos={template?.campos ?? []}
              puedeGestionar={puedeGestionar}
              puedeValidar={puedeValidar}
              onError={onError}
              onCambio={(actualizada) => setEjecuciones((prev) => (
                prev.map((x) => (x.id === actualizada.id ? { ...x, ...actualizada } : x))
              ))}
            />
          ))}

          {puedeGestionar && (
            <div className="sv-campo-acciones">
              <button type="button" className="sv-linkbtn" onClick={nuevaEjecucion}>
                + Nueva ejecución
              </button>
            </div>
          )}

          {puedeGestionar && template && (
            <TemplateEditor pruebaId={prueba.id} templateInicial={template} />
          )}
        </div>
      )}
    </div>
  );
}

function EjecucionRow({
  ejecucion, clavesSugeridas, campos, puedeGestionar, puedeValidar, onError, onCambio,
}) {
  const [expandida, setExpandida] = useState(false);
  const [detalle, setDetalle] = useState(null);
  const [subtab, setSubtab] = useState('aportes');
  const [nota, setNota] = useState('');

  async function alternar() {
    const proxima = !expandida;
    setExpandida(proxima);
    if (!proxima || detalle !== null) return;

    try {
      const res = await fetch(`/api/sesuveca/ejecuciones/${ejecucion.id}`);
      const data = await res.json();
      setDetalle(data);
    } catch {
      onError('No se pudo cargar el detalle de la ejecución.');
      setDetalle({ criterios: [], registros: [] });
    }
  }

  async function validar() {
    if (!nota.trim()) {
      onError('La validación necesita una nota: qué se concluyó y por qué.');
      return;
    }

    try {
      const res = await fetch(`/api/sesuveca/ejecuciones/${ejecucion.id}/validar`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ nota }),
      });
      const data = await res.json();

      if (!res.ok) {
        onError(data.error ?? 'No se pudo validar.');
        return;
      }

      onCambio({ id: ejecucion.id, ...data.ejecucion });
      setNota('');
      setSubtab('aportes');
    } catch {
      onError('No se pudo conectar.');
    }
  }

  const condiciones = Object.entries(ejecucion.condiciones ?? {});

  // Mientras no se expandió, el contador viene de la lista (registros_count);
  // una vez cargado el detalle, ese es el número real y no se desactualiza.
  const cantidadAportes = detalle?.registros
    ? detalle.registros.length
    : Number(ejecucion.registros_count ?? 0);

  const criteriosTotal = detalle?.criterios?.length ?? 0;
  const criteriosCumplidos = detalle?.criterios?.filter((c) => c.cumple).length ?? 0;

  // Qué tabs existen depende de qué puede hacer esta persona con la
  // ejecución: Editar y Validar no son "contenido para ver", son acciones, y
  // Validar deja de tener sentido una vez que ya está validada.
  const tabs = [
    { id: 'aportes', label: `Aportes (${cantidadAportes})` },
    { id: 'criterios', label: detalle ? `Criterios (${criteriosCumplidos}/${criteriosTotal})` : 'Criterios' },
    ...(puedeGestionar ? [{ id: 'editar', label: 'Editar' }] : []),
    ...(puedeValidar && !ejecucion.validada_en ? [{ id: 'validar', label: 'Validar' }] : []),
  ];

  return (
    <div className="sv-ejecucion">
      <div className="sv-tarea-info">
        <button type="button" className="sv-ejecucion-head" onClick={alternar} aria-expanded={expandida}>
          <IconChevron className={`sv-chevron${expandida ? ' sv-chevron--open' : ''}`} />
          <span className="sv-tarea-desc">
            Ejecución #{ejecucion.numero}
            <span className={`sv-badge sv-badge--${ejecucion.estado}`}>
              {ESTADO_LABEL[ejecucion.estado] ?? ejecucion.estado}
            </span>
          </span>
          <span className="sv-meta">
            {plural(cantidadAportes, 'aporte', 'aportes')}
          </span>
        </button>

        {condiciones.length > 0 ? (
          <span className="sv-valores">
            {condiciones.map(([k, v]) => (
              <span key={k} className="sv-valor">
                <span className="sv-valor-label">{legible(k)}</span> {String(v)}
              </span>
            ))}
          </span>
        ) : (
          <span className="sv-meta">Sin condiciones cargadas</span>
        )}

        {ejecucion.resumen && <span className="sv-meta">{ejecucion.resumen}</span>}

        {/* La nota de validación es dato ingresado por el supervisor, no texto
            generado: se muestra tal cual la escribió. */}
        {ejecucion.validada_en && (
          <span className="sv-meta">
            Validada por {ejecucion.validada_por_nombre} — {ejecucion.validacion_nota}
          </span>
        )}

        {expandida && (
          <>
            <div className="sv-subtabs" role="tablist">
              {tabs.map((t) => (
                <button
                  key={t.id}
                  type="button"
                  role="tab"
                  aria-selected={subtab === t.id}
                  className={`sv-subtab${subtab === t.id ? ' sv-subtab--activo' : ''}`}
                  onClick={() => setSubtab(t.id)}
                >
                  {t.label}
                </button>
              ))}
            </div>

            <div role="tabpanel">
              {subtab === 'aportes' && (
                <PanelAportes registros={detalle?.registros} campos={campos} cargando={!detalle} />
              )}

              {subtab === 'criterios' && (
                <PanelCriterios criterios={detalle?.criterios} cargando={!detalle} />
              )}

              {subtab === 'editar' && puedeGestionar && (
                <EditorEjecucion
                  ejecucion={ejecucion}
                  clavesSugeridas={clavesSugeridas}
                  onError={onError}
                  onListo={(actualizada) => { onCambio(actualizada); setSubtab('aportes'); }}
                  onCancelar={() => setSubtab('aportes')}
                />
              )}

              {subtab === 'validar' && puedeValidar && !ejecucion.validada_en && (
                <div className="sv-nuevo-exp">
                  <input
                    className="sv-input"
                    placeholder="Qué se concluyó y por qué"
                    value={nota}
                    onChange={(e) => setNota(e.target.value)}
                  />
                  <button type="button" className="sv-btn sv-btn--small" onClick={validar}>
                    Guardar validación
                  </button>
                </div>
              )}
            </div>
          </>
        )}
      </div>
    </div>
  );
}

/** Los aportes cargados en esta ejecución. */
function PanelAportes({ registros, campos, cargando }) {
  if (cargando) return <p className="sv-note">Cargando…</p>;

  const lista = registros ?? [];
  const porId = new Map((campos ?? []).map((c) => [c.id, c]));

  if (lista.length === 0) {
    return <p className="sv-note">Sin aportes cargados en esta ejecución.</p>;
  }

  return (
    <ul className="sv-recientes">
      {lista.map((r) => (
        <li key={r.id} className="sv-aporte">
          <span className="sv-reciente-hora">{fechaCorta(r.registrado_en)}</span>
          <span className="sv-reciente-exp">{r.operador_nombre}</span>
          {r.tipo && (
            <span className={`sv-badge sv-badge--${r.tipo}`}>{r.tipo}</span>
          )}

          {Object.keys(r.valores ?? {}).length > 0 && (
            <span className="sv-valores">
              {Object.entries(r.valores).map(([k, v]) => {
                const campo = porId.get(k);
                return (
                  <span key={k} className="sv-valor">
                    <span className="sv-valor-label">{campo?.label ?? legible(k)}</span>
                    {' '}{String(v)}{campo?.unidad ? ` ${campo.unidad}` : ''}
                  </span>
                );
              })}
            </span>
          )}

          {r.nota && <span className="sv-reciente-nota">{r.nota}</span>}

          {Number(r.adjuntos_count) > 0 && (
            <span className="sv-meta">
              {plural(Number(r.adjuntos_count), 'adjunto', 'adjuntos')}
              {Number(r.adjuntos_pendientes) > 0 && (
                <>
                  {' · '}
                  <span className="sv-badge sv-badge--parcial">
                    {plural(Number(r.adjuntos_pendientes), 'pendiente', 'pendientes')} de revisión
                  </span>
                </>
              )}
            </span>
          )}
        </li>
      ))}
    </ul>
  );
}

/**
 * Qué criterios de éxito cumple esta corrida.
 *
 * Viene CALCULADO del servidor, no interpretado: es lo que permite decir "la
 * ejecución #4 cumple el criterio" sin pasar por el modelo.
 */
function PanelCriterios({ criterios, cargando }) {
  if (cargando) return <p className="sv-note">Cargando…</p>;

  const lista = criterios ?? [];

  if (lista.length === 0) {
    return (
      <p className="sv-note">
        Ningún criterio de éxito se puede evaluar todavía sobre esta corrida.
      </p>
    );
  }

  return (
    <ul className="sv-recientes">
      {lista.map((c) => (
        <li key={c.criterio_id} className="sv-reciente">
          <span className={`sv-badge sv-badge--${c.cumple ? 'completa' : 'parcial'}`}>
            {c.cumple ? 'Cumple' : 'No cumple'}
          </span>
          <span className="sv-reciente-exp">{c.descripcion}</span>
          {c.valor !== null && <span className="sv-meta">valor {c.valor}</span>}
        </li>
      ))}
    </ul>
  );
}

/**
 * Edición de una ejecución: condiciones, estado y resumen.
 *
 * Las condiciones son las variables independientes de la corrida —lo que se
 * cambió a propósito para ver qué pasa— así que sin poder cargarlas no se puede
 * distinguir la #3 a 160 bar de la #4 a 180, que es todo el punto.
 */
function EditorEjecucion({ ejecucion, clavesSugeridas, onError, onListo, onCancelar }) {
  const [pares, setPares] = useState(() => {
    const entradas = Object.entries(ejecucion.condiciones ?? {});
    return entradas.length ? entradas.map(([k, v]) => ({ k, v: String(v) })) : [{ k: '', v: '' }];
  });
  const [estado, setEstado] = useState(ejecucion.estado);
  const [resumen, setResumen] = useState(ejecucion.resumen ?? '');
  const [guardando, setGuardando] = useState(false);

  function actualizar(i, cambios) {
    setPares((prev) => prev.map((p, idx) => (idx === i ? { ...p, ...cambios } : p)));
  }

  async function guardar() {
    setGuardando(true);

    // Los valores numéricos se guardan como número y no como texto: la
    // comparativa entre ejecuciones los promedia, y "160" como string no
    // promedia. Se acepta coma decimal como en el resto de la app.
    const condiciones = {};
    for (const { k, v } of pares) {
      const clave = k.trim().toLowerCase().replace(/[^a-z0-9]+/g, '_').replace(/^_+|_+$/g, '');
      if (!clave || v.trim() === '') continue;

      const num = Number(v.replace(',', '.'));
      condiciones[clave] = Number.isFinite(num) ? num : v.trim();
    }

    try {
      const res = await fetch(`/api/sesuveca/ejecuciones/${ejecucion.id}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ condiciones, estado, resumen }),
      });
      const data = await res.json();

      if (!res.ok) {
        onError(data.error ?? 'No se pudo guardar.');
        return;
      }

      onListo({ id: ejecucion.id, ...data.ejecucion });
    } catch {
      onError('No se pudo conectar.');
    } finally {
      setGuardando(false);
    }
  }

  return (
    <div className="sv-editor-ejecucion">
      <p className="sv-label">Condiciones de la corrida</p>

      <datalist id={`claves-${ejecucion.id}`}>
        {clavesSugeridas.map((c) => <option key={c} value={c} />)}
      </datalist>

      {pares.map((p, i) => (
        <div key={i} className="sv-par">
          <input
            className="sv-input"
            list={`claves-${ejecucion.id}`}
            placeholder="qué se varió (ej. presion_bar)"
            value={p.k}
            onChange={(e) => actualizar(i, { k: e.target.value })}
          />
          <input
            className="sv-input"
            placeholder="valor"
            value={p.v}
            onChange={(e) => actualizar(i, { v: e.target.value })}
          />
          <button
            type="button"
            className="sv-linkbtn sv-linkbtn--danger"
            onClick={() => setPares((prev) => prev.filter((_, idx) => idx !== i))}
            aria-label="Quitar condición"
          >
            ✕
          </button>
        </div>
      ))}

      <button
        type="button"
        className="sv-linkbtn"
        onClick={() => setPares((prev) => [...prev, { k: '', v: '' }])}
      >
        + Agregar condición
      </button>

      <div className="sv-field">
        <label className="sv-label" htmlFor={`estado-${ejecucion.id}`}>Estado</label>
        <select
          id={`estado-${ejecucion.id}`}
          className="sv-input"
          value={estado}
          onChange={(e) => setEstado(e.target.value)}
        >
          {ESTADOS.map((e) => <option key={e.valor} value={e.valor}>{e.label}</option>)}
        </select>
      </div>

      <div className="sv-field">
        <label className="sv-label" htmlFor={`resumen-${ejecucion.id}`}>
          Resultado, en una línea
        </label>
        <input
          id={`resumen-${ejecucion.id}`}
          className="sv-input"
          placeholder="Ej. Humedad 12 %, 180 bar → 47.2 kgf, sin fisuras"
          value={resumen}
          onChange={(e) => setResumen(e.target.value)}
        />
      </div>

      <div className="sv-campo-acciones">
        <button
          type="button"
          className="sv-btn sv-btn--small"
          onClick={guardar}
          disabled={guardando}
        >
          {guardando ? 'Guardando…' : 'Guardar'}
        </button>
        <button type="button" className="sv-linkbtn" onClick={onCancelar}>
          Cancelar
        </button>
      </div>
    </div>
  );
}
