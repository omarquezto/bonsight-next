import { redirect, notFound } from 'next/navigation';
import Link from 'next/link';
import { getSession } from '@/lib/sesuveca/auth/session';
import {
  getExperimento,
  getTemplateVigente,
  getTemplateVersion,
} from '@/lib/sesuveca/db/experimentos';
import { listRegistros } from '@/lib/sesuveca/db/registros';
import { listTareasDeExperimento } from '@/lib/sesuveca/db/tareas';
import TemplateEditor from './TemplateEditor';
import Informe from './Informe';
import Tareas from './Tareas';
import Anomalias from './Anomalias';

export const dynamic = 'force-dynamic';

export default async function ExperimentoPage({ params }) {
  const session = await getSession();
  if (!session) redirect('/sesuveca/login');
  if (session.rol === 'operador') redirect('/sesuveca/registro');

  const { id } = await params;

  const experimento = await getExperimento(id);
  if (!experimento) notFound();

  const [template, registros, tareas] = await Promise.all([
    getTemplateVigente(id),
    listRegistros({ experimentoId: id, limit: 50 }),
    listTareasDeExperimento(id),
  ]);

  // Cada registro se muestra con los campos de SU versión de template, no de la
  // vigente: si se agregó o renombró un campo, los registros viejos se siguen
  // leyendo como se cargaron.
  const versiones = [...new Set(registros.map((r) => r.template_version))];
  const camposPorVersion = Object.fromEntries(
    await Promise.all(
      versiones.map(async (v) => [v, (await getTemplateVersion(id, v)).campos]),
    ),
  );

  const puedeEditar = session.rol === 'supervisor';

  return (
    <div className="sv-shell">
      <header className="sv-capture-head">
        <div>
          <Link className="sv-back" href="/sesuveca/proyectos">← Proyectos</Link>
          <h1 className="sv-capture-title">{experimento.nombre}</h1>
          <p className="sv-capture-hola">{experimento.proyecto_nombre}</p>
        </div>
        <form action="/api/sesuveca/auth/logout" method="post">
          <button className="sv-linkbtn" type="submit">Salir</button>
        </form>
      </header>

      <Anomalias experimentoId={id} />

      <Informe experimentoId={id} />

      <Tareas
        experimentoId={id}
        tareasIniciales={tareas}
        puedeAsignar={puedeEditar}
      />

      {puedeEditar && (
        <TemplateEditor experimentoId={id} templateInicial={template} />
      )}

      <section className="sv-card">
        <div className="sv-proj-head">
          <h2 className="sv-card-title">Registros</h2>
          <span className="sv-meta">{registros.length} más recientes</span>
        </div>

        {registros.length === 0 ? (
          <p className="sv-note">
            Todavía no hay registros. Compartí el código de acceso con los operadores.
          </p>
        ) : (
          <ul className="sv-recientes">
            {registros.map((r) => (
              <li key={r.id} className="sv-reciente">
                <span className="sv-reciente-hora">
                  {new Date(r.registrado_en).toLocaleString('es', {
                    day: '2-digit', month: 'short', hour: '2-digit', minute: '2-digit',
                  })}
                </span>
                <span className="sv-reciente-exp">{r.operador_nombre}</span>

                <ValoresLeidos
                  valores={r.valores}
                  campos={camposPorVersion[r.template_version] ?? []}
                />

                {r.nota && <span className="sv-reciente-nota">{r.nota}</span>}
              </li>
            ))}
          </ul>
        )}
      </section>
    </div>
  );
}

function ValoresLeidos({ valores, campos }) {
  const entradas = Object.entries(valores ?? {});
  if (!entradas.length) return null;

  const etiqueta = (id) => campos.find((c) => c.id === id);

  return (
    <span className="sv-valores">
      {entradas.map(([id, valor]) => {
        const campo = etiqueta(id);
        return (
          <span key={id} className="sv-valor">
            {/* Si el campo se borró del template, se muestra el id crudo: es
                preferible a esconder un dato que el operador sí cargó. */}
            <span className="sv-valor-label">{campo?.label ?? id}</span>
            {' '}
            {String(valor)}
            {campo?.unidad ? ` ${campo.unidad}` : ''}
          </span>
        );
      })}
    </span>
  );
}
