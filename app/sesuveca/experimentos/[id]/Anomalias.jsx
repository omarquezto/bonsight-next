'use client';

import { useState, useEffect } from 'react';

/**
 * Desvíos detectados (RF-12).
 *
 * Se presenta como "para revisar" y no como problema: el z-score supone
 * distribución normal y las mediciones de planta no tienen por qué cumplirla.
 * Un valor atípico puede ser perfectamente correcto — quien conoce el proceso
 * es el que decide, no la estadística.
 */

export default function Anomalias({ experimentoId }) {
  const [datos, setDatos] = useState(null);
  const [cargando, setCargando] = useState(true);

  useEffect(() => {
    let cancelado = false;

    fetch(`/api/sesuveca/experimentos/${experimentoId}/anomalias`)
      .then((r) => r.json())
      .then((d) => { if (!cancelado) setDatos(d); })
      .catch(() => { /* silencioso: es informacion complementaria, no crítica */ })
      .finally(() => { if (!cancelado) setCargando(false); });

    return () => { cancelado = true; };
  }, [experimentoId]);

  if (cargando || !datos) return null;

  const desvios = datos.desvios ?? [];
  const silencio = datos.silencio ?? [];

  // Sin nada que mostrar, la sección no ocupa espacio. Un "todo normal" vacío
  // en cada pantalla se vuelve ruido que se deja de leer.
  if (!desvios.length && !silencio.length) return null;

  return (
    <section className="sv-card sv-card--alerta">
      <h2 className="sv-card-title">Para revisar</h2>

      {silencio.map((s) => (
        <div key={s.experimentoId} className="sv-anomalia">
          <span className="sv-anomalia-txt">
            Sin registros hace {s.horasSilencio} h.
          </span>
          <span className="sv-meta">
            Último: {new Date(s.ultimoRegistro).toLocaleString('es', {
              day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
            })}
          </span>
        </div>
      ))}

      {desvios.map((d) => (
        <div key={`${d.registroId}-${d.campo}`} className="sv-anomalia">
          <span className="sv-anomalia-txt">
            <strong>{d.label}</strong>: {d.valor}{d.unidad ? ` ${d.unidad}` : ''}
            {' — habitual '}
            {d.media}{d.unidad ? ` ${d.unidad}` : ''} ± {d.desvio}
          </span>
          <span className="sv-meta">
            {d.operador} · {new Date(d.registradoEn).toLocaleString('es', {
              day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
            })}
            {' · '}sobre {d.muestraBase} registros previos
          </span>
        </div>
      ))}

      <p className="sv-disclaimer">
        Calculado comparando con la historia de este experimento. Un valor marcado
        puede ser correcto: sirve para mirarlo, no para concluir.
      </p>
    </section>
  );
}
