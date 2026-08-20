import { getExperimento } from '@/lib/sesuveca/db/experimentos';
import { listTareasDeOperador } from '@/lib/sesuveca/db/tareas';
import { listRegistrosDeOperador } from '@/lib/sesuveca/db/registros';
import { guardSeccion } from '../_componentes/guardSeccion';
import RegistroForm from '@/app/sesuveca/registro/RegistroForm';

/**
 * Aportar, ya dentro del experimento.
 *
 * Reusa el formulario de captura con el experimento fijado por la ruta, así que
 * no hay que elegirlo: la cadena arranca en la prueba.
 *
 * La pantalla suelta `/sesuveca/registro` sigue existiendo — es el atajo del
 * operador, que entra y registra sin navegar (arquitectura §5). Las dos usan el
 * mismo componente.
 */

export default async function AportarPage({ params }) {
  const session = await guardSeccion('aportar');
  const { id } = await params;

  const [experimento, tareas, recientes] = await Promise.all([
    getExperimento(id),
    listTareasDeOperador(session.userId),
    listRegistrosDeOperador(session.userId, 5),
  ]);

  return (
    <>
      <p className="sv-breadcrumb">Aportar · {experimento.nombre}</p>
      <h2 className="sv-seccion-titulo">Contanos qué pasó</h2>
      <p className="sv-seccion-sub">
        Elegí la prueba y la ejecución, o dejá una observación suelta si lo que
        pasó no corresponde a ninguna corrida.
      </p>

      <RegistroForm
        embebido
        experimentoFijo={id}
        usuario={{ id: session.userId, nombre: session.nombre }}
        experimentos={[experimento]}
        tareas={tareas.filter((t) => t.experimento_id === id)}
        recientes={recientes.filter((r) => r.experimento_id === id)}
      />
    </>
  );
}
