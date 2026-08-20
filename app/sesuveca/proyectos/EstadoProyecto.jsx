'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

const ESTADOS = [
  { valor: 'activo', label: 'Activo' },
  { valor: 'pausado', label: 'Pausado' },
  { valor: 'cerrado', label: 'Cerrado' },
];

/** Select inline para cambiar el estado de un proyecto. Solo lo ve gestión. */
export default function EstadoProyecto({ proyectoId, estadoInicial }) {
  const router = useRouter();
  const [estado, setEstado] = useState(estadoInicial);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);

  async function cambiar(nuevoEstado) {
    if (nuevoEstado === estado || guardando) return;

    const previo = estado;
    setEstado(nuevoEstado);
    setGuardando(true);
    setError(null);

    try {
      const res = await fetch(`/api/sesuveca/proyectos/${proyectoId}`, {
        method: 'PATCH',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ estado: nuevoEstado }),
      });

      if (!res.ok) {
        const data = await res.json();
        setEstado(previo);
        setError(data.error ?? 'No se pudo cambiar el estado.');
        return;
      }

      // La lista filtra por estado en algunos casos (activo por defecto para
      // quien no gestiona proyectos): refrescar para que se acomode sola.
      router.refresh();
    } catch {
      setEstado(previo);
      setError('No se pudo conectar.');
    } finally {
      setGuardando(false);
    }
  }

  return (
    <span className="sv-estado-proyecto">
      <select
        className={`sv-select-estado sv-select-estado--${estado}`}
        value={estado}
        disabled={guardando}
        onChange={(e) => cambiar(e.target.value)}
        aria-label="Estado del proyecto"
      >
        {ESTADOS.map((e) => <option key={e.valor} value={e.valor}>{e.label}</option>)}
      </select>
      {error && <span className="sv-error" role="alert">{error}</span>}
    </span>
  );
}
