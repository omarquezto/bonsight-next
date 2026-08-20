import { getExperimento } from '@/lib/sesuveca/db/experimentos';
import { listHistoria } from '@/lib/sesuveca/db/historia';
import { camposDelExperimento } from '@/lib/sesuveca/db/pruebas';
import { narrar, cuando } from '@/lib/sesuveca/historia/narrar';
import { guardSeccion } from '../_componentes/guardSeccion';

/**
 * Memoria del experimento.
 *
 * Nada de esto se guarda como "evento": se deriva de los aportes, validaciones
 * y decisiones que ya están en la base (ver lib/sesuveca/db/historia.js), y se
 * redacta con plantillas. Sin modelo de por medio.
 */

export default async function HistoriaPage({ params }) {
  await guardSeccion('historia');
  const { id } = await params;

  const [experimento, hechos, pruebas] = await Promise.all([
    getExperimento(id),
    listHistoria({ experimentoId: id }),
    camposDelExperimento(id),
  ]);

  // Los campos de cada prueba, para poner etiqueta y unidad a los valores de
  // un aporte: "Resistencia 47.2 kgf" en vez de "resistencia 47.2".
  const camposPorPrueba = Object.fromEntries(pruebas.map((p) => [p.pruebaNombre, p.campos]));

  return (
    <>
      <p className="sv-breadcrumb">Historia · {experimento.nombre}</p>
      <h2 className="sv-seccion-titulo">Memoria del experimento</h2>
      <p className="sv-seccion-sub">
        No se escribe a mano — emerge de los aportes, validaciones y decisiones
        del equipo.
      </p>

      {hechos.length === 0 ? (
        <section className="sv-card">
          <p className="sv-note">
            Todavía no pasó nada en este experimento. En cuanto alguien cree una
            prueba o cargue un aporte, va a aparecer acá.
          </p>
        </section>
      ) : (
        <ol className="sv-timeline">
          {hechos.map((h) => {
            const { titulo, detalle } = narrar(h, camposPorPrueba[h.prueba] ?? []);
            return (
              <li key={h.id} className={`sv-hito sv-hito--${h.clase}`}>
                <span className="sv-hito-punto" aria-hidden="true" />
                <div className="sv-hito-cuerpo">
                  <span className="sv-hito-cuando">{cuando(h.ocurridoEn)}</span>
                  <p className="sv-hito-titulo">{titulo}</p>
                  {detalle && <p className="sv-hito-detalle">{detalle}</p>}
                </div>
              </li>
            );
          })}
        </ol>
      )}
    </>
  );
}
