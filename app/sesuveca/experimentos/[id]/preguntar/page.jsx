import { getExperimento } from '@/lib/sesuveca/db/experimentos';
import { listConversaciones } from '@/lib/sesuveca/db/conversaciones';
import { guardSeccion } from '../_componentes/guardSeccion';
import Preguntar from '../_componentes/Preguntar';

export default async function PreguntarPage({ params }) {
  const session = await guardSeccion('preguntar');
  const { id } = await params;

  const [experimento, conversaciones] = await Promise.all([
    getExperimento(id),
    // Solo las de quien entra. El filtro es por el usuario de la sesión, no por
    // un parámetro de la URL.
    listConversaciones({ experimentoId: id, autorId: session.userId }),
  ]);

  return (
    <>
      <p className="sv-breadcrumb">Preguntar · {experimento.nombre}</p>
      <h2 className="sv-seccion-titulo">Preguntale a los datos</h2>
      <p className="sv-seccion-sub">
        Consulta lo que se cargó y responde con lo que hay. Si algo no está
        medido, lo dice — no lo estima.
      </p>

      <Preguntar
        experimentoId={id}
        experimentoNombre={experimento.nombre}
        conversacionesIniciales={conversaciones}
      />
    </>
  );
}
