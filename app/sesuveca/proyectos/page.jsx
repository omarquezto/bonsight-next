import { redirect } from 'next/navigation';
import Link from 'next/link';
import { getSession } from '@/lib/sesuveca/auth/session';
import { can } from '@/lib/sesuveca/auth/guards';
import { listProyectos } from '@/lib/sesuveca/db/proyectos';
import { listExperimentos } from '@/lib/sesuveca/db/experimentos';
import NuevoExperimento from './NuevoExperimento';
import NuevoProyecto from './NuevoProyecto';
import EstadoProyecto from './EstadoProyecto';

// Los proyectos con su actividad reciente: es la puerta al espacio de cada
// experimento.
//
// El operador TAMBIÉN entra. Su default sigue siendo ir directo a registrar
// (/sesuveca lo redirige ahí, arquitectura §5: entra, registra, sale), pero el
// mockup le da sidebar propio dentro del experimento —ve Pruebas, Historia,
// Feedback— y para llegar necesita poder navegar. Qué puede hacer una vez
// adentro lo deciden las capabilities, no un redirect en la puerta.

export const dynamic = 'force-dynamic';

function haceCuanto(fecha) {
  if (!fecha) return 'sin registros';

  const ms = Date.now() - new Date(fecha).getTime();
  const horas = Math.floor(ms / 3_600_000);

  if (horas < 1) return 'hace minutos';
  if (horas < 24) return `hace ${horas} h`;

  const dias = Math.floor(horas / 24);
  return dias === 1 ? 'ayer' : `hace ${dias} días`;
}

export default async function ProyectosPage() {
  const session = await getSession();
  if (!session) redirect('/sesuveca/login');

  // Gestión gestiona los 4 proyectos y es quien puede pausarlos/cerrarlos:
  // necesita verlos todos para saber sobre cuál actuar. El resto solo opera
  // sobre lo activo, que es lo único donde tiene algo que hacer.
  const puedeGestionarProyectos = can(session.rol, 'proyecto:gestionar');

  const [proyectos, experimentos] = await Promise.all([
    listProyectos({ estado: puedeGestionarProyectos ? null : 'activo' }),
    listExperimentos({ estado: 'activo' }),
  ]);

  const porProyecto = experimentos.reduce((acc, e) => {
    (acc[e.proyecto_id] ??= []).push(e);
    return acc;
  }, {});

  return (
    <div className="sv-shell">
      <header className="sv-capture-head">
        <div>
          <p className="sv-capture-hola">{session.nombre}</p>
          <h1 className="sv-capture-title">Proyectos</h1>
        </div>
        <div className="sv-head-acciones">
          {/* El atajo del operador: entrar y registrar sin navegar. */}
          {can(session.rol, 'registro:crear') && (
            <Link className="sv-linkbtn" href="/sesuveca/registro">Registrar</Link>
          )}
          {/* Conocimiento pide `documento:gestionar`; mostrarlo a quien no la
              tiene solo lleva a un 403 al hacer clic. */}
          {can(session.rol, 'documento:gestionar') && (
            <Link className="sv-linkbtn" href="/sesuveca/conocimiento">Conocimiento</Link>
          )}
          {puedeGestionarProyectos && <NuevoProyecto />}
          <form action="/api/sesuveca/auth/logout" method="post">
            <button className="sv-linkbtn" type="submit">Salir</button>
          </form>
        </div>
      </header>

      {proyectos.length === 0 && (
        <p className="sv-note">
          No hay proyectos cargados. Corré <code>npm run sesuveca:seed</code>.
        </p>
      )}

      {proyectos.map((p) => {
        const exps = porProyecto[p.id] ?? [];
        return (
          <section key={p.id} className="sv-card">
            <div className="sv-proj-head">
              <h2 className="sv-card-title">{p.nombre}</h2>
              <span className="sv-meta">
                {Number(p.registros_count)} registros · {haceCuanto(p.ultimo_registro)}
              </span>
            </div>

            {puedeGestionarProyectos && (
              <EstadoProyecto proyectoId={p.id} estadoInicial={p.estado} />
            )}

            {p.descripcion && <p className="sv-proj-desc">{p.descripcion}</p>}

            {exps.length === 0 ? (
              <p className="sv-note">Sin experimentos activos.</p>
            ) : (
              <ul className="sv-exp-list">
                {exps.map((e) => (
                  <li key={e.id}>
                    <Link className="sv-exp" href={`/sesuveca/experimentos/${e.id}`}>
                      <span className="sv-exp-nombre">{e.nombre}</span>
                      <span className="sv-meta">
                        {Number(e.registros_count)} registros · {haceCuanto(e.ultimo_registro)}
                      </span>
                    </Link>
                  </li>
                ))}
              </ul>
            )}

            {/* Por capability y no por rol: el mockup le da "+ Crear
                experimento" también al Director, que ya tiene la capability. */}
            {can(session.rol, 'experimento:gestionar') && (
              <NuevoExperimento proyectoId={p.id} />
            )}
          </section>
        );
      })}
    </div>
  );
}
