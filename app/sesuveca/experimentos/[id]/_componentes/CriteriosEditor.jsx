'use client';

import { useState } from 'react';

/**
 * ABM de criterios de éxito.
 *
 * Vive junto a las pruebas y no en el Resumen porque para definir un criterio
 * hay que elegir una prueba y uno de SUS campos numéricos — que es justo lo que
 * esta pantalla ya tiene cargado.
 *
 * Un criterio puede ser evaluable ({campo, operador, umbral} → se calcula en
 * SQL) o descriptivo (solo texto). Los descriptivos no se dan por cumplidos
 * nunca: se listan para que alguien los mire. Suponer que se cumplen sería
 * inventar un resultado, que es exactamente lo que el sistema evita.
 */

const OPERADORES = [
  { valor: '>=', label: 'al menos (≥)' },
  { valor: '<=', label: 'como máximo (≤)' },
  { valor: '>', label: 'mayor que (>)' },
  { valor: '<', label: 'menor que (<)' },
  { valor: '=', label: 'igual a (=)' },
  { valor: 'entre', label: 'entre' },
];

export default function CriteriosEditor({ experimentoId, criteriosIniciales, pruebas, puedeGestionar }) {
  const [criterios, setCriterios] = useState(criteriosIniciales?.detalle ?? []);
  const [abierto, setAbierto] = useState(false);
  const [error, setError] = useState(null);

  const [descripcion, setDescripcion] = useState('');
  const [pruebaId, setPruebaId] = useState('');
  const [campo, setCampo] = useState('');
  const [operador, setOperador] = useState('>=');
  const [umbral, setUmbral] = useState('');
  const [umbralMax, setUmbralMax] = useState('');
  const [guardando, setGuardando] = useState(false);

  // Solo campos numéricos: un criterio sobre texto no se puede comparar contra
  // un umbral.
  const camposDisponibles = pruebas.find((p) => p.pruebaId === pruebaId)?.campos
    .filter((c) => c.tipo === 'numero') ?? [];

  async function crear(e) {
    e.preventDefault();
    if (guardando || !descripcion.trim()) return;

    setGuardando(true);
    setError(null);

    try {
      const res = await fetch(`/api/sesuveca/experimentos/${experimentoId}/criterios`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          descripcion,
          pruebaId: pruebaId || null,
          campo: campo || null,
          operador: campo ? operador : null,
          umbral: campo ? umbral : null,
          umbralMax: campo && operador === 'entre' ? umbralMax : null,
        }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error ?? 'No se pudo crear el criterio.');
        return;
      }

      // Se agrega sin cumplimiento: recién se sabe cuando se recarga la página
      // y el servidor lo evalúa. Mostrarlo como "no cumple" sería mentir.
      setCriterios((prev) => [...prev, {
        ...data.criterio,
        evaluable: Boolean(data.criterio.campo),
        cumplido: null,
        mediciones: 0,
        medicionesOk: 0,
        pruebaNombre: pruebas.find((p) => p.pruebaId === pruebaId)?.pruebaNombre ?? null,
      }]);

      setDescripcion('');
      setCampo('');
      setUmbral('');
      setUmbralMax('');
    } catch {
      setError('No se pudo conectar.');
    } finally {
      setGuardando(false);
    }
  }

  async function borrar(id) {
    const previo = criterios;
    setCriterios((prev) => prev.filter((c) => c.id !== id));

    try {
      const res = await fetch(`/api/sesuveca/criterios/${id}`, { method: 'DELETE' });
      if (!res.ok) {
        setCriterios(previo);
        setError('No se pudo borrar el criterio.');
      }
    } catch {
      setCriterios(previo);
      setError('No se pudo conectar.');
    }
  }

  const evaluables = criterios.filter((c) => c.evaluable);
  const cumplidos = evaluables.filter((c) => c.cumplido === true).length;

  return (
    <section className="sv-card">
      <div className="sv-proj-head">
        <h3 className="sv-card-title">Criterios de éxito</h3>
        <span className="sv-meta">
          {evaluables.length > 0
            ? `${cumplidos} de ${evaluables.length} criterios`
            : 'ninguno evaluable'}
        </span>
      </div>

      <p className="sv-note">
        Definen cuándo el experimento se considera logrado. Los que tienen campo
        y umbral se calculan solos sobre los aportes; el resto queda para mirar
        a mano.
      </p>

      {error && <p className="sv-error" role="alert">{error}</p>}

      {criterios.length === 0 && (
        <p className="sv-note">
          Todavía no hay criterios. Sin ellos no se puede decir si el experimento
          va bien: no hay contra qué comparar.
        </p>
      )}

      {criterios.map((c) => (
        <div key={c.id} className="sv-doc">
          <div className="sv-tarea-info">
            <span className="sv-tarea-desc">{c.descripcion}</span>
            <span className="sv-meta">
              {c.evaluable
                ? `${c.pruebaNombre ? `${c.pruebaNombre} · ` : ''}${c.campo} ${c.operador} ${c.umbral}`
                  + `${c.operador === 'entre' ? ` y ${c.umbralMax}` : ''}`
                : 'sin umbral — se revisa a mano'}
            </span>
          </div>

          {puedeGestionar && (
            <button
              type="button"
              className="sv-linkbtn sv-linkbtn--danger"
              onClick={() => borrar(c.id)}
            >
              Borrar
            </button>
          )}
        </div>
      ))}

      {puedeGestionar && (
        abierto ? (
          <form className="sv-editor-ejecucion" onSubmit={crear}>
            <div className="sv-field">
              <label className="sv-label" htmlFor="crit-desc">El criterio, en palabras</label>
              <input
                id="crit-desc"
                className="sv-input"
                placeholder="Ej. Resistencia de al menos 45 kgf"
                value={descripcion}
                onChange={(e) => setDescripcion(e.target.value)}
                required
              />
            </div>

            <div className="sv-field">
              <label className="sv-label" htmlFor="crit-prueba">Prueba</label>
              <select
                id="crit-prueba"
                className="sv-input"
                value={pruebaId}
                onChange={(e) => { setPruebaId(e.target.value); setCampo(''); }}
              >
                <option value="">Ninguna — no se calcula solo</option>
                {pruebas.map((p) => (
                  <option key={p.pruebaId} value={p.pruebaId}>{p.pruebaNombre}</option>
                ))}
              </select>
            </div>

            {pruebaId && (
              <div className="sv-field">
                <label className="sv-label" htmlFor="crit-campo">Campo a medir</label>
                <select
                  id="crit-campo"
                  className="sv-input"
                  value={campo}
                  onChange={(e) => setCampo(e.target.value)}
                >
                  <option value="">Ninguno — se revisa a mano</option>
                  {camposDisponibles.map((c) => (
                    <option key={c.id} value={c.id}>
                      {c.label}{c.unidad ? ` (${c.unidad})` : ''}
                    </option>
                  ))}
                </select>
                {camposDisponibles.length === 0 && (
                  <p className="sv-note">
                    Esta prueba no tiene campos numéricos. Definilos primero en su
                    formulario.
                  </p>
                )}
              </div>
            )}

            {campo && (
              <div className="sv-par">
                <select
                  className="sv-input"
                  value={operador}
                  onChange={(e) => setOperador(e.target.value)}
                  aria-label="Comparación"
                >
                  {OPERADORES.map((o) => (
                    <option key={o.valor} value={o.valor}>{o.label}</option>
                  ))}
                </select>
                <input
                  className="sv-input"
                  type="text"
                  inputMode="decimal"
                  placeholder="umbral"
                  value={umbral}
                  onChange={(e) => setUmbral(e.target.value)}
                  required
                />
                {operador === 'entre' && (
                  <input
                    className="sv-input"
                    type="text"
                    inputMode="decimal"
                    placeholder="máximo"
                    value={umbralMax}
                    onChange={(e) => setUmbralMax(e.target.value)}
                    required
                  />
                )}
              </div>
            )}

            <div className="sv-campo-acciones">
              <button className="sv-btn sv-btn--small" type="submit" disabled={guardando}>
                {guardando ? 'Guardando…' : 'Agregar criterio'}
              </button>
              <button type="button" className="sv-linkbtn" onClick={() => setAbierto(false)}>
                Cancelar
              </button>
            </div>
          </form>
        ) : (
          <button type="button" className="sv-linkbtn" onClick={() => setAbierto(true)}>
            + Agregar criterio
          </button>
        )
      )}
    </section>
  );
}
