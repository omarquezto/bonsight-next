import { can } from '@/lib/sesuveca/auth/guards';
import { getExperimento } from '@/lib/sesuveca/db/experimentos';
import { calcularCobertura } from '@/lib/sesuveca/db/cobertura';
import { ventanaSiguiente, borradorVigente, listReportes } from '@/lib/sesuveca/db/reportes';
import { guardSeccion } from '../_componentes/guardSeccion';
import Reportes from '../_componentes/Reportes';

export default async function ReportesPage({ params }) {
  const session = await guardSeccion('reportes');
  const { id } = await params;

  const experimento = await getExperimento(id);
  const ventana = await ventanaSiguiente(id);

  const [cobertura, borrador, historial] = await Promise.all([
    calcularCobertura({ experimentoId: id, desde: ventana.desde, hasta: ventana.hasta }),
    borradorVigente(id),
    listReportes({ experimentoId: id }),
  ]);

  return (
    <>
      <p className="sv-breadcrumb">Reportes · {experimento.nombre}</p>
      <h2 className="sv-seccion-titulo">El reporte, como subproducto</h2>
      <p className="sv-seccion-sub">
        No nace de cero — se sintetiza a partir de lo que ya quedó registrado. No
        se edita: se aprueba como está o se regenera.
      </p>

      <Reportes
        experimentoId={id}
        ventana={ventana}
        cobertura={cobertura}
        borradorInicial={borrador}
        historial={historial}
        puedeGenerar={can(session.rol, 'reporte:generar')}
        puedeAprobar={can(session.rol, 'reporte:aprobar')}
      />
    </>
  );
}
