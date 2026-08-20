import { getExperimento } from '@/lib/sesuveca/db/experimentos';
import { guardSeccion } from '../_componentes/guardSeccion';
import Preguntar from '../_componentes/Preguntar';

export default async function PreguntarPage({ params }) {
  await guardSeccion('preguntar');
  const { id } = await params;

  const experimento = await getExperimento(id);

  return (
    <>
      <p className="sv-breadcrumb">Preguntar · {experimento.nombre}</p>
      <h2 className="sv-seccion-titulo">Preguntale a los datos</h2>
      <p className="sv-seccion-sub">
        Consulta lo que se cargó y responde con lo que hay. Si algo no está
        medido, lo dice — no lo estima.
      </p>

      <Preguntar experimentoId={id} experimentoNombre={experimento.nombre} />
    </>
  );
}
