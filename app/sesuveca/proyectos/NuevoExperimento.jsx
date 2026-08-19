'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

/** Alta de experimento desde la tarjeta del proyecto. Solo la ve el supervisor. */

export default function NuevoExperimento({ proyectoId }) {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [nombre, setNombre] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);

  async function onSubmit(e) {
    e.preventDefault();
    if (guardando) return;

    setGuardando(true);
    setError(null);

    try {
      const res = await fetch('/api/sesuveca/experimentos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ proyectoId, nombre, descripcion }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error ?? 'No se pudo crear.');
        setGuardando(false);
        return;
      }

      setNombre('');
      setDescripcion('');
      setAbierto(false);
      // La lista es un server component: refresh la vuelve a pedir al servidor.
      router.refresh();
    } catch {
      setError('No se pudo conectar.');
    } finally {
      setGuardando(false);
    }
  }

  if (!abierto) {
    return (
      <button type="button" className="sv-linkbtn" onClick={() => setAbierto(true)}>
        + Nuevo experimento
      </button>
    );
  }

  return (
    <form className="sv-nuevo-exp" onSubmit={onSubmit}>
      {error && <p className="sv-error" role="alert">{error}</p>}

      <input
        className="sv-input"
        placeholder="Nombre del experimento"
        value={nombre}
        onChange={(e) => setNombre(e.target.value)}
        required
        autoFocus
      />
      <input
        className="sv-input"
        placeholder="Descripción (opcional)"
        value={descripcion}
        onChange={(e) => setDescripcion(e.target.value)}
      />

      <div className="sv-campo-acciones">
        <button className="sv-btn sv-btn--small" type="submit" disabled={guardando}>
          {guardando ? 'Creando…' : 'Crear'}
        </button>
        <button type="button" className="sv-linkbtn" onClick={() => setAbierto(false)}>
          Cancelar
        </button>
      </div>
    </form>
  );
}
