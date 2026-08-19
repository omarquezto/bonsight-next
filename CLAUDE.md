# Bonsight Next — Guía de desarrollo

## Visión general

Monorepo de Bonsight. Este documento cubre **solo los dos productos de IA**:

- **Kai** (`kai.bonsight.co`) — Consultor estratégico. Aprende el negocio del cliente por conversación, workshops en vivo, fichas autogestionadas, documentos y reuniones telefónicas. Construye un Business Profile en Redis.
- **Aria** (`aria.bonsight.co`) — Partner de Business Intelligence. Analiza datos de fuentes conectadas (GA4, Search Console, Google Ads, Notion, bases externas), genera presentaciones visuales y lleva el pipeline workshop → sprint hasta Notion.

Ambos son multi-tenant: el tenant es un segmento de path (`/kai/[tenant]/`, `/aria/[tenant]/`).

> El repo también contiene el sitio de marketing i18n (`app/[locale]/**`), `/quiniela` (app de quiniela mundial) y `/proposals` (micrositios de propuestas). **Fuera del alcance de este documento.**

---

## Stack

- **Framework**: Next.js **16** App Router (no Pages Router)
- **Estilos**: CSS puro, un archivo por superficie — no hay CSS modules ni Tailwind
- **IA**: Anthropic `claude-sonnet-4-6` (razonamiento) + `claude-haiku-4-5-20251001` (tareas baratas: títulos, artifacts, extracción de PDFs, compresión de historial). OpenAI `whisper-1` para transcripción de voz
- **Persistencia**: Redis vía Upstash (`@upstash/redis`) — **no hay base de datos SQL propia**
- **Deploy**: Vercel

---

## Routing y subdominios — `proxy.js`

**El middleware se llama `proxy.js` y exporta `proxy(request)`**, no `middleware()`. Next.js 16 renombró `middleware.ts` → `proxy.ts`. Si buscás `middleware.js` no lo vas a encontrar.

| Host | Comportamiento |
|---|---|
| `kai.*` | `/login` → rewrite a `/kai/login` (siempre accesible). `/` y `/admin*` → verifica cookie `kai_auth` contra `sha256(KAI_ACCESS_CODE)`; si falla, rewrite a `/kai/login`. Cualquier otro path → rewrite a `/kai{pathname}` (la auth per-tenant se resuelve a nivel de page) |
| `aria.*` | Idéntico, con `ARIA_ACCESS_CODE` / cookie `aria_auth` → `/aria/*` |
| resto | Routing de locale (`es`/`en`, default `en`) del sitio de marketing |

El `matcher` excluye: `api`, `aria`, `kai`, `quiniela`, `proposals`, `assets`, `_next/*` y estáticos. Es decir, **el proxy no corre sobre `/api/*`** — toda la auth de API se hace dentro de cada route.

---

## Sistema de Auth

Cuatro cookies, todas `httpOnly`, valor = sha256 hex del código de acceso:

| Cookie | Valor esperado | Scope | Se setea en |
|---|---|---|---|
| `kai_auth` | `sha256(KAI_ACCESS_CODE)` | Kai global (equipo interno) | `app/kai/login/page.jsx` |
| `kai_auth_{tenant}` | `sha256(meta.accessCode)` | Un solo tenant de Kai | `app/kai/[tenant]/page.jsx` — **y también `app/aria/[tenant]/page.jsx`** |
| `aria_auth` | `sha256(ARIA_ACCESS_CODE)` | Aria global | `app/aria/login/page.jsx` |
| `aria_auth_{tenant}` | `sha256(meta.accessCode)` | Un solo tenant de Aria | `app/aria/[tenant]/page.jsx` |

### Helpers

```js
// lib/kai/auth.js
isKaiAuthorized()                              // solo cookie global kai_auth
isTenantAuthorized(tenant, accessCode)         // solo cookie del tenant
isKaiOrTenantAuthorized(tenant, accessCode)    // cualquiera de las dos — lo usa el chat de Kai
isAuthorizedForTenant(tenant)                  // global O tenant; carga accessCode desde meta

// lib/aria/auth.js
isAuthorized()                                 // solo cookie global aria_auth
isAuthorizedForTenant(tenant)                  // global O aria_auth_{tenant}
```

**Reglas de uso**:

```js
// Routes app/api/kai/[tenant]/* → aceptan cliente externo
import { isAuthorizedForTenant } from '@/lib/kai/auth';
const { tenant } = await params;
if (!(await isAuthorizedForTenant(tenant))) return Response.json({ error: 'No autorizado.' }, { status: 401 });

// Routes de admin global (/api/kai/route.js, debug, cleanup, suggestions, transversals)
import { isKaiAuthorized } from '@/lib/kai/auth';
if (!(await isKaiAuthorized())) return Response.json({ error: 'No autorizado.' }, { status: 401 });

// Routes app/api/aria/[tenant]/* → todos usan
import { isAuthorizedForTenant } from '@/lib/aria/auth';
```

