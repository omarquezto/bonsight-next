import { redirect } from 'next/navigation';
import Link from 'next/link';
import { getSession } from '@/lib/sesuveca/auth/session';
import { listProyectos } from '@/lib/sesuveca/db/proyectos';
import { listExperimentos } from '@/lib/sesuveca/db/experimentos';
import NuevoExperimento from './NuevoExperimento';

// Vista de supervisor y gestión: los proyectos con su actividad reciente.
// El operador no llega acá — se lo manda a registrar desde /sesuveca.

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
  if (session.rol === 'operador') redirect('/sesuveca/registro');

  const [proyectos, experimentos] = await Promise.all([
    listProyectos({ estado: 'activo' }),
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
          <Link className="sv-linkbtn" href="/sesuveca/conocimiento">Conocimiento</Link>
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

            {session.rol === 'supervisor' && <NuevoExperimento proyectoId={p.id} />}
          </section>
        );
      })}
    </div>
  );
}
