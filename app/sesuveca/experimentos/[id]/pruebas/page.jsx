import { can } from '@/lib/sesuveca/auth/guards';
import { getExperimento } from '@/lib/sesuveca/db/experimentos';
import { listPruebas, camposDelExperimento } from '@/lib/sesuveca/db/pruebas';
import { evaluarCriterios } from '@/lib/sesuveca/db/criterios';
import { guardSeccion } from '../_componentes/guardSeccion';
import Pruebas from '../_componentes/Pruebas';
import CriteriosEditor from '../_componentes/CriteriosEditor';
import PruebasTabs from '../_componentes/PruebasTabs';

export default async function PruebasPage({ params }) {
  const session = await guardSeccion('pruebas');
  const { id } = await params;

  const [experimento, pruebas, campos, criterios] = await Promise.all([
    getExperimento(id),
    listPruebas({ experimentoId: id }),
    camposDelExperimento(id),
    evaluarCriterios(id),
  ]);

  return (
    <>
      <p className="sv-breadcrumb">Pruebas · {experimento.nombre}</p>
      <h2 className="sv-seccion-titulo">Pruebas y ejecuciones</h2>
      <p className="sv-seccion-sub">
        Los formatos repetibles del experimento, sus corridas, y los criterios
        que definen si va bien.
      </p>

      <PruebasTabs
        pruebas={(
          <Pruebas
            experimentoId={id}
            pruebasIniciales={pruebas}
            puedeGestionar={can(session.rol, 'prueba:gestionar')}
            puedeValidar={can(session.rol, 'ejecucion:validar')}
          />
        )}
        criterios={(
          <CriteriosEditor
            experimentoId={id}
            criteriosIniciales={criterios}
            pruebas={campos}
            puedeGestionar={can(session.rol, 'criterio:gestionar')}
          />
        )}
      />
    </>
  );
}
