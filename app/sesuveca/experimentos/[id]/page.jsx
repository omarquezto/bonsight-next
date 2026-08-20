import { redirect } from 'next/navigation';

// La URL desnuda del experimento entra al Resumen. Se redirige en vez de
// renderizarlo acá para que cada sección tenga su propia ruta y su breadcrumb,
// como en el mockup ("RESUMEN · BRIQUETAS").

export default async function ExperimentoIndex({ params }) {
  const { id } = await params;
  redirect(`/sesuveca/experimentos/${id}/resumen`);
}
