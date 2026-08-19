# SESUVECA — Arquitectura

**Contexto**: [sesuveca-requerimientos.md](sesuveca-requerimientos.md) · [sesuveca-decision-persistencia.md](sesuveca-decision-persistencia.md) · [sesuveca-plan-ejecucion.md](sesuveca-plan-ejecucion.md)
**Fecha**: 19/08/2026. **Revisión 2** — D1 y D2 invalidaron la propuesta original de eliminar el multi-tenant; ver §3.
**Estado**: propuesta, pendiente de aprobación.

---

## 1. Restricciones de partida

Confirmadas el 19/08/2026 (ronda 3 de [requerimientos §9](sesuveca-requerimientos.md)):

| # | Restricción | Consecuencia |
|---|---|---|
| **D1** | Cliente único, infraestructura aparte | Single-tenant **conceptual**, pero el multi-tenant existente **no se toca** — §3 |
| **D2** | Mismo repo, branch aparte | No es fork. Cambia todo el análisis de costos — §3 |
| **D3** | Login propio | Sistema de usuarios propio, sin proveedor externo |
| **D4** | Costos IA como se manejan hoy | `lib/kai/usage.js` sin cambios |

---

## 2. Corrección respecto de la revisión 1

La v1 de este doc proponía **eliminar el multi-tenant** y estimaba un ahorro de 4–6 días. **Esa cuenta era incorrecta** y se apoyaba en un supuesto que D2 descartó.

| Supuesto v1 | Realidad |
|---|---|
| Repo nuevo, se elige qué copiar | Mismo repo, branch: el código ya está |
| No copiar multi-tenant = ahorro | El multi-tenant **ya está construido y pagado**. Sacarlo es *trabajo*, no ahorro |
| Se puede rediseñar libremente | Un branch que arranca el multi-tenant genera un diff enorme contra `main`, y cada fix de `main` pasa a ser un port manual |

**Conclusión: el schema de tenants no se modifica.** SESUVECA es un tenant más: `getTenantMeta('sesuveca')`. Costo cero.

---

## 3. Multi-tenant: se conserva

SESUVECA opera como tenant `sesuveca` sobre la maquinaria existente:

- Keys de Redis con el prefijo habitual: `kai:sesuveca:*`
- `getTenantMeta` / `getBusinessProfile` sin cambios
- Cookies y guards de auth existentes siguen funcionando para las secciones que los usan

**Lo que sí es nuevo** son las tablas de Postgres (§5 de [decisión de persistencia](sesuveca-decision-persistencia.md)). Ahí sí conviene la precaución de reversibilidad: que `proyecto` sea la raíz de las FK, para que sumar `organizacion_id` más adelante sea una migración simple y no un rediseño.

---

## 4. Unificación: por omisión, no por refactor

El problema real —el usuario tiene que saltar entre `kai.*` y `aria.*` a mitad de un flujo— se resuelve sin tocar nada existente.

**Las pantallas de SESUVECA son nuevas.** Proyectos, Experimentos, Registros, Informes y Tareas no existen hoy en ninguno de los dos productos. No hay que fusionar Kai con Aria: hay que **construir las pantallas nuevas en un solo lugar y no habilitar la app separada de Aria para este cliente**.

La unificación ocurre por omisión. **Costo: cero.**

> **No se refactoriza `bonsight-next`.** Sigue con sus dos productos y sus clientes actuales. La evaluación de unificar el producto existente queda para después de que SESUVECA esté funcionando, con evidencia en lugar de teoría — ver el orden en [plan de ejecución](sesuveca-plan-ejecucion.md).

---

## 5. Navegación por capacidad

Los nombres Kai y Aria no aparecen en la UI. La navegación corresponde al trabajo:

```
Proyectos
  ├─ Experimentos
  │    ├─ Registros        captura del operador       RF-01…RF-08
  │    ├─ Informes         síntesis, anomalías        RF-09…RF-13
  │    └─ Tareas           asignación                 RF-03
  └─ Documentos            informes, libro de Petete  RF-14, RF-15

Conocimiento               aprendizajes, cruces       RF-16, RF-17
Asistente                  chat transversal
Admin                      usuarios, fuentes, costos  RF-18, RF-19
```

### Vistas por rol

Los tres roles de RF-18 no ven la misma app:

