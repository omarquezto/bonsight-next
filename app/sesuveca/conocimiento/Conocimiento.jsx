'use client';

import { useState } from 'react';

/**
 * Documentos y aprendizajes.
 *
 * Los documentos alimentan el digest que se le inyecta al asistente; los
 * aprendizajes son lo que se decidió recordar del negocio. Ambos viven en
 * Redis: son cualitativos y se leen enteros, a diferencia de los registros.
 */

const ESTADO_LABEL = {
  pending: 'Sin procesar',
  processing: 'Procesando…',
  ready: 'Listo',
  error: 'Error',
};

export default function Conocimiento({
  documentosIniciales,
  digestChars,
  aprendizajesIniciales,
  proyectos,
  puedeEditar,
}) {
  const [documentos, setDocumentos] = useState(documentosIniciales ?? []);
  const [aprendizajes, setAprendizajes] = useState(aprendizajesIniciales ?? []);
  const [digest, setDigest] = useState(digestChars);
  const [error, setError] = useState(null);
  const [aviso, setAviso] = useState(null);
  const [subiendo, setSubiendo] = useState(null);

  const nombreProyecto = (id) => proyectos.find((p) => p.id === id)?.nombre ?? null;

  // ── Documentos ──────────────────────────────────────────────────────────

  async function subirArchivo(e) {
    const archivo = e.target.files?.[0];
    if (!archivo) return;

    setError(null);
    setAviso(null);
    // Un PDF no se "sube" y ya: el modelo lo lee entero antes de responder, y
    // eso puede tardar. Sin este estado el usuario mira una pantalla quieta y
    // asume que se colgó.
    setSubiendo(archivo.name);

    const fd = new FormData();
    fd.append('archivo', archivo);

    try {
      const res = await fetch('/api/sesuveca/documentos', { method: 'POST', body: fd });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error ?? 'No se pudo subir.');
        return;
      }

      setDocumentos((prev) => [data.documento, ...prev]);
      if (data.aviso) setAviso(data.aviso);
    } catch {
      setError('No se pudo conectar.');
    } finally {
      setSubiendo(null);
      // Se limpia para poder volver a elegir el mismo archivo si hizo falta.
      e.target.value = '';
    }
  }

  async function procesar(id) {
    setError(null);
    setAviso(null);
    setDocumentos((prev) => prev.map((d) => (d.id === id ? { ...d, status: 'processing' } : d)));

    try {
      const res = await fetch(`/api/sesuveca/documentos/${id}`, { method: 'POST' });
      const data = await res.json();

      if (!res.ok) {
        setDocumentos((prev) => prev.map((d) => (
          d.id === id ? { ...d, status: 'error', lastError: data.error } : d
        )));
        setError(data.error ?? 'No se pudo procesar.');
        return;
      }

      setDocumentos((prev) => prev.map((d) => (
        d.id === id ? { ...d, status: 'ready', processedAt: new Date().toISOString() } : d
      )));
      setDigest((prev) => prev + (data.contenido?.length ?? 0));
      if (data.avisos?.length) setAviso(data.avisos.join(' '));
    } catch {
      setError('No se pudo conectar.');
    }
  }

  async function borrarDoc(id) {
    setDocumentos((prev) => prev.filter((d) => d.id !== id));
    try {
      await fetch(`/api/sesuveca/documentos/${id}`, { method: 'DELETE' });
    } catch {
      setError('No se pudo borrar. Recargá la página.');
    }
  }

  // ── Aprendizajes ────────────────────────────────────────────────────────

  const [nuevo, setNuevo] = useState('');
  const [proyectoId, setProyectoId] = useState('');

  async function agregarAprendizaje(e) {
    e.preventDefault();
    if (!nuevo.trim()) return;

    setError(null);
    try {
      const res = await fetch('/api/sesuveca/aprendizajes', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ contenido: nuevo, proyectoId: proyectoId || null }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error ?? 'No se pudo guardar.');
        return;
      }

      // El backend devuelve el existente cuando detecta un casi-duplicado, así
      // que se chequea antes de agregarlo a la lista.
      setAprendizajes((prev) => (
        prev.some((a) => a.id === data.aprendizaje.id) ? prev : [data.aprendizaje, ...prev]
      ));
      setNuevo('');
    } catch {
      setError('No se pudo conectar.');
    }
  }

  async function borrarAprendizaje(id) {
    setAprendizajes((prev) => prev.filter((a) => a.id !== id));
    try {
      await fetch(`/api/sesuveca/aprendizajes?id=${id}`, { method: 'DELETE' });
    } catch {
      setError('No se pudo borrar. Recargá la página.');
    }
  }

  return (
    <>
      {error && <p className="sv-error" role="alert">{error}</p>}
      {aviso && <p className="sv-warn" role="status">{aviso}</p>}

      <section className="sv-card">
        <div className="sv-proj-head">
          <h2 className="sv-card-title">Documentos</h2>
          <span className="sv-meta">
            {documentos.length} · {(digest / 1000).toFixed(1)}k caracteres en el resumen
          </span>
        </div>

        <p className="sv-note">
          Informes de proyecto, notas de laboratorio, documentación de proceso.
          Lo procesado alimenta al asistente cuando responde preguntas.
        </p>

        {puedeEditar && (
          <label className={`sv-upload ${subiendo ? 'sv-upload--off' : ''}`}>
            <input
              type="file"
              accept=".pdf,.docx,.xlsx,.csv,.txt,.md"
              onChange={subirArchivo}
              disabled={!!subiendo}
              hidden
            />
            <span className="sv-voice">
              {subiendo ? 'Leyendo el documento…' : '+ Subir documento'}
            </span>
          </label>
        )}

        {subiendo && (
          <p className="sv-note" role="status">
            Leyendo <strong>{subiendo}</strong>. Los PDF se transcriben con IA antes de
            guardarse, así que puede tardar un rato. No cierres la página.
          </p>
        )}

        {documentos.map((d) => (
          <div key={d.id} className="sv-doc">
            <div className="sv-tarea-info">
              <span className="sv-tarea-desc">
                {d.name}
                {(d.truncado || d.resumenCortado || d.cortadoAlEntrar) && (
                  <span className="sv-badge-warn" title="Se guardó solo una parte del documento">
                    incompleto
                  </span>
                )}
              </span>
              <span className="sv-meta">
                {ESTADO_LABEL[d.status] ?? d.status}
                {d.tokenEstimate ? ` · ~${d.tokenEstimate} tokens` : ''}
                {d.lastError ? ` · ${d.lastError}` : ''}
              </span>
            </div>

            {puedeEditar && (
              <div className="sv-campo-acciones">
                {d.status !== 'processing' && (
                  <button type="button" className="sv-linkbtn" onClick={() => procesar(d.id)}>
                    {d.status === 'ready' ? 'Reprocesar' : 'Procesar'}
                  </button>
                )}
                <button
                  type="button"
                  className="sv-linkbtn sv-linkbtn--danger"
                  onClick={() => borrarDoc(d.id)}
                >
                  Borrar
                </button>
              </div>
            )}
          </div>
        ))}

        {documentos.length === 0 && <p className="sv-note">Todavía no hay documentos.</p>}
      </section>

      <section className="sv-card">
        <div className="sv-proj-head">
          <h2 className="sv-card-title">Aprendizajes</h2>
          <span className="sv-meta">{aprendizajes.length}</span>
        </div>

        <p className="sv-note">
          Lo que conviene recordar entre corridas. Los cuatro proyectos comparten
          materia prima, así que un aprendizaje de uno suele aplicar a otro.
        </p>

        {puedeEditar && (
          <form className="sv-nuevo-exp" onSubmit={agregarAprendizaje}>
            <input
              className="sv-input"
              placeholder="Ej. el aglomerante X sube el costo 40 % y no mejora la dureza"
              value={nuevo}
              onChange={(e) => setNuevo(e.target.value)}
            />
            <select
              className="sv-input"
              value={proyectoId}
              onChange={(e) => setProyectoId(e.target.value)}
            >
              <option value="">Sin proyecto</option>
              {proyectos.map((p) => <option key={p.id} value={p.id}>{p.nombre}</option>)}
            </select>
            <button className="sv-btn sv-btn--small" type="submit">Guardar</button>
          </form>
        )}

        {aprendizajes.map((a) => (
          <div key={a.id} className="sv-doc">
            <div className="sv-tarea-info">
              <span className="sv-tarea-desc">{a.contenido}</span>
              <span className="sv-meta">
                {nombreProyecto(a.proyectoId) ?? 'General'} · {a.origen} · impacto {a.impacto}
              </span>
            </div>
            {puedeEditar && (
              <button
                type="button"
                className="sv-linkbtn sv-linkbtn--danger"
                onClick={() => borrarAprendizaje(a.id)}
              >
                Borrar
              </button>
            )}
          </div>
        ))}

        {aprendizajes.length === 0 && <p className="sv-note">Todavía no hay aprendizajes.</p>}
      </section>
    </>
  );
}
