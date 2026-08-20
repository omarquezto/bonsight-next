import Link from 'next/link';
import { can } from '@/lib/sesuveca/auth/guards';
import { getExperimento, resumenDeActividad } from '@/lib/sesuveca/db/experimentos';
import { listPruebas } from '@/lib/sesuveca/db/pruebas';
import { evaluarCriterios } from '@/lib/sesuveca/db/criterios';
import { listTareasDeExperimento } from '@/lib/sesuveca/db/tareas';
import { listAdjuntosDeExperimento } from '@/lib/sesuveca/db/adjuntos';
import { listAprendizajesPropuestos } from '@/lib/sesuveca/db/conversaciones';
import { listRegistros } from '@/lib/sesuveca/db/registros';
import { registrarVisita } from '@/lib/sesuveca/db/visitas';
import { colaDeAtencion } from '@/lib/sesuveca/db/atencion';
import { medidoresDeterministas } from '@/lib/sesuveca/db/medidores';
import { contextoDeInforme } from '@/lib/sesuveca/db/agregados';
import { sintetizarParaDireccion } from '@/lib/sesuveca/knowledge/sintetizar';
import { listUsers } from '@/lib/sesuveca/auth/users';
import { guardSeccion } from '../_componentes/guardSeccion';
import Tareas from '../_componentes/Tareas';
import AdjuntosPorRevisar from '../_componentes/AdjuntosPorRevisar';
import AprendizajesPropuestos from '../_componentes/AprendizajesPropuestos';
import ColaAtencion from '../_componentes/ColaAtencion';
import Medidores from '../_componentes/Medidores';

/**
 * El resumen: TRES pantallas distintas según quién mira.
 *
 *   Registrador  "¿Qué hiciste hoy?"        — lo suyo y qué falta cargar
 *   Supervisor   "Desde tu última revisión" — qué cambió y qué decidir
 *   Dirección    "En 30 segundos"           — la lectura y los medidores
 *
 * Casi todo sale de SQL. Lo único que pasa por el modelo es la síntesis de
 * dirección, y si falla la pantalla se muestra igual con lo determinístico.
 */

export const maxDuration = 60;

const UNA_SEMANA = 7 * 86_400_000;

export default async function ResumenPage({ params }) {
  const session = await guardSeccion('resumen');
  const { id } = await params;

  const experimento = await getExperimento(id);

  // Registrar la visita ANTES de leer devuelve el corte anterior, que es contra
  // el que se compara "qué cambió".
  const visita = await registrarVisita({ usuarioId: session.userId, experimentoId: id });

  if (session.rol === 'gestion') {
    return <ResumenDireccion experimento={experimento} id={id} visita={visita} />;
  }
  if (can(session.rol, 'tarea:asignar')) {
    return <ResumenSupervisor experimento={experimento} id={id} session={session} visita={visita} />;
  }
  return <ResumenRegistrador experimento={experimento} id={id} session={session} />;
}

// ── Registrador ────────────────────────────────────────────────────────────