| Rol | Entra a | Ve |
|---|---|---|
| **Operador** | Registro directo | Solo sus tareas asignadas y el formulario de captura. **Sin navegación** |
| **Supervisor** | Proyecto | Todo del proyecto: registros, informes, tareas, documentos |
| **Gestión** | Panel | Estado de los 4 proyectos e informes; no asigna |

El operador entra, ve qué registrar, registra y sale. Es el patrón de `/kai/activity/[code]`, que ya funciona.

---

## 6. Diseño de la captura — condicionado por P11

P11 reveló que hoy *"mandan información de forma desordenada, distintos tipos, distintas vías"*. Dos consecuencias directas:

1. **No hay formulario existente que imitar.** Creamos el primero. Más libertad, pero mayor riesgo de adopción: los operadores no tienen un hábito que transferir, tienen uno que abandonar
2. **La captura tiene que ser tolerante, no rígida.** Un formulario estricto de 15 campos numéricos se rechaza

**Diseño resultante:**

```
Base siempre disponible:   texto libre · voz (Whisper) · foto
Encima, y creciendo:       campos estructurados, a medida que P13 los defina
```

`valores_jsonb` sostiene las dos cosas a la vez. El operador nunca queda bloqueado por un campo que no sabe llenar.

---

## 7. El agente

### Por qué es barato unificarlo

**Los marcadores de Kai son tool-use pobre.** `[KAI_UPDATE]` hace lo que haría `update_project_profile`; `[KAI_LEARNING]`, lo que haría `save_learning`. La diferencia es que se parsean con regex, sin validación de schema.

Para SESUVECA no hay que fusionar dos diseños: se parte del loop agéntico de Aria y se le arma el set de tools del dominio.

### Mapa de tools

| Grupo | Tool | Origen | Requisito |
|---|---|---|---|
| **Captura** | `start_capture_session` | ex-`activities` de Kai | RF-01, RF-03 |
| | `get_capture_results` | ex-`get_activity_results` | RF-09 |
| **Datos** | `query_experiment_records` | **nuevo** — Postgres | RF-09, RF-12 |
| | `query_tasks` | **nuevo** — Postgres | RF-03 |
| **Conocimiento** | `update_project_profile` | ex-`[KAI_UPDATE]` | — |
| | `save_learning` | ex-`[KAI_LEARNING]` | RF-16 |
| | `search_knowledge` | ex-`search_archive` | RF-17 |
| **Documentos** | `ingest_document` | ex-`knowledgeSources` | RF-14, RF-15 |
| | `generate_pdf` | ex-`generators/` | RF-13 |
| **Presentación** | `present_report` | ex-`present_analysis` | RF-10, RF-11 |
| | `present_anomalies` | **nuevo** | RF-12 |

No se copian `query_ga4`, `query_search_console` ni `query_google_ads`: son fuentes de marketing digital, sin uso en una planta de carbón.

### Prompt

Bloque estático cacheado (`cache_control: ephemeral, ttl: 1h`, como [lib/aria/prompts.js](../lib/aria/prompts.js)) + bloque dinámico con proyecto y experimento activo. La distinción "conversar para aprender" vs "analizar datos" pasa a ser énfasis del prompt, no dos aplicaciones.

---

## 8. Auth y roles (D3 — login propio)

El esquema actual —sha256 de un código compartido en cookie— **no alcanza**: RF-04 exige que cada registro tenga autor identificable, y un código compartido no identifica a nadie.

Dos niveles:

| Nivel | Quién | Mecanismo |
|---|---|---|
| **Identidad liviana** | Operadores | Código de acceso + nombre → `operadorId` persistente en localStorage. Patrón `join` de activities, ya probado |
| **Cuenta real** | Supervisores, gestión | Usuario y contraseña propios (D3) |

El operador no necesita cuenta corporativa (RF-01) pero queda identificado en cada registro (RF-04).

**Los usuarios viven en Postgres**, no en Redis: son relacionales (operador → tareas → registros) y hay que consultarlos por relación.

> Los detalles de hashing, sesión y recuperación de contraseña se definen en la etapa 2 del [plan de ejecución](sesuveca-plan-ejecucion.md). Login propio implica responsabilidad propia sobre almacenamiento de credenciales — no se improvisa.