### Dos cosas que hay que saber

1. **Kai y Aria comparten el `accessCode` del tenant.** `lib/aria/auth.js` importa `getTenantMeta` de `lib/kai/tenants.js`. No son sistemas separados: loguearse en Aria de un tenant también otorga acceso a Kai de ese tenant (la page de Aria setea las dos cookies explícitamente).
2. **Tenant sin `accessCode` = tenant abierto.** Tanto `isAuthorizedForTenant` de Kai como el de Aria devuelven `true` cuando `meta.accessCode` es falsy. No es un bug, es el modo "sin código", pero hay que tenerlo presente al crear tenants.

---

## Estructura de archivos

```
proxy.js                              ← middleware (routing por subdominio + locale)

app/kai/
  layout.jsx                          ← carga app/kai/kai.css
  page.jsx                            ← chat global (legacy, gpt-4o-mini)
  login/page.jsx                      ← login global (KAI_ACCESS_CODE)
  kai.css                             ← TODOS los estilos de Kai (4736 líneas)
  [tenant]/
    page.jsx                          ← guard + login inline per-tenant
    KaiClientView.jsx      ⚠ 2267 L   ← shell: sidebar + 8 secciones
    KaiClientChat.jsx        1302 L   ← chat (voz, adjuntos, cards inline, reuniones)
    DemoChatPlayer.jsx        467 L   ← replay scripteado para tenants isDemo
  activity/
    activity.css                      ← prefijo act-
    [code]/
      page.jsx                        ← join público por código (sin cookie)
      ActivityParticipantChat.jsx     ← app del participante
  admin/
    admin.css                         ← prefijos admin- / costs-
    AdminShell.jsx                    ← sidebar + alta de cliente
    page.jsx                          ← dashboard global
    costs/page.jsx                    ← costos IA del mes
    [tenant]/
      TenantDetail.jsx     ⚠ 2391 L   ← 8 tabs de admin por tenant
  components/                         ← KaiChat, KaiMessage, KaiAvatar,
                                        ActivityDashboardCard, MeetingAnalysisCard,
                                        ProfilePlanCard, HypothesisGrid,
                                        InfoCard3Col, TransferCard

app/aria/
  layout.jsx                          ← carga app/aria/aria.css
  page.jsx                            ← chat global single-tenant (legacy)
  login/page.jsx                      ← login global (ARIA_ACCESS_CODE)
  aria.css                            ← todos los estilos de Aria (5024 líneas)
  [tenant]/
    page.jsx                          ← guard + login inline (setea 2 cookies)
    AriaClientTenant.jsx     1237 L   ← 3 tabs: Chat / Activities / Sprints
    AriaDocumentCard.jsx
    board/page.jsx                    ← sprint board standalone
  admin/
    AriaAdminShell.jsx
    page.jsx
    [tenant]/AriaAdminDetail.jsx 1150 L ← Intelligence Sources + bases externas
  components/                         ← 20 componentes de presentación:
                                        AnalysisPresentation, AdvisoryPresentation,
                                        WorkshopCanvasPresentation ⚠ 1172 L,
                                        SprintBoardPresentation 861 L,
                                        SprintTriagePresentation, SprintDraftReviewPresentation,
                                        GroupFusionPresentation, IntelligencePanel,
                                        Sidebar, KpiGrid, TrendChart, InsightsList, …

app/api/kai/
  route.js                            ← chat legacy single-tenant (OpenAI)
  tenants/route.js                    ← CRUD de tenants  ⚠ sin auth (ver Deuda técnica)
  transcribe/route.js
  activity/[code]/                    ← endpoints públicos del participante:
    join · status · chat · draft · draft/submit
  [tenant]/
    route.js               ⚠ 1151 L   ← EL CEREBRO DE KAI (POST/PATCH/GET)
    transcribe · session · sessions · context · confirm-participant
    participants · learnings · active-priorities · summary
    debug · cleanup · diagnosis · executive-summary · transversals · suggestions
    activities/[activityId]/          ← start · start-question · advance · duration · finish · status
    knowledge-sources/                ← list/add · [id] · [id]/process · upload
    drive/                            ← config · files · check-updates
    meetings/                         ← analyze · call · status · calls · calls/reprocess
                                        knowledge · knowledge-queue · tasks · calendar
                                        twiml · recording-callback  (webhooks Twilio, sin cookie)
    intelligence-sources/             ← config + validate de ga4/search-console/google-ads/notion

app/api/aria/
  route.js · investigations/          ← legacy single-tenant
  [tenant]/
    route.js               ⚠ 1691 L   ← EL CEREBRO DE ARIA (loop agéntico, 17 tools)
    transcribe · board · databases · generate-document
    investigations/[id]/              ← canvas · ficha · ficha-order
                                        group-fusion(+/start) · sprint-triage(+/start)
                                        sprint-draft(+/start, +/confirm)

lib/kai/    (24 módulos)
  auth · tenants · memory · learnings · participants · scoring · artifacts
  intelligenceSources · suggestions · activePriorities · bic · usage
  activities · activityPrompt · ficha · knowledgeSources · googleDrive
  meetings · meetingCapture · meetingAnalysis · calendar · demoScripts

lib/aria/   (20 módulos)
  auth · memory · prompts · summarize · clientProfile · markdown.jsx · AriaAvatar.jsx
  ga4 · searchConsole · googleAds · notion · databases · activities
  board · sprintMetrics · sprintDraft · groupFusion · fichaOrder
  generators/  ← pdf.jsx · excel.js · gtm.js · fichaPdf.jsx · workshopCanvas.jsx
```

