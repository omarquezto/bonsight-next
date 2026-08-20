import { after } from 'next/server';
import { can } from '@/lib/sesuveca/auth/guards';
import { getExperimento } from '@/lib/sesuveca/db/experimentos';
import { listPruebas } from '@/lib/sesuveca/db/pruebas';
import { listFeedback, marcarTodoLeido } from '@/lib/sesuveca/db/feedback';
import { listUsers } from '@/lib/sesuveca/auth/users';
import { guardSeccion } from '../_componentes/guardSeccion';
import Feedback from '../_componentes/Feedback';

export default async function FeedbackPage({ params }) {
  const session = await guardSeccion('feedback');
  const { id } = await params;

  const puedeCrear = can(session.rol, 'feedback:crear');

  const [experimento, feedback, pruebas, personas] = await Promise.all([
    getExperimento(id),
    listFeedback({ experimentoId: id, usuarioId: session.userId }),
    listPruebas({ experimentoId: id }),
    // Solo hace falta para elegir destinatario de un privado.
    puedeCrear ? listUsers() : [],
  ]);

  // Abrir la sección cuenta como leerla: el badge del sidebar se apaga solo.
  // Va en after() para no demorar el render con una escritura que al lector no
  // le cambia lo que ve.
  after(() => marcarTodoLeido({ experimentoId: id, usuarioId: session.userId })
    .catch(() => { /* no puede romper la lectura */ }));

  // Para gestión la sección es "dejar feedback"; para el resto, recibirlo.
  const escribe = session.rol === 'gestion';

  return (
    <>
      <p className="sv-breadcrumb">Feedback · {experimento.nombre}</p>
      <h2 className="sv-seccion-titulo">
        {escribe ? 'Feedback' : 'Feedback recibido'}
      </h2>
      <p className="sv-seccion-sub">
        {escribe
          ? 'Lo que compartís sobre el experimento, en un solo lugar.'
          : 'Lo que la dirección comparte sobre el experimento, en un solo lugar.'}
      </p>

      <Feedback
        experimentoId={id}
        feedbackInicial={feedback}
        pruebas={pruebas}
        personas={personas}
        usuarioId={session.userId}
        puedeCrear={puedeCrear}
        puedeResolver={can(session.rol, 'feedback:resolver')}
      />
    </>
  );
}
