// Se importa de `capabilities.js` y NO de `guards.js`: este módulo lo usa el
// sidebar, que es un componente cliente, y guards arrastra la sesión (cookies,
// solo servidor) al bundle del navegador.
import { can } from './auth/capabilities.js';

/**
 * Secciones del espacio de experimento.
 *
 * La visibilidad NO se declara por rol sino por capability: si mañana cambia
 * qué puede hacer un rol, el sidebar se acomoda solo. Declararla por rol
 * obligaría a mantener dos listas en sincronía y tarde o temprano se separan.
 *
 * `disponible: false` marca las secciones que todavía no están construidas.
 * Se muestran igual, apagadas y con su fase: durante el rediseño es más útil
 * ver la estructura completa que esconder lo que falta. Cuando la fase entra,
 * se cambia el flag y listo.
 */

export const SECCIONES = [
  {
    slug: 'resumen',
    label: 'Resumen',
    capability: 'experimento:ver',
    disponible: true,
  },
  {
    slug: 'aportar',
    label: 'Aportar',
    // El Director no aporta: no tiene `registro:crear`, así que no le aparece.
    capability: 'registro:crear',
    disponible: true,
  },
  {
    slug: 'pruebas',
    label: 'Pruebas',
    capability: 'prueba:ver',
    disponible: true,
  },
  {
    // No está en el mockup. Se suma porque el asistente ya existía —con sus
    // tools sobre los datos reales— y sin una pantalla que lo llame quedaba
    // como código muerto.
    slug: 'preguntar',
    label: 'Preguntar',
    capability: 'agente:usar',
    disponible: true,
  },
  {
    slug: 'historia',
    label: 'Historia',
    capability: 'experimento:ver',
    disponible: true,
  },
  {
    slug: 'feedback',
    // El Director escribe feedback más de lo que lo recibe: para él la sección
    // se llama distinto.
    label: 'Feedback recibido',
    labelPorRol: { gestion: 'Feedback' },
    capability: 'feedback:ver',
    disponible: true,
    // El contador de no leídos se calcula en el layout y se pasa al sidebar.
    contador: 'feedbackNoLeidos',
  },
  {
    slug: 'reportes',
    // `informe:ver` deja afuera al operador, que es lo que muestra el mockup.
    capability: 'informe:ver',
    label: 'Reportes',
    disponible: true,
  },
];

/** Las secciones que le corresponden a un rol, en orden. */
export function seccionesPara(rol) {
  return SECCIONES
    .filter((s) => can(rol, s.capability))
    .map((s) => ({ ...s, label: s.labelPorRol?.[rol] ?? s.label }));
}

/** La sección de un pathname, o null si no está dentro de una. */
export function seccionActiva(pathname) {
  const match = /\/sesuveca\/experimentos\/[^/]+\/([^/?#]+)/.exec(pathname ?? '');
  return match?.[1] ?? null;
}

export function getSeccion(slug) {
  return SECCIONES.find((s) => s.slug === slug) ?? null;
}

// El mockup muestra el experimento como "Briquetas · vivo". En la base el
// estado es activo/pausado/cerrado; "vivo" es cómo se dice en planta.
const ESTADO_LABEL = {
  activo: 'vivo',
  pausado: 'en pausa',
  cerrado: 'cerrado',
};

export function etiquetaEstado(estado) {
  return ESTADO_LABEL[estado] ?? estado;
}
