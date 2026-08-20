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
    // Ve el feedback dirigido a él o a todo el equipo; no escribe.
    'feedback:ver',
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
    'documento:ver',
    'documento:gestionar',
    'feedback:ver',
    'feedback:crear',
    // Convertir un comentario en corrida es crear una ejecución: la misma
    // capacidad que hacerlo a mano, no una nueva.
    'feedback:resolver',
    // Genera el borrador, pero NO lo firma: quien redacta y quien aprueba son
    // dos personas distintas a propósito, para que el reporte no salga sin que
    // lo haya visto quien decide.
    'reporte:generar',
    'agente:usar',
  ],
  gestion: [
    'registro:ver_todos',
    'tarea:ver_todas',
    'informe:ver',
    'proyecto:ver_todos',
    // Separada de proyecto:ver_todos a propósito, mismo criterio que
    // agente:usar vs informe:ver más abajo: leer y crear son cosas distintas.
    'proyecto:gestionar',
    'experimento:ver',
    // El Director crea experimentos (el mockup le muestra "+ Crear experimento")
    // pero no toca pruebas ni valida corridas: eso es trabajo del supervisor.
    'experimento:gestionar',
    'prueba:ver',
    'ejecucion:ver',
    'criterio:ver',
    'criterio:gestionar',
    'documento:ver',
    'documento:gestionar',
    'feedback:ver',
    // El Director es quien deja feedback: en el mockup su acción principal es
    // "Dejar feedback →". No resuelve las sugerencias — eso es del supervisor,
    // que es quien maneja las corridas.
    'feedback:crear',
    // Firma el reporte. Es la contraparte de `reporte:generar` del supervisor:
    // NO se le da también generar, porque entonces podría redactar y aprobar lo
    // suyo y la separación quedaría a criterio de cada uno.
    'reporte:aprobar',
    'agente:usar',
  ],
};

/**
 * `agente:usar` es capacidad propia y no un alias de `informe:ver` a propósito.
 *
 * El asistente ve MÁS que un informe: sus tools leen el digest de conocimiento
 * —documentos que gestionan supervisor y gestión, no el operador— y cruzan
 * datos entre los cuatro proyectos. Si alguna vez se decide que el operador
 * pueda ver un reporte (razonable), con una sola capacidad compartida se le
 * estaría dando también una vía para consultar todo lo demás sin que nadie
 * lo note.
 *
 * Hoy las dos capacidades dan el mismo conjunto de roles. La separación existe
 * para que puedan divergir sin abrir un agujero.
 */

export function can(rol, capability) {
  return CAPABILITIES[rol]?.includes(capability) ?? false;
}
