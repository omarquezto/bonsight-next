import { getExperimento } from '@/lib/sesuveca/db/experimentos';
import { guardSeccion } from '../_componentes/guardSeccion';
import Informe from '../_componentes/Informe';

/**
 * Reportes.
 *
 * Hoy es el informe on-demand que ya existía: se genera al momento sobre los
 * agregados y no se persiste. El mockup pide otra cosa —un reporte quincenal
 * con ventana fija que produce un borrador editable— y eso es la Fase 8.
 */

export default async function ReportesPage({ params }) {
  await guardSeccion('reportes');
  const { id } = await params;

  const experimento = await getExperimento(id);

  return (
    <>
      <p className="sv-breadcrumb">Reportes · {experimento.nombre}</p>
      <h2 className="sv-seccion-titulo">El reporte, como subproducto</h2>
      <p className="sv-seccion-sub">
        No nace de cero — se sintetiza a partir de lo que ya quedó registrado.
      </p>

      <Informe experimentoId={id} />
    </>
  );
}
