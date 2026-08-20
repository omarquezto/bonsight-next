'use client';

import { useState } from 'react';

/**
 * "Necesita tu atención" — la cola accionable del supervisor.
 *
 * Cada ítem se resuelve de una de tres formas: revisado, ignorado, o pedido a
 * quien tiene el dato. Sin persistir esa decisión, el mismo desvío reaparece
 * para siempre y la cola se vuelve ruido que se deja de leer.
 *
 * Lo que sale de la estadística se presenta como SOSPECHA. El z-score supone
 * una distribución que las mediciones de planta no tienen por qué cumplir: un
 * valor atípico puede ser perfectamente correcto, y quien conoce el proceso es
 * el que decide.
 */

export default function ColaAtencion({ experimentoId, cola, operadores, puedeResolver }) {
  const [items, setItems] = useState(cola.items ?? []);
  const [error, setError] = useState(null);

  async function resolver(clave, estado) {
    const previo = items;
    setItems((prev) => prev.filter((i) => i.clave !== clave));

    try {
      const res = await fetch(`/api/sesuveca/experimentos/${experimentoId}/atencion`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ clave, estado }),
      });
      if (!res.ok) {
        setItems(previo);
        setError('No se pudo guardar la decisión.');
      }
    } catch {
      setItems(previo);
      setError('No se pudo conectar.');
    }
  }

  async function pedir(item) {
    const operador = operadores.find((o) => o.nombre === item.pedibleA);
    const previo = items;
    setItems((prev) => prev.filter((i) => i.clave !== item.clave));

    try {
      const res = await fetch(`/api/sesuveca/experimentos/${experimentoId}/atencion`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          clave: item.clave,
          estado: 'pedido',
          asignadoA: operador?.id ?? null,
          descripcion: item.titulo,
        }),
      });
      if (!res.ok) {
        const data = await res.json();
        setItems(previo);
        setError(data.error ?? 'No se pudo crear la tarea.');
      }
    } catch {
      setItems(previo);
      setError('No se pudo conectar.');
    }
  }

  if (!items.length) {
    return (
      <section className="sv-card">
        <h3 className="sv-card-title">Necesita tu atención</h3>
        <p className="sv-note">
          Nada pendiente. Si aparece un desvío o falta un dato requerido, se
          muestra acá.
        </p>
      </section>
    );
  }

  return (
    <section className="sv-card sv-card--alerta">
      <div className="sv-proj-head">
        <h3 className="sv-card-title">Necesita tu atención</h3>
        <span className="sv-meta">{items.length}</span>
      </div>

      {error && <p className="sv-error" role="alert">{error}</p>}

      {items.map((i) => (
        <div key={i.clave} className="sv-atencion">
          <div className="sv-tarea-info">
            <span className="sv-tarea-desc">{i.titulo}</span>

            {/* Lo que sale de la estadística va marcado: es lo mismo que se le
                dice al modelo, y por el mismo motivo. */}
            {i.esSospecha ? (
              <span className="sv-sospecha">
                <span className="sv-sospecha-marca">Conviene revisar:</span> {i.detalle}
              </span>
            ) : (
              <span className="sv-meta">{i.detalle}</span>
            )}
          </div>

          {puedeResolver && (
            <div className="sv-campo-acciones">
              {i.pedibleA && (
                <button type="button" className="sv-btn sv-btn--small" onClick={() => pedir(i)}>
                  Pedir a {i.pedibleA.split(' ')[0]}
                </button>
              )}
              <button
                type="button"
                className="sv-linkbtn"
                onClick={() => resolver(i.clave, 'revisado')}
              >
                Marcar como revisado
              </button>
              <button
                type="button"
                className="sv-linkbtn"
                onClick={() => resolver(i.clave, 'ignorado')}
              >
                Ignorar
              </button>
            </div>
          )}
        </div>
      ))}

      {cola.resueltos > 0 && (
        <p className="sv-note">
          {cola.resueltos} ya {cola.resueltos === 1 ? 'resuelto' : 'resueltos'} — no
          vuelven a aparecer.
        </p>
      )}

      <p className="sv-disclaimer">{cola.metodo?.advertencia}</p>
    </section>
  );
}
