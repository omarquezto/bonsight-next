'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';

/**
 * Editor del formulario que ve el operador (E4).
 *
 * Existe porque las variables reales de los experimentos todavía no están
 * definidas (P13): se arranca con campos placeholder y se afinan cuando lleguen
 * los informes de Briquetas. Guardar crea una versión nueva; los registros ya
 * cargados conservan la suya y se siguen leyendo igual.
 */

const TIPOS = [
  { valor: 'texto', label: 'Texto' },
  { valor: 'numero', label: 'Número' },
  { valor: 'seleccion', label: 'Opciones' },
];

function idDesdeLabel(label) {
  return String(label)
    .toLowerCase()
    // NFD separa la letra de su acento y \p{Diacritic} borra el acento suelto,
    // así "Temperatura Máxima" da "temperatura_maxima". Se usa la propiedad
    // Unicode en vez de un rango literal, que se corrompe al copiar el archivo.
    .normalize('NFD').replace(/\p{Diacritic}/gu, '')
    .replace(/[^a-z0-9]+/g, '_')
    .replace(/^_+|_+$/g, '')
    .slice(0, 40);
}

export default function TemplateEditor({ pruebaId, templateInicial }) {
  const router = useRouter();
  const [campos, setCampos] = useState(templateInicial?.campos ?? []);
  const [version, setVersion] = useState(templateInicial?.version ?? 1);
  const [abierto, setAbierto] = useState((templateInicial?.campos ?? []).length === 0);
  const [guardando, setGuardando] = useState(false);
  const [error, setError] = useState(null);
  const [okMsg, setOkMsg] = useState(null);

  function actualizar(i, cambios) {
    setCampos((prev) => prev.map((c, idx) => (idx === i ? { ...c, ...cambios } : c)));
  }

  function agregar() {
    setCampos((prev) => [...prev, { id: '', label: '', tipo: 'texto', requerido: false }]);
  }

  function quitar(i) {
    setCampos((prev) => prev.filter((_, idx) => idx !== i));
  }

  function mover(i, delta) {
    setCampos((prev) => {
      const destino = i + delta;
      if (destino < 0 || destino >= prev.length) return prev;
      const copia = [...prev];
      [copia[i], copia[destino]] = [copia[destino], copia[i]];
      return copia;
    });
  }

  async function guardar() {
    setGuardando(true);
    setError(null);
    setOkMsg(null);

    // El id se deriva del label si está vacío. Es la clave con la que el valor
    // queda guardado en el registro, así que una vez usada no conviene
    // cambiarla: los registros viejos seguirían apuntando a la anterior.
    const preparados = campos
      .filter((c) => c.label.trim())
      .map((c) => ({ ...c, id: c.id || idDesdeLabel(c.label) }));

    try {
      const res = await fetch(`/api/sesuveca/pruebas/${pruebaId}/template`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ campos: preparados }),
      });
      const data = await res.json();

      if (!res.ok) {
        setError(data.error ?? 'No se pudo guardar.');
        return;
      }

      setCampos(data.template.campos);
      setVersion(data.template.version);
      setOkMsg(`Guardado como versión ${data.template.version}.`);
      // CriteriosEditor lee los campos numéricos de cada prueba como snapshot
      // del server: sin esto, un campo agregado acá no aparecía ahí para
      // definir un criterio hasta recargar la página.
      router.refresh();
    } catch {
      setError('No se pudo conectar.');
    } finally {
      setGuardando(false);
    }
  }

  return (
    <section className="sv-card">
      <div className="sv-proj-head">
        <h2 className="sv-card-title">Formulario del operador</h2>
        <button className="sv-linkbtn" type="button" onClick={() => setAbierto((v) => !v)}>
          {abierto ? 'Ocultar' : `Editar (v${version})`}
        </button>
      </div>

      {!abierto && (
        <p className="sv-meta">
          {campos.length === 0
            ? 'Sin campos: el operador solo carga observaciones, voz y foto.'
            : `${campos.length} campo(s) · versión ${version}`}
        </p>
      )}

      {abierto && (
        <>
          {error && <p className="sv-error" role="alert">{error}</p>}
          {okMsg && <p className="sv-ok" role="status">{okMsg}</p>}

          <p className="sv-note">
            Los registros ya cargados no cambian: cada uno guarda la versión con la
            que se hizo. Podés ajustar los campos cuando quieras.
          </p>

          {campos.map((campo, i) => (
            <div key={i} className="sv-campo-row">
              <div className="sv-campo-main">
                <input
                  className="sv-input"
                  placeholder="Nombre del campo (ej. Temperatura)"
                  value={campo.label}
                  onChange={(e) => actualizar(i, { label: e.target.value })}
                />

                <select
                  className="sv-input sv-input--tipo"
                  value={campo.tipo}
                  onChange={(e) => actualizar(i, { tipo: e.target.value })}
                >
                  {TIPOS.map((t) => (
                    <option key={t.valor} value={t.valor}>{t.label}</option>
                  ))}
                </select>
              </div>

              {campo.tipo === 'numero' && (
                <input
                  className="sv-input"
                  placeholder="Unidad (ej. °C, kg, %)"
                  value={campo.unidad ?? ''}
                  onChange={(e) => actualizar(i, { unidad: e.target.value })}
                />
              )}

              {campo.tipo === 'seleccion' && (
                <input
                  className="sv-input"
                  placeholder="Opciones separadas por coma"
                  value={(campo.opciones ?? []).join(', ')}
                  onChange={(e) => actualizar(i, {
                    opciones: e.target.value.split(',').map((o) => o.trim()).filter(Boolean),
                  })}
                />
              )}

              <div className="sv-campo-acciones">
                <label className="sv-check">
                  <input
                    type="checkbox"
                    checked={campo.requerido === true}
                    onChange={(e) => actualizar(i, { requerido: e.target.checked })}
                  />
                  Obligatorio
                </label>

                <button type="button" className="sv-linkbtn" onClick={() => mover(i, -1)}>↑</button>
                <button type="button" className="sv-linkbtn" onClick={() => mover(i, 1)}>↓</button>
                <button type="button" className="sv-linkbtn sv-linkbtn--danger" onClick={() => quitar(i)}>
                  Quitar
                </button>
              </div>
            </div>
          ))}

          <button type="button" className="sv-voice" onClick={agregar}>
            + Agregar campo
          </button>

          <button
            type="button"
            className="sv-btn sv-btn--mt"
            onClick={guardar}
            disabled={guardando}
          >
            {guardando ? 'Guardando…' : 'Guardar formulario'}
          </button>
        </>
      )}
    </section>
  );
}
