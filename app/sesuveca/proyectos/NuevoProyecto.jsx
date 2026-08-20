'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

const ESTADOS = [
  { valor: 'activo', label: 'Activo' },
  { valor: 'pausado', label: 'Pausado' },
  { valor: 'cerrado', label: 'Cerrado' },
];

const VACIO = { nombre: '', descripcion: '', estado: 'activo' };

/**
 * Alta de proyecto: modal con dos pasos — datos del proyecto y, opcional,
 * sus primeros experimentos. Solo la ve gestión.
 *
 * Los experimentos del paso 2 no tienen endpoint propio: una vez creado el
 * proyecto se postean con el mismo POST /api/sesuveca/experimentos que usa
 * "+ Nuevo experimento". Si alguno falla el proyecto queda igual creado —
 * no tiene sentido perderlo por un experimento que no cargó.
 */
export default function NuevoProyecto() {
  const router = useRouter();
  const [abierto, setAbierto] = useState(false);
  const [paso, setPaso] = useState(1);
  const [datos, setDatos] = useState(VACIO);
  const [experimentos, setExperimentos] = useState([]);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);
  const [aviso, setAviso] = useState(null);
  // Una vez que el POST del proyecto respondió OK, ya no se puede volver a
  // tocar "Crear proyecto": reenviaría el mismo nombre y crearía un duplicado.
  // Con algo para avisar (fallo parcial o estado no activo) se corta acá, con
  // un solo botón de cierre, en vez de dejar el form armado como si nada.
  const [terminado, setTerminado] = useState(false);

  function cerrar() {
    setAbierto(false);
    setPaso(1);
    setDatos(VACIO);
    setExperimentos([]);
    setError(null);
    setAviso(null);
  }

  function agregarExperimento() {
    setExperimentos((prev) => [...prev, { nombre: '', descripcion: '' }]);
  }

  function actualizarExperimento(i, cambios) {
    setExperimentos((prev) => prev.map((e, idx) => (idx === i ? { ...e, ...cambios } : e)));
  }

  function quitarExperimento(i) {
    setExperimentos((prev) => prev.filter((_, idx) => idx !== i));
  }

  async function crear() {
    if (guardando) return;
    setGuardando(true);
    setError(null);
    setAviso(null);
    setTerminado(false);

    try {
      const res = await fetch('/api/sesuveca/proyectos', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(datos),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error ?? 'No se pudo crear el proyecto.');
        setGuardando(false);
        return;
      }

      const proyectoId = data.proyecto.id;
      const filas = experimentos.filter((e) => e.nombre.trim());
      let algunFallo = false;

      if (filas.length) {
        // Por fila y no en bloque: si una tira una excepción de red, no tiene
        // que tumbar el resto ni ocultar que el proyecto ya quedó creado.
        const resultados = await Promise.all(filas.map((e) => (
          fetch('/api/sesuveca/experimentos', {
            method: 'POST',
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ proyectoId, nombre: e.nombre, descripcion: e.descripcion }),
          }).then((r) => r.ok).catch(() => false)
        )));

        algunFallo = resultados.some((ok) => !ok);
      }

      router.refresh();
      setGuardando(false);

      // El proyecto ya está creado; un experimento que falló se avisa pero no
      // bloquea el alta — se puede volver a cargar desde "+ Nuevo experimento"
      // en la tarjeta del proyecto. Pero si se avisa algo, el modal se queda
      // abierto: cerrarlo solo borraría el aviso sin que nadie llegue a leerlo.
      if (algunFallo) {
        setError('El proyecto se creó, pero algún experimento no se pudo cargar.');
        setTerminado(true);
        return;
      }

      // La lista de /sesuveca/proyectos solo muestra estado activo: crear en
      // pausado o cerrado deja el proyecto invisible ahí, y sin este aviso
      // parecería que la creación no hizo nada.
      if (datos.estado !== 'activo') {
        setAviso(
          `Proyecto creado como "${datos.estado}". No va a aparecer en esta lista, que `
          + 'solo muestra proyectos activos.',
        );
        setTerminado(true);
        return;
      }

      cerrar();
    } catch {
      setError('No se pudo conectar.');
      setGuardando(false);
    }
  }

  if (!abierto) {
    return (
      <button type="button" className="sv-linkbtn" onClick={() => setAbierto(true)}>
        + Nuevo proyecto
      </button>
    );
  }

  return (
    <div className="sv-modal-backdrop" onClick={(e) => e.target === e.currentTarget && cerrar()}>
      <div className="sv-modal">
        <div className="sv-modal-header">
          <span className="sv-modal-title">Nuevo proyecto</span>
          <button type="button" className="sv-modal-close" onClick={cerrar} aria-label="Cerrar">
            ×
          </button>
        </div>

        {!terminado && (
          <div className="sv-stepper">
            <div className={`sv-stepper-item${paso === 1 ? ' sv-stepper-item--activo' : ''}`}>
              <span className="sv-stepper-circle">1</span>
              <span className="sv-stepper-label">Datos</span>
            </div>
            <span className="sv-stepper-line" />
            <div className={`sv-stepper-item${paso === 2 ? ' sv-stepper-item--activo' : ''}`}>
              <span className="sv-stepper-circle">2</span>
              <span className="sv-stepper-label">Experimentos</span>
            </div>
          </div>
        )}

        <div className="sv-modal-body">
          {error && <p className="sv-error" role="alert">{error}</p>}
          {aviso && <p className="sv-warn" role="status">{aviso}</p>}

          {terminado && (
            <p className="sv-note">El proyecto "{datos.nombre}" ya está creado.</p>
          )}

          {!terminado && paso === 1 && (
            <>
              <div className="sv-field">
                <label className="sv-label" htmlFor="np-nombre">Nombre</label>
                <input
                  id="np-nombre"
                  className="sv-input"
                  value={datos.nombre}
                  onChange={(e) => setDatos((d) => ({ ...d, nombre: e.target.value }))}
                  autoFocus
                />
              </div>

              <div className="sv-field">
                <label className="sv-label" htmlFor="np-descripcion">Descripción (opcional)</label>
                <textarea
                  id="np-descripcion"
                  className="sv-input sv-textarea"
                  value={datos.descripcion}
                  onChange={(e) => setDatos((d) => ({ ...d, descripcion: e.target.value }))}
                  rows={4}
                />
              </div>

              <div className="sv-field">
                <label className="sv-label" htmlFor="np-estado">Estado</label>
                <select
                  id="np-estado"
                  className="sv-input"
                  value={datos.estado}
                  onChange={(e) => setDatos((d) => ({ ...d, estado: e.target.value }))}
                >
                  {ESTADOS.map((e) => <option key={e.valor} value={e.valor}>{e.label}</option>)}
                </select>
              </div>
            </>
          )}

          {!terminado && paso === 2 && (
            <>
              <p className="sv-note">
                Opcional. Se pueden agregar después desde la tarjeta del proyecto.
              </p>

              {experimentos.map((exp, i) => (
                <div key={i} className="sv-par">
                  <input
                    className="sv-input"
                    placeholder="Nombre del experimento"
                    value={exp.nombre}
                    onChange={(e) => actualizarExperimento(i, { nombre: e.target.value })}
                  />
                  <input
                    className="sv-input"
                    placeholder="Descripción (opcional)"
                    value={exp.descripcion}
                    onChange={(e) => actualizarExperimento(i, { descripcion: e.target.value })}
                  />
                  <button
                    type="button"
                    className="sv-linkbtn sv-linkbtn--danger"
                    onClick={() => quitarExperimento(i)}
                    aria-label="Quitar experimento"
                  >
                    ✕
                  </button>
                </div>
              ))}

              <button type="button" className="sv-linkbtn" onClick={agregarExperimento}>
                + Agregar experimento
              </button>
            </>
          )}
        </div>

        <div className="sv-modal-footer">
          {terminado && (
            <button type="button" className="sv-btn sv-btn--small" onClick={cerrar}>
              Cerrar
            </button>
          )}

          {!terminado && paso === 1 && (
            <>
              <button type="button" className="sv-linkbtn" onClick={cerrar}>Cancelar</button>
              <button
                type="button"
                className="sv-btn sv-btn--small"
                disabled={!datos.nombre.trim()}
                onClick={() => setPaso(2)}
              >
                Siguiente →
              </button>
            </>
          )}

          {!terminado && paso === 2 && (
            <>
              <button type="button" className="sv-linkbtn" onClick={() => setPaso(1)}>← Atrás</button>
              <button
                type="button"
                className="sv-btn sv-btn--small"
                disabled={guardando}
                onClick={crear}
              >
                {guardando ? 'Creando…' : 'Crear proyecto'}
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
}
