'use client';

import { useState, useEffect } from 'react';

/**
 * Tareas del experimento (RF-03): el supervisor asigna, el operador registra.
 *
 * Sin sprints ni estados intermedios de más: pendiente, en curso, hecha. Una
 * corrida de planta no necesita más ceremonia que eso.
 */

const ESTADOS = [
  { valor: 'pendiente', label: 'Pendiente' },
  { valor: 'en_curso', label: 'En curso' },
  { valor: 'hecha', label: 'Hecha' },
];

export default function Tareas({ experimentoId, tareasIniciales, puedeAsignar }) {
  const [tareas, setTareas] = useState(tareasIniciales ?? []);
  const [operadores, setOperadores] = useState([]);
  const [descripcion, setDescripcion] = useState('');
  const [asignadoA, setAsignadoA] = useState('');
  const [creando, setCreando] = useState(false);
  const [error, setError] = useState(null);

  useEffect(() => {
    if (!puedeAsignar) return;

    fetch('/api/sesuveca/usuarios?rol=operador')
      .then((r) => r.json())
      .then((d) => setOperadores(d.usuarios ?? []))
      .catch(() => { /* sin lista, se puede crear sin asignar */ });
  }, [puedeAsignar]);

  async function crear(e) {
    e.preventDefault();
    if (creando || !descripcion.trim()) return;

    setCreando(true);
    setError(null);

    try {
      const res = await fetch('/api/sesuveca/tareas', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ experimentoId, descripcion, asignadoA: asignadoA || null }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error ?? 'No se pudo crear.');
        return;
      }

      const operador = operadores.find((o) => o.id === asignadoA);
      setTareas((prev) => [
        ...prev,
        { ...data.tarea, asignado_id: asignadoA || null, asignado_nombre: operador?.nombre ?? null },
      ]);
      setDescripcion('');
    } catch {
      setError('No se pudo conectar.');
    } finally {
      setCreando(false);
    }
  }

  async function cambiarEstado(tareaId, estado) {
    // Optimista: el cambio se ve al instante y se revierte si el server rechaza.
    const previo = tareas;
    setTareas((prev) => prev.map((t) => (t.id === tareaId ? { ...t, estado } : t)));

    try {
      const res = await fetch(`/api/sesuveca/tareas/${tareaId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ estado }),
      });
      if (!res.ok) {
        setTareas(previo);
        const data = await res.json();
        setError(data.error ?? 'No se pudo actualizar.');
      }
    } catch {
      setTareas(previo);
      setError('No se pudo conectar.');
    }
  }

  const abiertas = tareas.filter((t) => t.estado !== 'hecha' && t.estado !== 'cancelada');
  const cerradas = tareas.filter((t) => t.estado === 'hecha');

  return (
    <section className="sv-card">
      <div className="sv-proj-head">
        <h2 className="sv-card-title">Tareas</h2>
        <span className="sv-meta">{abiertas.length} abiertas</span>
      </div>

      {error && <p className="sv-error" role="alert">{error}</p>}

      {tareas.length === 0 && <p className="sv-note">Sin tareas todavía.</p>}

      {abiertas.map((t) => (
        <TareaRow key={t.id} tarea={t} onEstado={cambiarEstado} />
      ))}

      {cerradas.length > 0 && (
        <details className="sv-cerradas">
          <summary>{cerradas.length} completada(s)</summary>
          {cerradas.map((t) => <TareaRow key={t.id} tarea={t} onEstado={cambiarEstado} />)}
        </details>
      )}

      {puedeAsignar && (
        <form className="sv-nuevo-exp" onSubmit={crear}>
          <input
            className="sv-input"
            placeholder="Qué hay que hacer"
            value={descripcion}
            onChange={(e) => setDescripcion(e.target.value)}
          />
          <select
            className="sv-input"
            value={asignadoA}
            onChange={(e) => setAsignadoA(e.target.value)}
          >
            <option value="">Sin asignar</option>
            {operadores.map((o) => <option key={o.id} value={o.id}>{o.nombre}</option>)}
          </select>
          <button className="sv-btn sv-btn--small" type="submit" disabled={creando}>
            {creando ? 'Creando…' : 'Agregar tarea'}
          </button>
        </form>
      )}
    </section>
  );
}

function TareaRow({ tarea, onEstado }) {
  return (
    <div className={`sv-tarea-row sv-tarea-row--${tarea.estado}`}>
      <div className="sv-tarea-info">
        <span className="sv-tarea-desc">{tarea.descripcion}</span>
        <span className="sv-meta">
          {tarea.asignado_nombre ?? 'Sin asignar'}
          {tarea.vence_en && ` · vence ${new Date(tarea.vence_en).toLocaleDateString('es')}`}
        </span>
      </div>

      <select
        className="sv-input sv-input--estado"
        value={tarea.estado}
        onChange={(e) => onEstado(tarea.id, e.target.value)}
        aria-label={`Estado de: ${tarea.descripcion}`}
      >
        {ESTADOS.map((e) => <option key={e.valor} value={e.valor}>{e.label}</option>)}
      </select>
    </div>
  );
}