⚠ = archivo grande, leer por rangos (`Read` con `offset`/`limit`) en vez de completo.

---

## Cómo funciona Kai

**Kai NO usa tool-use de Anthropic.** Hace **un solo llamado** a Claude y parsea marcadores de texto de la respuesta. Toda la lógica de extracción vive en `app/api/kai/[tenant]/route.js:69-151`.

Flujo del `POST /api/kai/[tenant]`:

1. Auth con `isKaiOrTenantAuthorized(tenant, meta.accessCode)`
2. Carga Business Profile, conversaciones previas, sugerencias pendientes de Aria y el knowledge digest
3. `buildSystemPrompt(tenantName, businessProfile, previousConvs, pendingSuggestions, knowledgeDigest)` — incluye los gaps por área calculados con `AREA_CHECKS` + `estimateAreaMinutes`
4. Un llamado a `claude-sonnet-4-6`, `MAX_TOKENS = 1000`
5. Se parsean los marcadores, se limpia el texto y se persiste
6. `after()` → `trackUsage` + persistencia diferida

### Protocolo de marcadores

| Marcador | Formato | Qué dispara |
|---|---|---|
| `[KAI_UPDATE]…[/KAI_UPDATE]` | JSON | `applyKaiUpdates` → `updateBusinessProfile` (dot-notation, arrays append-only con dedup, stakeholders mergeados por nombre normalizado) |
| `[KAI_LEARNING]…[/KAI_LEARNING]` | JSON | `addLearning` |
| `[KAI_VALIDATE:id]` | inline | `updateSuggestionStatus` + `applySuggestionToProfile` (valida una sugerencia de Aria) |
| `[KAI_SESSION_START]…[/…]` | JSON | Card "plan de la sesión" en el chat |
| `[KAI_AREA]…[/KAI_AREA]` | JSON | Área que se está explorando (los 6 dots del header) |
| `[KAI_CHECKPOINT]…[/…]` | JSON | `saveConversationCheckpoint` (risks/opportunities/areas, deduplicados) |
| `[ACTIVITY_DRAFT]…[/…]` | JSON | `createActivityDraft` / `updateActivityDraft` |
| `[ACTIVITY_LOCK]…[/…]` | JSON | `lockActivity` → genera el código de join |
| `<kai-component type="…">…</…>` | JSON | Card genérica renderizada en el chat |

**Greeting**: el primer mensaje siempre es el centinela `{ role: 'user', content: '__greeting__' }`. Kai responde con un saludo contextual y reconoce al participante si hay historial.

### Subsistemas de Kai

**Business Profile + scoring** — `lib/kai/scoring.js`. 6 áreas (`negocio`, `operaciones`, `tecnologia`, `finanzas`, `marketing`, `personas`). Fórmula por área: `70% * (campos del perfil completos) + min(30, learnings * 15)`.

**Learnings** — `lib/kai/learnings.js`. Se guardan más nuevos primero, con supresión de casi-duplicados por similitud Levenshtein normalizada, `SIMILARITY_THRESHOLD = 0.78`.

**Participantes + artifacts** — `lib/kai/participants.js` mantiene el roster (`known_participants`, dedup por primer nombre en minúsculas, se queda con el nombre más completo). `lib/kai/artifacts.js` genera con Haiku los insights por participante y los patrones **transversales** (requieren ≥2 participantes) y los cachea.

**Activities / Workshops** — `lib/kai/activities.js`. Dos modos:
- `broadcast` — el organizador maneja el ritmo desde `ActivityDashboardCard` (Iniciar workshop → Iniciar pregunta N → Siguiente → Finalizar)
- `self_paced` — cada persona avanza sola; el chat encadena ack + siguiente pregunta

Constantes: máx 20 participantes, duración por pregunta 10–1800s (`DEFAULT_QUESTION_DURATION_SECONDS = 120`), código con formato `TENANT-AB3X` (alfabeto sin caracteres ambiguos) y **TTL de 14 días** desde el lock.

La página `/kai/activity/[code]` es **pública: el código ES la credencial**, no hay cookie. Los endpoints `app/api/kai/activity/[code]/*` identifican al usuario por el `participantId` que `join` devolvió.

