import { can } from '@/lib/sesuveca/auth/guards';
import { getExperimento, resumenDeActividad } from '@/lib/sesuveca/db/experimentos';
import { listPruebas } from '@/lib/sesuveca/db/pruebas';
import { evaluarCriterios } from '@/lib/sesuveca/db/criterios';
import { listTareasDeExperimento } from '@/lib/sesuveca/db/tareas';
import { listAdjuntosDeExperimento } from '@/lib/sesuveca/db/adjuntos';
import { guardSeccion } from '../_componentes/guardSeccion';
import Anomalias from '../_componentes/Anomalias';
import Tareas from '../_componentes/Tareas';
import AdjuntosPorRevisar from '../_componentes/AdjuntosPorRevisar';

/**
 * Resumen del experimento.
 *
 * Por ahora es UNO SOLO para los tres roles. El mockup pide tres pantallas
 * distintas —"¿Qué hiciste hoy?" / "Desde tu última revisión" / "En 30
 * segundos"— y eso es la Fase 7: necesita `ultima_visita` por usuario, la cola
 * de atención con estado persistido y la narrativa generada.
 *
 * Lo que sí está acá es todo lo determinístico: contadores, criterios evaluados
 * y desvíos. Son [C], salen de SQL, y son la base sobre la que después se monta
 * la parte generada.
 */

const UNA_SEMANA = 7 * 86_400_000;

export default async function ResumenPage({ params }) {
  const session = await guardSeccion('resumen');
  const { id } = await params;

  const desdeSemana = new Date(Date.now() - UNA_SEMANA).toISOString();

  const puedeAsignar = can(session.rol, 'tarea:asignar');
  const puedeAportar = can(session.rol, 'registro:crear');
  const puedeVerTodos = can(session.rol, 'registro:ver_todos');

  const [experimento, actividad, pruebas, criterios, tareas, adjuntos] = await Promise.all([
    getExperimento(id),
    resumenDeActividad({ experimentoId: id, desde: desdeSemana }),
    listPruebas({ experimentoId: id }),
    evaluarCriterios(id),
    listTareasDeExperimento(id),
    // El operador no ve la cola: qué entra al conocimiento no es decisión suya.
    puedeVerTodos
      ? listAdjuntosDeExperimento({ experimentoId: id, estado: 'pendiente' })
      : [],
  ]);

  return (
    <>
      <p className="sv-breadcrumb">Resumen · {experimento.nombre}</p>
      <h2 className="sv-seccion-titulo">
        {puedeAportar ? `¿Qué hiciste hoy en ${experimento.nombre}?` : 'Cómo viene'}
      </h2>

      {puedeAportar && (
        <p className="sv-seccion-sub">
          <a className="sv-btn sv-btn--small" href={`/sesuveca/experimentos/${id}/aportar`}>
            Aportar al experimento →
          </a>
        </p>
      )}

      <section className="sv-card">
        <div className="sv-contadores">
          <Contador n={pruebas.length} label="pruebas activas" />
          <Contador n={Number(actividad?.ejecuciones ?? 0)} label="ejecuciones" />
          <Contador n={Number(actividad?.aportes ?? 0)} label="aportes esta semana" />
          <Contador n={Number(actividad?.operadores ?? 0)} label="personas registrando" />
        </div>
      </section>

      {experimento.hipotesis && (
        <section className="sv-card">
          <h3 className="sv-card-title">Hipótesis</h3>
          <p className="sv-proj-desc">{experimento.hipotesis}</p>
        </section>
      )}

      <AdjuntosPorRevisar
        adjuntosIniciales={adjuntos}
        puedeRevisar={can(session.rol, 'documento:gestionar')}
      />

      <Criterios criterios={criterios} />

      <Anomalias experimentoId={id} />

      <Tareas
        experimentoId={id}
        tareasIniciales={tareas}
        puedeAsignar={puedeAsignar}
      />
    </>
  );
}

function Contador({ n, label }) {
  return (
    <div className="sv-contador">
      <span className="sv-contador-n">{n}</span>
      <span className="sv-contador-label">{label}</span>
    </div>
  );
}

/**
 * Criterios de éxito, con el cumplimiento CALCULADO sobre los registros.
 *
 * "2 de 3" sale de SQL, no del modelo. Un criterio sin datos suficientes se
 * muestra aparte y no cuenta en contra: no evaluado no es incumplido.
 */
function Criterios({ criterios }) {
  if (!criterios.total) {
    return (
      <section className="sv-card">
        <h3 className="sv-card-title">Criterios de éxito</h3>
        <p className="sv-note">
          Todavía no hay criterios cargados. Sin ellos no se puede decir si el
          experimento va bien: no hay contra qué comparar.
        </p>
      </section>
    );
  }

  return (
    <section className="sv-card">
      <div className="sv-proj-head">
        <h3 className="sv-card-title">Criterios de éxito</h3>
        <span className="sv-meta">
          {criterios.cumplidos} de {criterios.evaluables} criterios
          {criterios.sinDatos > 0 && ` · ${criterios.sinDatos} sin datos`}
        </span>
      </div>

      <ul className="sv-recientes">
        {criterios.detalle.map((c) => (
          <li key={c.id} className="sv-reciente">
            <span className={`sv-badge sv-badge--${estadoCriterio(c)}`}>
              {etiquetaCriterio(c)}
            </span>
            <span className="sv-reciente-exp">{c.descripcion}</span>
            {c.evaluable && (
              <span className="sv-meta">
                {c.pruebaNombre ? `${c.pruebaNombre} · ` : ''}
                {c.medicionesOk} de {c.mediciones} mediciones
                {c.primeraEjecucionOk !== null && ` · desde la ejecución #${c.primeraEjecucionOk}`}
              </span>
            )}
          </li>
        ))}
      </ul>
    </section>
  );
}

function estadoCriterio(c) {
  if (!c.evaluable) return 'manual';
  if (c.cumplido === null) return 'en_curso';
  return c.cumplido ? 'completa' : 'parcial';
}

function etiquetaCriterio(c) {
  if (!c.evaluable) return 'A revisar a mano';
  if (c.cumplido === null) return 'Sin datos';
  return c.cumplido ? 'Cumple' : 'No cumple';
}
