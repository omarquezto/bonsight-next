/**
 * Qué puede hacer cada rol. Módulo PURO, sin acceso a sesión ni a la base.
 *
 * Vive separado de `guards.js` porque el cliente también necesita consultarlo
 * —el sidebar decide qué ítems dibujar— y `guards.js` importa la sesión, que
 * lee cookies y solo corre en el servidor. Mezclarlos arrastraba todo el
 * módulo de sesión al bundle del navegador.
 *
 * Los tres roles NO forman una jerarquía: gestión ve los 4 proyectos pero no
 * asigna tareas, mientras que supervisor asigna pero opera sobre su proyecto.
 * Modelarlos como niveles (operador < supervisor < gestion) daría permisos
 * equivocados, así que se declaran capacidades explícitas.
 */
export const CAPABILITIES = {
  operador: [
    'registro:crear',
    'registro:ver_propios',
    'tarea:ver_asignadas',
    'tarea:completar',
    // El Registrador ve Pruebas e Historia en el sidebar: necesita saber contra
    // qué ejecución está cargando. No las gestiona.
    'prueba:ver',
    'ejecucion:ver',
    'experimento:ver',
  ],
  supervisor: [
    'registro:crear',
    'registro:ver_todos',
    'tarea:ver_todas',
    'tarea:asignar',
    'tarea:completar',
    'experimento:ver',
    'experimento:gestionar',
    'prueba:ver',
    'prueba:gestionar',
    'ejecucion:ver',
    'ejecucion:gestionar',
    // Validar es distinto de gestionar: es el acto de revisar una corrida y
    // dejar asentado qué se concluyó. Solo el supervisor lo hace.
    'ejecucion:validar',
    'criterio:ver',
    'criterio:gestionar',
    'template:editar',
    'informe:ver',
    'documento:gestionar',
  ],
  gestion: [
    'registro:ver_todos',
    'tarea:ver_todas',
    'informe:ver',
    'proyecto:ver_todos',
    'experimento:ver',
    // El Director crea experimentos (el mockup le muestra "+ Crear experimento")
    // pero no toca pruebas ni valida corridas: eso es trabajo del supervisor.
    'experimento:gestionar',
    'prueba:ver',
    'ejecucion:ver',
    'criterio:ver',
    'criterio:gestionar',
  ],
};

export function can(rol, capability) {
  return CAPABILITIES[rol]?.includes(capability) ?? false;
}