**Fichas** — `lib/kai/ficha.js`. `FICHA_TEMPLATE` son 5 preguntas fijas (objetivo, problema, prioridad, éxito, restricciones). `startFichaForGroup()` crea una activity `self_paced` ligada a `{investigationId, questionId, groupId}` del canvas de Aria; `consolidateFicha()` fusiona todas las respuestas en una ficha coherente con Sonnet.

**Reuniones** — tres módulos encadenados:
- `lib/kai/calendar.js` — Google Calendar v3 con **domain-wide delegation** impersonando `kai@bonsight.co`; extrae link de Meet y números/PIN de dial-in
- `lib/kai/meetingCapture.js` — Twilio llama al dial-in, graba, descarga, transcribe con Whisper **troceando bajo el límite de 25MB**, y guarda `kai:meeting_call:{callSid}` (TTL 30 días)
- `lib/kai/meetingAnalysis.js` — Sonnet extrae `{hasSubstantiveContent, summary, decisions, tasks, knowledge, contradictions}`. Confianza `alta/media/baja` → `0.9/0.6/0.3`. El conocimiento entra como `status: 'pending'` a una cola de revisión en el admin

Los webhooks `meetings/twiml` y `meetings/recording-callback` no llevan cookie (los llama Twilio). `twiml` usa `<Record timeout="0">` a propósito: sin eso, un silencio fragmentaba la llamada en decenas de grabaciones.

**Knowledge sources + Drive** — `lib/kai/knowledgeSources.js` guarda raw → contenido extraído → un digest consolidado (`MAX_DIGEST_CHARS = 40000`) que se inyecta al system prompt. `lib/kai/googleDrive.js` lista carpetas recursivamente hasta 5 niveles; Docs/Sheets/Slides se exportan y los PDFs se mandan a Haiku como bloque `document`.

**BIC** — `lib/kai/bic.js`. `buildBIC(tenant)` arma el "Business Intelligence Context" (perfil + learnings + digest + prioridades activas + activities terminadas + cobertura/gaps). **Es lo que Aria consume como contexto del negocio.**

**Usage / costos** — `lib/kai/usage.js`. `trackUsage()` incrementa hashes `ai_usage:*` por producto/tenant/feature y guarda los últimos 1000 eventos. La tabla de precios (USD por 1M tokens) vive ahí.

---

## Cómo funciona Aria

**Aria sí usa tool-use real.** `POST /api/aria/[tenant]` corre un loop agéntico con `MAX_ITERATIONS = 3`; si se agotan las iteraciones sin presentación, hay un "forced response" de rescate en la última.

- `summarizeIfNeeded` (`lib/aria/summarize.js`) comprime el historial cuando supera 12 mensajes: conserva los últimos 5 + un par sintético de resumen, generado con Haiku
- El prompt estático se cachea con `cache_control: { type: 'ephemeral', ttl: '1h' }` (`lib/aria/prompts.js`); el bloque dinámico (fecha + contexto de investigación) va aparte

### Las 17 tools

| Grupo | Tools |
|---|---|
| **Datos** | `query_ga4`, `query_search_console`, `query_google_ads`, `query_database`, `query_notion`, `search_archive`, `get_activity_results` |
| **Presentación** | `present_analysis`, `present_advisory`, `present_workshop_canvas`, `present_sprint_board`, `present_sprint_draft`, `present_group_fusion` |
| **Documentos** | `generate_gtm_container`, `generate_measurement_excel`, `generate_measurement_pdf` |
| **Memoria** | `save_session_memory` |

Regla del prompt: después de cualquier `query_*` de analytics, llamar `present_analysis` es **obligatorio** — responder con markdown plano cuando hay datos se considera una falla.

### Bloques de texto de Aria

- `[ARIA_TOPICS]…[/ARIA_TOPICS]` — chips de seguimiento sugeridos
- `[ARIA_SUGGESTION]…[/ARIA_SUGGESTION]` — hechos detectados que faltan en el Business Profile; se encolan en `kai:{tenant}:aria_suggestions` para que Kai los valide

### Pipeline Workshop → Sprint

Es la parte más nueva y la menos evidente leyendo el código suelto:

```
Kai activity (broadcast) → respuestas de los participantes
  ↓ present_workshop_canvas          clustering en grupos, uno por pregunta
  ↓ group fusion                     merge cross-question (fuerte / débil) + preview
  ↓ ficha por grupo                  activity self_paced de Kai (5 preguntas)
  ↓ consolidateFicha                 fusión de respuestas con Sonnet
  ↓ ficha-order                      orden de lanzamiento sugerido
  ↓ sprint triage                    cuadrante valor / esfuerzo
  ↓ sprint draft                     tareas propuestas por grupo
  ↓ confirm (por grupo)              escribe en Notion: Proyecto / Iniciativa / Tareas / Sprint
  ↓ sprint board                     kanban Notion; cierre congela métricas
```

