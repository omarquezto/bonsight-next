import { redirect, notFound } from 'next/navigation';
import Link from 'next/link';
import { getSession } from '@/lib/sesuveca/auth/session';
import { getExperimento } from '@/lib/sesuveca/db/experimentos';
import { contarNoLeidos } from '@/lib/sesuveca/db/feedback';
import { seccionesPara, etiquetaEstado } from '@/lib/sesuveca/nav';
import Sidebar from './_componentes/Sidebar';

/**
 * Shell del espacio de experimento.
 *
 * Todo lo que la app muestra cuelga de un experimento, así que el guard y la
 * carga del encabezado viven acá una sola vez en vez de repetirse en cada
 * sección.
 *
 * A diferencia de antes, el operador SÍ entra: el mockup le da sidebar propio
 * (Resumen, Pruebas, Historia). Qué ve de adentro lo resuelve `seccionesPara`
 * con las capabilities, no un redirect en la puerta.
 */

export const dynamic = 'force-dynamic';

export default async function ExperimentoLayout({ children, params }) {
  const session = await getSession();
  if (!session) redirect('/sesuveca/login');

  const { id } = await params;

  const experimento = await getExperimento(id);
  if (!experimento) notFound();

  const secciones = seccionesPara(session.rol);

  const contadores = {
    feedbackNoLeidos: await contarNoLeidos({
      experimentoId: id,
      usuarioId: session.userId,
    }),
  };

  return (
    <div className="sv-espacio">
      <header className="sv-espacio-head">
        <div className="sv-espacio-id">
          <Link className="sv-back" href="/sesuveca/proyectos">← Proyectos</Link>
          <h1 className="sv-espacio-titulo">
            {experimento.nombre}
            <span className={`sv-estado sv-estado--${experimento.estado}`}>
              · {etiquetaEstado(experimento.estado)}
            </span>
          </h1>
          <p className="sv-espacio-sub">{experimento.proyecto_nombre}</p>
        </div>

        <div className="sv-head-acciones">
          <span className="sv-meta">{session.nombre}</span>
          <form action="/api/sesuveca/auth/logout" method="post">
            <button className="sv-linkbtn" type="submit">Salir</button>
          </form>
        </div>
      </header>

      <div className="sv-espacio-cuerpo">
        <Sidebar experimentoId={id} secciones={secciones} contadores={contadores} />
        <main className="sv-espacio-main">{children}</main>
      </div>
    </div>
  );
}
