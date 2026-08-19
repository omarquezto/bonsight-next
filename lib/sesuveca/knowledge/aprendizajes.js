import { Redis } from '@upstash/redis';

const kv = new Redis({
  url: process.env.KV_REST_API_URL,
  token: process.env.KV_REST_API_TOKEN,
});

/**
 * Aprendizajes — lo que se sabe del negocio, no lo que se midió.
 *
 * Viven en Redis y no en Postgres a propósito (arquitectura §12): son
 * cualitativos, curados y con techo natural; se leen enteros para meterlos en
 * el prompt. Los registros, que son mediciones que se agregan, van en Postgres.
 * El único vínculo entre los dos lados es `proyectoId` — no hay joins.
 *
 * El eje es el PROYECTO, no la persona. En Kai los patrones transversales
 * cruzan participantes; acá lo valioso es cruzar corridas: un aprendizaje sobre
 * humedad en Briquetas probablemente aplica a Cribado de ultrafinos (RF-16).
 */

const KEY = 'sesuveca:aprendizajes';

// Mismo umbral que lib/kai/learnings.js. Está calibrado sobre texto en español
// escrito por personas distintas describiendo lo mismo.
const SIMILARITY_THRESHOLD = 0.78;

const MAX_APRENDIZAJES = 500;

function generateId() {
  return Date.now().toString(36) + Math.random().toString(36).slice(2, 8);
}

// Distancia de edición normalizada. O(n·m), suficiente para textos cortos.
function editDistance(s1, s2) {
  const len1 = s1.length;
  const len2 = s2.length;
  const row = Array.from({ length: len2 + 1 }, (_, j) => j);

  for (let i = 1; i <= len1; i++) {
    let prev = row[0];
    row[0] = i;
    for (let j = 1; j <= len2; j++) {
      const tmp = row[j];
      row[j] = s1[i - 1] === s2[j - 1] ? prev : 1 + Math.min(prev, row[j - 1], row[j]);
      prev = tmp;
    }
  }
  return row[len2];
}

function similitud(a, b) {
  const s1 = a.toLowerCase().trim();
  const s2 = b.toLowerCase().trim();
  if (s1 === s2) return 1;
  const max = Math.max(s1.length, s2.length);
  return max === 0 ? 1 : (max - editDistance(s1, s2)) / max;
}

export async function listAprendizajes({ proyectoId = null } = {}) {
  const data = await kv.get(KEY);
  const todos = Array.isArray(data) ? data : [];
  return proyectoId ? todos.filter((a) => a.proyectoId === proyectoId) : todos;
}

/**
 * Guarda un aprendizaje, salvo que ya haya uno casi idéntico.
 *
 * La deduplicación es por texto, no por significado: "el aglomerante X es caro"
 * y "el ligante X sale mucho" pasan como distintos. Es una limitación conocida
 * y aceptada — atraparlo bien requeriría embeddings, que no hay en el stack.
 */
export async function addAprendizaje({
  contenido,
  proyectoId = null,
  experimentoId = null,
  impacto = 'medio',
  confianza = 0.7,
  origen = 'conversación',
}) {
  const texto = String(contenido ?? '').trim();
  if (!texto) throw new Error('El aprendizaje no puede estar vacío.');

  const actuales = await listAprendizajes();

  // Solo se compara dentro del mismo proyecto: el mismo hecho puede ser un
  // aprendizaje distinto en dos corridas diferentes.
  const duplicado = actuales.find(
    (a) => a.proyectoId === proyectoId && similitud(texto, a.contenido) >= SIMILARITY_THRESHOLD,
  );
  if (duplicado) return duplicado;

  const nuevo = {
    id: generateId(),
    contenido: texto,
    proyectoId,
    experimentoId,
    impacto,       // 'alto' | 'medio' | 'bajo'
    confianza,     // 0–1
    origen,        // 'conversación' | 'documento' | 'registro' | 'informe'
    createdAt: new Date().toISOString(),
  };

  // Más nuevo primero: es lo que se recorta cuando hay que truncar para el prompt.
  await kv.set(KEY, [nuevo, ...actuales].slice(0, MAX_APRENDIZAJES));
  return nuevo;
}

export async function deleteAprendizaje(id) {
  const actuales = await listAprendizajes();
  await kv.set(KEY, actuales.filter((a) => a.id !== id));
}

/**
 * Búsqueda por palabras (RF-17).
 *
 * Cuenta coincidencias de substring, igual que `search_archive` de Aria. No
 * entiende sinónimos: buscar "aglomerante" no encuentra "ligante". Alcanza para
 * el volumen actual; si queda corto, el reemplazo es búsqueda full-text de
 * Postgres, que sí maneja stemming en español.
 */
export async function buscarAprendizajes(consulta, { proyectoId = null, limit = 10 } = {}) {
  const palabras = String(consulta ?? '')
    .toLowerCase()
    .split(/\s+/)
    .filter((p) => p.length > 3);

  if (!palabras.length) return [];

  const candidatos = await listAprendizajes({ proyectoId });

  return candidatos
    .map((a) => {
      const texto = a.contenido.toLowerCase();
      const score = palabras.reduce((acc, p) => acc + (texto.includes(p) ? 1 : 0), 0);
      return { ...a, score };
    })
    .filter((a) => a.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
}

/**
 * Aprendizajes agrupados por proyecto, para detectar lo que se repite entre
 * corridas (RF-16). Devuelve el material; el cruce lo hace el modelo.
 */
export async function aprendizajesPorProyecto() {
  const todos = await listAprendizajes();

  return todos.reduce((acc, a) => {
    const clave = a.proyectoId ?? 'sin_proyecto';
    (acc[clave] ??= []).push({ contenido: a.contenido, impacto: a.impacto, id: a.id });
    return acc;
  }, {});
}