Cada paso "pesado" tiene un par de endpoints `/start` + generación, y `maxDuration` explícito (60s triage y fusion, 120s draft).

**Todas las mutaciones del canvas van por un solo endpoint**: `PATCH /api/aria/[tenant]/investigations/[id]/canvas` con un campo `action` — `rename_group`, `delete_group`, `merge_groups`, `merge_groups_cross_question`, `create_group`, `create_item`, `move_item`, `comment_item`, `update_group_meta`, `undo`, `revert_groups`. El undo guarda 5 niveles por pregunta. El grupo especial `__sin_agrupar__` absorbe los items de un grupo borrado.

---

## Redis — mapa de keys

Cliente: `@upstash/redis` (`KV_REST_API_URL` / `KV_REST_API_TOKEN`). **Casi todo es un string JSON** escrito con `kv.set` (Upstash serializa solo). Los sorted sets son únicamente los índices.

### Kai — tenant y perfil

| Key | Tipo | Contenido | Definida en |
|---|---|---|---|
| `kai:tenants` | string (array) | Registro de slugs | `lib/kai/tenants.js` |
| `kai:{t}:meta` | string | name, slug, country, industry, status, accessCode, isDemo | `lib/kai/tenants.js` |
| `kai:{t}:profile` | string | **Business Profile** | `lib/kai/tenants.js` |
| `kai:{t}:active_priorities` | string (array) | "Lo que importa esta semana" | `lib/kai/activePriorities.js` |

### Kai — conversaciones

| Key | Tipo | Contenido |
|---|---|---|
| `kai:{t}:conversations` | **sorted set** | Índice, score `Date.now()` |
| `kai:{t}:conversation:{id}:meta` | string | Título, área, participante confirmado |
| `kai:{t}:conversation:{id}:messages` | string (array) | Historial completo |
| `kai:{t}:conversation:{id}:checkpoint_summary` | string | `{risks[], opportunities[], areas[]}` acumulado |
| `kai:{t}:discovery_status` | string | Estado del discovery |

### Kai — conocimiento

| Key | Tipo | Contenido |
|---|---|---|
| `kai:{t}:learnings` | string (array) | Learnings, **más nuevo primero** (no es sorted set) |
| `kai:{t}:known_participants` | string (array) | Roster de personas |
| `kai:{t}:participant_insights` | string | Cache de artifacts por participante |
| `kai:{t}:transversal_learnings` | string (array) | Patrones cross-participante |
| `kai:{t}:knowledge_sources` | **sorted set** | Índice de documentos |
| `kai:{t}:knowledge_source:{id}:meta` / `:content` / `:raw` | string | Metadata / texto extraído / raw |
| `kai:{t}:knowledge:digest` | string | Digest consolidado (≤40k chars) |
| `kai:{t}:drive:config` | string | `{folderId, folderName, connectedAt}` |

### Kai — activities

| Key | Tipo | Contenido |
|---|---|---|
| `kai:{t}:activities` | **sorted set** | Índice |
| `kai:{t}:activity:{id}:meta` | string | Estado, modo, código, pregunta actual, `source` |
| `kai:{t}:activity:{id}:template` | string (array) | Preguntas congeladas al hacer lock |
| `kai:activity_code:{CODE}` | string · **TTL 14d** | `{tenant, activityId}` — **global, no lleva tenant en la key** |
| `kai:{t}:activity:{id}:participants` | **sorted set** | Índice |
| `kai:{t}:activity:{id}:participant:{pid}:meta` | string | Nombre, estado, timestamps |
| `…:participant:{pid}:answers` / `:views` / `:draft` | string | Respuestas / tiempos de vista / borrador multi-respuesta |

### Kai — reuniones y caches

| Key | Tipo | Contenido |
|---|---|---|
| `kai:{t}:meetings` | string (array) | Índice de análisis |
| `kai:{t}:meeting_calls` | string (array) | Todo intento de llamada Twilio |
| `kai:meeting_call:{callSid}` | string · **TTL 30d** | Estado de la llamada — global, `tenant` va como campo |
| `kai:{t}:summary` / `:diagnosis` / `:executive_summary` | string | Caches generados con Claude |

### Aria

| Key | Tipo | Contenido |
|---|---|---|
| `aria:{t}:investigations` | **sorted set** | Índice |
| `aria:{t}:investigation:{id}:meta` | string | Título, emoji, área, estado, tags, owner |
| `aria:{t}:investigation:{id}:messages` | string (array) | Historial; los mensajes cargan `presentation`/`advisory`/`canvas`/`board`/… |
| `aria:{t}:metrics` | **list** | Telemetría del loop (LTRIM 2000) |
| `aria:{t}:db_sources` | string (array) | Conexiones a bases externas + schema cacheado |
| `aria:{t}:sprint_metrics:{sprintId}` | string | Snapshot congelado al cerrar el sprint |

Nota: en los routes legacy (`app/api/aria/route.js`) el segmento `{tenant}` es la constante `BUSINESS_ID = 'bonsight'`.