async function ResumenRegistrador({ experimento, id, session }) {
  const desde = new Date(Date.now() - UNA_SEMANA).toISOString();

  const [actividad, pruebas, tareas, mios] = await Promise.all([
    resumenDeActividad({ experimentoId: id, desde }),
    listPruebas({ experimentoId: id }),
    listTareasDeExperimento(id),
    listRegistros({ experimentoId: id, operadorId: session.userId, limit: 6 }),
  ]);

  const misTareas = tareas.filter(
    (t) => t.asignado_id === session.userId && t.estado !== 'hecha',
  );

  return (
    <>
      <p className="sv-breadcrumb">Hoy · {experimento.nombre}</p>
      <h2 className="sv-seccion-titulo">¿Qué hiciste hoy en {experimento.nombre}?</h2>

      <p className="sv-seccion-sub">
        <Link className="sv-btn sv-btn--small" href={`/sesuveca/experimentos/${id}/aportar`}>
          Aportar al experimento →
        </Link>
      </p>

      <section className="sv-card">
        <div className="sv-contadores">
          <Contador n={pruebas.length} label="pruebas activas" />
          <Contador n={Number(actividad?.aportes ?? 0)} label="aportes esta semana" />
          <Contador n={misTareas.length} label="tareas para vos" />
        </div>
      </section>

      <section className="sv-card">
        <h3 className="sv-card-title">Tus últimos aportes</h3>
        {mios.length === 0 ? (
          <p className="sv-note">Todavía no cargaste nada en este experimento.</p>
        ) : (
          <ul className="sv-recientes">
            {mios.map((r) => (
              <li key={r.id} className="sv-reciente">
                <span className="sv-reciente-hora">
                  {new Date(r.registrado_en).toLocaleString('es', {
                    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
                  })}
                </span>
                <span className="sv-reciente-exp">
                  {r.prueba_nombre
                    ? `${r.prueba_nombre} · ejecución #${r.ejecucion_numero}`
                    : 'Observación suelta'}
                </span>
                {r.nota && <span className="sv-reciente-nota">{r.nota}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>

      <Tareas experimentoId={id} tareasIniciales={tareas} puedeAsignar={false} />
    </>
  );
}

// ── Supervisor ─────────────────────────────────────────────────────────────

async function ResumenSupervisor({ experimento, id, session, visita }) {
  const desde = visita.desde ?? new Date(Date.now() - UNA_SEMANA).toISOString();

  const [cambios, cola, criterios, tareas, adjuntos, operadores, propuestas] = await Promise.all([
    resumenDeActividad({ experimentoId: id, desde }),
    colaDeAtencion({ experimentoId: id }),
    evaluarCriterios(id),
    listTareasDeExperimento(id),
    listAdjuntosDeExperimento({ experimentoId: id, estado: 'pendiente' }),
    listUsers({ rol: 'operador' }),
    listAprendizajesPropuestos({ experimentoId: id, estado: 'pendiente' }),
  ]);

  return (
    <>
      <p className="sv-breadcrumb">Resumen · {experimento.nombre}</p>
      <h2 className="sv-seccion-titulo">
        {visita.primeraVez ? 'Cómo viene' : 'Desde tu última revisión'}
      </h2>
      <p className="sv-seccion-sub">
        {visita.primeraVez
          ? 'Primera vez que entrás: esto es todo lo que hay.'
          : `Última revisión: ${haceCuanto(visita.desde)}. Primero la síntesis, el detalle está a un clic.`}
      </p>

      <section className="sv-card">
        <h3 className="sv-card-title">Qué cambió</h3>
        <div className="sv-contadores">
          <Contador n={Number(cambios?.aportes ?? 0)} label="aportes nuevos" />
          <Contador n={cola.abiertos} label="a revisar" />
          <Contador n={cola.adjuntosPendientes} label="archivos por revisar" />
          <Contador n={Number(cambios?.operadores ?? 0)} label="personas registrando" />
        </div>
      </section>

      <ColaAtencion
        experimentoId={id}
        cola={cola}
        operadores={operadores}
        puedeResolver={can(session.rol, 'tarea:asignar')}
      />

      <AdjuntosPorRevisar
        adjuntosIniciales={adjuntos}
        puedeRevisar={can(session.rol, 'documento:gestionar')}
      />

      <AprendizajesPropuestos
        propuestasIniciales={propuestas}
        puedeRevisar={can(session.rol, 'documento:gestionar')}
      />

      <Criterios criterios={criterios} />

      <Tareas
        experimentoId={id}
        tareasIniciales={tareas}
        puedeAsignar={can(session.rol, 'tarea:asignar')}
      />
    </>
  );
}

// ── Dirección ──────────────────────────────────────────────────────────────

async function ResumenDireccion({ experimento, id, visita }) {
  const [medidores, cola, informe] = await Promise.all([
    medidoresDeterministas(id),
    colaDeAtencion({ experimentoId: id }),
    contextoDeInforme({ experimentoId: id }),
  ]);

  // Lo único que pasa por el modelo. Si falla, `sintesis` queda null y la
  // pantalla se muestra igual: los medidores y los números no dependen de él.
  const sintesis = await sintetizarParaDireccion({
    experimento,
    datos: {
      criterios: medidores.contexto.criterios,
      pruebas: informe.pruebas,
      notas: informe.notas,
      medidores,
      atencion: cola.items,
    },
  });

  return (
    <>
      <p className="sv-breadcrumb">Resumen · {experimento.nombre}</p>
      <h2 className="sv-seccion-titulo">En 30 segundos</h2>
      <p className="sv-seccion-sub">
        {visita.primeraVez ? 'Primera visita.' : `Última visita: ${haceCuanto(visita.desde)}.`}
      </p>

      <section className="sv-card sv-sintesis">
        {sintesis ? (
          <>
            <p className="sv-sintesis-titular">{sintesis.titular}</p>
            {sintesis.contexto && <p className="sv-sintesis-contexto">{sintesis.contexto}</p>}
            {/* La lectura la escribió el modelo sobre números calculados. Va
                atribuida: quien decide tiene derecho a saber qué leyó. */}
            <p className="sv-disclaimer">
              Lectura generada por IA sobre los datos cargados. Los números salen de
              los registros; la interpretación, no.
            </p>
          </>
        ) : (
          <p className="sv-note">
            No se pudo generar la lectura automática. Los datos de abajo son los
            reales y no dependen de ella.
          </p>
        )}

        <Medidores
          medidores={medidores}
          hipotesis={sintesis && {
            estado: sintesis.hipotesis_estado,
            detalle: sintesis.hipotesis_detalle,
          }}
        />
      </section>

      {sintesis && (
        <div className="sv-dos-columnas">
          <section className="sv-card">
            <h3 className="sv-card-title">Bien</h3>
            {sintesis.bien?.length ? (
              <ul className="sv-lista">{sintesis.bien.map((b) => <li key={b}>{b}</li>)}</ul>
            ) : (
              <p className="sv-note">Todavía no hay resultados confirmados.</p>
            )}
          </section>

          <section className="sv-card">
            <h3 className="sv-card-title">Requiere atención</h3>
            {sintesis.atencion?.length ? (
              <ul className="sv-lista">{sintesis.atencion.map((a) => <li key={a}>{a}</li>)}</ul>
            ) : (
              <p className="sv-note">Nada pendiente.</p>
            )}
          </section>
        </div>
      )}

      <section className="sv-card">
        <h3 className="sv-card-title">Acceso rápido</h3>
        <div className="sv-campo-acciones">
          <Link className="sv-linkbtn" href={`/sesuveca/experimentos/${id}/historia`}>
            Ver historia completa
          </Link>
          <Link className="sv-btn sv-btn--small" href={`/sesuveca/experimentos/${id}/feedback`}>
            Dejar feedback →
          </Link>
        </div>
      </section>
    </>
  );
}

// ── Compartido ─────────────────────────────────────────────────────────────

function haceCuanto(fecha) {
  if (!fecha) return 'nunca';
  const horas = Math.floor((Date.now() - new Date(fecha).getTime()) / 3_600_000);
  if (horas < 1) return 'hace minutos';
  if (horas < 24) return `hace ${horas} h`;
  const dias = Math.floor(horas / 24);
  return dias === 1 ? 'ayer' : `hace ${dias} días`;
}

function Contador({ n, label }) {
  return (
    <div className="sv-contador">
      <span className="sv-contador-n">{n}</span>
      <span className="sv-contador-label">{label}</span>
    </div>
  );
}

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
