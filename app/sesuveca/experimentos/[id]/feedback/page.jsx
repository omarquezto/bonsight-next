import { getExperimento } from '@/lib/sesuveca/db/experimentos';
import { guardSeccion } from '../_componentes/guardSeccion';
import Pendiente from '../_componentes/Pendiente';

export default async function FeedbackPage({ params }) {
  const session = await guardSeccion('feedback');
  const { id } = await params;
  const experimento = await getExperimento(id);

  // Para gestión la sección es "dejar feedback"; para el resto, "recibirlo".
  const escribe = session.rol === 'gestion';

  return (
    <>
      <p className="sv-breadcrumb">Feedback · {experimento.nombre}</p>
      <Pendiente
        titulo={escribe ? 'Dejar feedback' : 'Feedback recibido'}
        sub={escribe
          ? 'Lo que compartís sobre el experimento, en un solo lugar.'
          : 'Lo que la dirección comparte sobre el experimento, en un solo lugar.'}
        fase="Fase 6"
        queVaAHaber={[
          'Comentarios con alcance: todo el equipo o privado a una persona',
          'Anclados a una prueba o al experimento en general',
          'Contador de no leídos por destinatario',
          'Detección [IA] de cuándo un comentario puede volverse una ejecución',
        ]}
      />
    </>
  );
}