### Usage

Hashes con campos `cost`, `input_tokens`, `output_tokens`, `calls`:
`ai_usage:{YYYY-MM}:total` · `:{product}` · `:{product}:feature:{feature}` · `:{product}:{tenant}` · `:{product}:{tenant}:{feature}` · `ai_usage_daily:{tenant}:{YYYY-MM-DD}`. Más `ai_usage_events:{tenant}` (list, últimos 1000).

### TTLs

Solo hay **dos** en Kai/Aria:

| Key | TTL | Constante |
|---|---|---|
| `kai:activity_code:{CODE}` | 14 días | `CODE_TTL_SECONDS` (`lib/kai/activities.js`) |
| `kai:meeting_call:{callSid}` | 30 días | `CALL_META_TTL_SECONDS` (`lib/kai/meetingCapture.js`) |

Todo lo demás es permanente.

---

## Formas de datos

### Business Profile — `kai:{t}:profile`

```js
{
  general:      { industry, model, country, size, digitalMaturity },
  objectives:   { shortTerm: [], mediumTerm: [], longTerm: [] },
  pains: [], risks: [], opportunities: [],
  kpis: [], technology: [], processes: [], initiatives: [], decisions: [],
  stakeholders: [ { name, roles: [], notes } ],   // entradas viejas pueden ser strings
  recommendations: []                             // solo lo escribe suggestions.js
}
```

Base en `EMPTY_PROFILE` (`lib/kai/tenants.js`). Los arrays son append-only con dedup por `includes`. Los stakeholders se mergean por nombre normalizado uniendo roles (`resolveStakeholder`). `updateBusinessProfile` hace `deepMerge` recursivo — **los arrays se reemplazan enteros, los objetos se fusionan**.

### Learning

```js
{ id, content, impact: 'alto'|'medio'|'bajo', confidence: 0..1,
  area: 'negocio'|'operaciones'|'tecnología'|'finanzas'|'marketing'|'personas'|null,
  source: 'conversación'|'documento'|'aria'|'reunión',
  conversationId, createdAt }
```

### Activity

```js
// meta
{ id, tenant, name, objective, type, description,
  status: 'draft'|'ready'|'active'|'finished',
  code, currentQuestionIndex, mode: 'broadcast'|'self_paced',
  source: { investigationId, questionId, groupId } | null,
  currentQuestionStartedAt, questionDurationSeconds, createdAt, startedAt, finishedAt }

// template item
{ id: 'q1', order, text, responseType: 'single'|'multiple' }

// answer
{ items: [{ text, addedAt }], viewedAt, answeredAt, timeOnQuestionMs }
```

### Meeting analysis (embebido en un mensaje)

```js
{ hasSubstantiveContent, summary,
  decisions: [{ title, reason }],
  tasks: [{ owner, task, deadline, confidence: 'alta'|'media'|'baja',
            commitmentType: 'explicit'|'agreed'|'inferred', evidence, possibleOwners: [] }],
  knowledge: [{ statement, area, confidence, status: 'pending' }],
  contradictions: [{ existing, new, reason }],
  meetingTitle, analyzedAt }
```

### Workshop canvas (embebido en un mensaje de Aria) — el más complejo

```js
{
  workshopName,
  summary: { participantCount, questionCount, totalItems, groupCount },
  questions: [{
    questionId, questionText,
    groups: [{
      id, name, consolidatedText,
      itemIndexes: [0, 3, 7],            // apuntan a itemsByQuestion[questionId]
      area, responsable, involucrados: [],
      fichaActivityId, fichaCode, ficha
    }]
  }],
  itemsByQuestion:        { [questionId]: [{ index, participant, text, comment }] },
  originalGroupsByQuestion: { [questionId]: groups[] },  // para revert_groups
  historyByQuestion:      { [questionId]: snapshot[] },  // máx 5, para undo
  updatedAt
}
```

Grupo especial `__sin_agrupar__` ("Sin agrupar") — recibe los items de un grupo eliminado.

### Ficha

```js
{ objetivo, problema, prioridad, exito, restricciones,
  participantCount, participantNames: [], generatedAt }
```

### Investigation meta — `aria:{t}:investigation:{id}:meta`

```js
{ id, titulo, emoji,
  area: 'General'|'Estrategia'|'Operaciones'|'Tecnología'|'Crecimiento'|'Riesgo',
  topic, estado: 'abierta'|'pendiente'|'resuelta'|'en_seguimiento'|'archivada',
  resumen_sesion, nuevos_insights: [], decisiones_confirmadas: [],
  preguntas_abiertas: [], objetivos_actualizados: [],
  sugerencia_proxima_sesion, tags: [], owner, createdAt, updatedAt }
```

`owner` es un filtro de vista (`?usr=` en la URL), **no una frontera de auth**.

### Intelligence source — valor en `kai:{t}:intelligence_sources`

