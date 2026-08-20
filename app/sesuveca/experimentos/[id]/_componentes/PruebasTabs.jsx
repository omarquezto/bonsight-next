'use client';

import { useState } from 'react';

const TABS = [
  { id: 'pruebas', label: 'Pruebas' },
  { id: 'criterios', label: 'Criterios de éxito' },
];

/**
 * Pruebas y Criterios de éxito comparten pantalla pero son dos ABM distintos
 * — separarlos en tabs evita que la sección se vuelva una sola tira larga de
 * cards. `pruebas`/`criterios` llegan ya renderizados desde el server
 * component de la página: acá solo se decide cuál mostrar.
 */
export default function PruebasTabs({ pruebas, criterios }) {
  const [tab, setTab] = useState('pruebas');

  return (
    <>
      <div className="sv-tabs" role="tablist">
        {TABS.map((t) => (
          <button
            key={t.id}
            type="button"
            role="tab"
            aria-selected={tab === t.id}
            className={`sv-tab${tab === t.id ? ' sv-tab--activo' : ''}`}
            onClick={() => setTab(t.id)}
          >
            {t.label}
          </button>
        ))}
      </div>

      <div role="tabpanel">
        {tab === 'pruebas' ? pruebas : criterios}
      </div>
    </>
  );
}