---

## 9. Estructura del código

Branch del repo actual (D2). Las secciones nuevas conviven con las existentes sin tocarlas:

```
app/
  sesuveca/                      ← todo lo nuevo, aislado
    registro/                    captura del operador, sin navegación
    proyectos/[id]/
      experimentos/[expId]/      registros · informes · tareas
      documentos/
    conocimiento/
    asistente/
    admin/
    sesuveca.css                 un solo archivo, prefijo sv-

  api/sesuveca/
    agent/                       loop unificado
    registros/ · experimentos/ · tareas/ · usuarios/

lib/
  sesuveca/
    agent/    loop, tools, prompts
    db/       Postgres — schema, queries, migraciones
    capture/  adaptado de lib/kai/activities.js
```

Todo lo nuevo bajo `sesuveca/`. Lo existente en `app/kai/**` y `app/aria/**` no se modifica, así que el branch puede recibir merges de `main` sin conflicto.

**Reuso**: se importa directamente de `lib/kai/*` y `lib/aria/*` lo que sirve sin cambios (`fileExtract`, `knowledgeSources`, `learnings`, `generators`, `summarize`, transcripción). Lo que necesita adaptación se copia a `lib/sesuveca/` en vez de modificar el original — así no se rompe nada de los clientes actuales.

---

## 10. Qué se reusa, adapta, descarta y construye

### Se importa sin cambios

`lib/fileExtract.js` · `lib/kai/knowledgeSources.js` · `lib/kai/learnings.js` · `lib/kai/usage.js` (D4) · `lib/aria/generators/*` · `lib/aria/summarize.js` · rutas de transcripción Whisper · adjuntos con compresión

### Se copia y adapta a `lib/sesuveca/`

| Pieza | Cambio |
|---|---|
| `lib/kai/activities.js` | Base de la captura del operador |
| `lib/kai/artifacts.js` | Transversales: eje participante → **proyecto** (RF-16) |
| `lib/kai/bic.js` | `buildBIC` → `buildProjectContext`, sumando agregados de Postgres |
| `lib/kai/ficha.js` | Template fijo de 5 preguntas → configurable y **versionado** (P2, P13) |
| `lib/aria/prompts.js` | Reescritura para dominio industrial |
| Loop de `app/api/aria/[tenant]/route.js` | Base del agente, con el nuevo set de tools |

### No se usa

GA4 · Search Console · Google Ads · Notion y sprint board · reuniones y Twilio (BL-04) · chats legacy · marketing, quiniela, proposals

### Nuevo

Capa Postgres (schema, migraciones, pooling) · `query_experiment_records` · `query_tasks` · usuarios y roles · editor de template versionado · anomalías (RF-12) · shell y CSS de SESUVECA

---

## 11. Reglas de diseño no negociables

Salen de las respuestas P2, P10 y P13. Romperlas cuesta migraciones después:

1. **Template versionado desde el primer commit.** Cambiar campos con registros cargados es el escenario esperado, no la excepción
2. **El informe es una vista generada sobre los datos, nunca una estructura persistida.** Cuando aparezca el informe real de Percy (P14), cambiarlo tiene que costar horas, no una migración
3. **Cada dato tiene un solo hogar.** Nada se duplica entre Redis y Postgres (§12 de [decisión de persistencia](sesuveca-decision-persistencia.md))
4. **`proyecto` es la raíz de las FK.** Deja abierta la puerta a sumar `organizacion_id` sin rediseño
5. **Nada de `app/kai/**` ni `app/aria/**` se modifica.** Mantiene el branch mergeable con `main`

---

## 12. Costo

Corregido respecto de la revisión 1, que asumía repo nuevo:

| Concepto | Días |
|---|---|
| ~~Ahorro por eliminar multi-tenant~~ | **0** — no aplica con D2 (§2) |
| Unificación del agente | **0** — ocurre por omisión (§4) |
| Sistema de usuarios y roles (D3) | **+3 a +4** |
| **Neto sobre la estimación base** | **+3 a +4 días** |

El único costo incremental real es el sistema de usuarios, y **hace falta igual** por RF-04 y RF-18: no es consecuencia de unificar ni de la arquitectura elegida.

Desglose completo por etapa en el [plan de ejecución](sesuveca-plan-ejecucion.md).