Se guarda `{ enabled, config, updatedAt, lastSync }` y se mergea al leer con `SOURCE_DEFINITIONS` para dar `{ id, label, category, evidenceLevel: 1|2|3, capabilities[], fields[], status, … }`.

IDs: siempre activas `business_profile`, `kai_conversations`, `aria_history`. Configurables `ga4` (`config.propertyId`), `search_console` (`config.siteUrl`), `google_ads` (`config.customerId`), `notion` (`config.integrationToken`). Próximamente: `bigquery`, `hubspot`, `erp`, `documents`.

---

## Integraciones externas

| Servicio | Archivo | Auth | Env vars |
|---|---|---|---|
| Anthropic | en todos lados | API key | `ANTHROPIC_API_KEY` |
| OpenAI Whisper | `lib/kai/meetingCapture.js`, routes `transcribe` | API key | `OPENAI_API_KEY` |
| GA4 | `lib/aria/ga4.js` | Service account | `GOOGLE_SERVICE_ACCOUNT_JSON` |
| Search Console | `lib/aria/searchConsole.js` | Service account | `GOOGLE_SERVICE_ACCOUNT_JSON` |
| **Google Ads** | `lib/aria/googleAds.js` | **OAuth2 refresh token (NO service account)** — REST v18 + GAQL | `GOOGLE_ADS_CLIENT_ID`, `_CLIENT_SECRET`, `_REFRESH_TOKEN`, `_DEVELOPER_TOKEN`, `_MANAGER_CUSTOMER_ID` |
| Google Drive | `lib/kai/googleDrive.js` | Service account, scope `drive.readonly` | `GOOGLE_SERVICE_ACCOUNT_JSON` |
| **Google Calendar** | `lib/kai/calendar.js` | JWT con domain-wide delegation, `subject: kai@bonsight.co` — **var distinta** | `GOOGLE_CALENDAR_SA_JSON` |
| Notion | `lib/aria/notion.js`, `lib/aria/board.js` | Token **por tenant**, guardado en `intelligence_sources.notion.config` | — |
| Twilio | `lib/kai/meetingCapture.js` | Account SID + token | `TWILIO_ACCOUNT_SID`, `_AUTH_TOKEN`, `_PHONE_NUMBER`, `PUBLIC_BASE_URL` |
| BYO databases | `lib/aria/databases.js` | Connection string por fuente | — (guardadas en Redis) |

Notion usa **dos API versions**: `2022-06-28` por defecto y `2025-09-03` para `/data_sources/*` (sprint board).

BYO databases soporta postgres (`pg`), mysql/mariadb (`mysql2`), redis (`ioredis`) y BigQuery. Timeout 8s, tope 200 filas.

---

## Variables de entorno

Todas van en Vercel → Settings → Environment Variables. **`.env.example` está incompleto** — esta lista es la real:

```
# IA
ANTHROPIC_API_KEY
OPENAI_API_KEY

# Redis (Upstash)
KV_REST_API_URL
KV_REST_API_TOKEN
KV_REST_API_READ_ONLY_TOKEN
KV_URL

# Acceso
KAI_ACCESS_CODE            ← código global de Kai (admin)
ARIA_ACCESS_CODE           ← código global de Aria (falta en .env.example)
ALLOWED_TENANTS            ← "bonsight,sesuveca,vivahogar" (vacío = todos)

# Google
GOOGLE_SERVICE_ACCOUNT_JSON  ← GA4, Search Console, Drive
GOOGLE_CALENDAR_SA_JSON      ← Calendar (delegación domain-wide) — falta en .env.example
GOOGLE_ADS_CLIENT_ID         ← falta en .env.example
GOOGLE_ADS_CLIENT_SECRET     ← falta
GOOGLE_ADS_REFRESH_TOKEN     ← falta
GOOGLE_ADS_DEVELOPER_TOKEN   ← falta
GOOGLE_ADS_MANAGER_CUSTOMER_ID ← falta (opcional)

# Twilio (reuniones) — todas faltan en .env.example
TWILIO_ACCOUNT_SID
TWILIO_AUTH_TOKEN
TWILIO_PHONE_NUMBER
PUBLIC_BASE_URL            ← base de los webhooks; cae a VERCEL_URL
```

---

## CSS — convenciones

Cinco archivos, sin módulos ni Tailwind. Cada superficie tiene el suyo y sus prefijos:

| Archivo | Líneas | Prefijos |
|---|---|---|
| `app/kai/kai.css` | 4736 | `kcv-` (KaiClientView), `kai-` (chat, reuniones, activity dashboard), `ks-` (knowledge sources), `kdp-` (demo player) |
| `app/aria/aria.css` | 5024 | `aria-` — incluye `aria-canvas-`, `aria-ficha-`, `aria-sd-` (sprint draft), `aria-triage-`, `aria-fusion-`, `aria-board-`, `aria-intel-` |
| `app/kai/admin/admin.css` | 1711 | `admin-`, `costs-`/`cost-` |
| `app/kai/activity/activity.css` | 278 | `act-` |
| `app/globals.css` | 864 | sitio de marketing (fuera de alcance) |

