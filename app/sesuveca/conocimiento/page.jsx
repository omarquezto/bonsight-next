import { redirect } from 'next/navigation';
import Link from 'next/link';
import { getSession } from '@/lib/sesuveca/auth/session';
import { can } from '@/lib/sesuveca/auth/guards';
import { listDocumentos, getDigest } from '@/lib/sesuveca/knowledge/documentos';
import { listAprendizajes } from '@/lib/sesuveca/knowledge/aprendizajes';
import { listProyectos } from '@/lib/sesuveca/db/proyectos';
import Conocimiento from './Conocimiento';

// Documentos y aprendizajes (RF-14 a RF-17).

export const dynamic = 'force-dynamic';

export default async function ConocimientoPage() {
  const session = await getSession();
  if (!session) redirect('/sesuveca/login');
  if (!can(session.rol, 'documento:ver')) redirect('/sesuveca/registro');

  const [documentos, digest, aprendizajes, proyectos] = await Promise.all([
    listDocumentos(),
    getDigest(),
    listAprendizajes(),
    listProyectos({ estado: null }),
  ]);

  return (
    <div className="sv-shell">
      <header className="sv-capture-head">
        <div>
          <Link className="sv-back" href="/sesuveca/proyectos">← Proyectos</Link>
          <h1 className="sv-capture-title">Conocimiento</h1>
        </div>
        <form action="/api/sesuveca/auth/logout" method="post">
          <button className="sv-linkbtn" type="submit">Salir</button>
        </form>
      </header>

      <Conocimiento
        documentosIniciales={documentos}
        digestChars={digest?.length ?? 0}
        aprendizajesIniciales={aprendizajes}
        proyectos={proyectos}
        puedeEditar={can(session.rol, 'documento:gestionar')}
      />
    </div>
  );
}