- **No crear archivos CSS por componente.** Todo lo de Kai va a `kai.css`, todo lo de Aria a `aria.css`
- Mobile: media queries en `@media (max-width: 768px)` al final del archivo
- Paleta Kai: `--kai-bg: #0D1117`, `--kai-green: #20C997`, `--kai-surface: #1F2937`
- Paleta Aria: acento `#7C3AED` / `#6B4FE8`, ver variables en `aria.css`
- Usar `100dvh` (no `100vh`) en mobile. Además hay `--kai-bottom-offset` / `--aria-bottom-offset` seteadas desde `visualViewport` para sobrevivir la toolbar de iOS Safari

---

## Patrones importantes

### `params` es una Promise

```js
export async function GET(req, { params }) {
  const { tenant } = await params;
}
```

### `after()` para trabajo post-respuesta

```js
import { after } from 'next/server';
after(() => trackUsage({ tenant, product: 'kai', feature: 'chat', ... }));
```

Se usa para tracking, persistencia diferida y procesamiento de grabaciones de Twilio (el webhook responde 200 al instante y procesa después).

### `maxDuration` explícito en routes largos

```js
export const maxDuration = 300;  // reprocess de grabaciones, recording-callback
export const maxDuration = 120;  // sprint-draft
export const maxDuration = 60;   // sprint-triage, group-fusion, ficha-order
```

### Aislamiento multi-tenant

El aislamiento es **solo por prefijo de key**. No hay chequeo después de leer: si el guard de auth pasa, la key con ese tenant se lee entera. Excepciones que no llevan tenant en la key: `kai:tenants`, `kai:activity_code:{CODE}` (se resuelve solo por código) y `kai:meeting_call:{callSid}` (el tenant se verifica a mano en `reprocessCall`).

### `ALLOWED_TENANTS` filtra solo el listado

`listTenantSlugs()` (`lib/kai/tenants.js`) aplica el allow-list. **`getTenantMeta()` y `getBusinessProfile()` no lo consultan** — un slug fuera de la lista sigue siendo accesible si lo pedís directo.

### Commits a producción

Siempre preguntar qué cambios incluir antes de `git commit && git push`. Kai y Aria tienen cambios separados y se despliegan juntos, pero hay dependencias entre archivos.

**Nunca commitear routes de Aria sin verificar sus libs.** `app/api/aria/[tenant]/route.js` depende de `lib/aria/ga4.js`, `googleAds.js`, `searchConsole.js`, `notion.js`, `board.js`, `databases.js` y `generators/*`. Si va el route, van los libs.

---

## Deuda técnica conocida

Documentada, no resuelta. Tenerla presente al tocar estas zonas:

**Routes sin guard de auth:**
- `app/api/kai/tenants/route.js` — `GET`/`POST`/`PATCH` sin ningún guard. Permite listar, crear y mutar tenants **incluido el `accessCode`**, que es la credencial per-tenant
- `app/api/kai/[tenant]/sessions/route.js` — `GET` sin guard. Devuelve transcripciones completas de cualquier slug
- `app/api/kai/[tenant]/diagnosis/route.js` y `executive-summary/route.js` — el `POST` pide `isKaiAuthorized()`, el `GET` no pide nada

**Otros:**
- Los webhooks de Twilio no validan la firma de Twilio (`X-Twilio-Signature`)
- `next`, `react` y `react-dom` están en `"latest"` en `package.json` — los builds no son reproducibles
- Árbol pre-i18n muerto: `app/page.jsx`, `app/services/*`, `app/cases/*` son copias viejas que el redirect de locale de `proxy.js` vuelve inalcanzables
- Chats legacy single-tenant todavía vivos: `app/api/kai/route.js` (OpenAI `gpt-4o-mini`, `TENANT_ID = 'bonsight'` hardcodeado) y `app/api/aria/route.js` + `app/aria/page.jsx`
- `.env.example` incompleto (ver la sección de variables de entorno)
- `claude-opus-4-8` figura en la tabla de precios de `lib/kai/usage.js` sin ningún call site que lo use

---

## Desarrollo local

```bash
npm install
npm run dev
```

Corre en `localhost:3000`. Kai: `localhost:3000/kai/bonsight`. Aria: `localhost:3000/aria/bonsight`. Admin: `/kai/admin` y `/aria/admin`.

En local **el proxy no aplica el routing por subdominio** (el host es `localhost`), así que hay que usar los paths completos `/kai/*` y `/aria/*`.

Las variables de entorno van en `.env.local` (no commitear).

Para agregar un tenant: usar el admin de Kai en `/kai/admin` → "+ Nuevo cliente". Genera el slug, el `accessCode` y un mensaje listo para copiar y mandar al cliente.
