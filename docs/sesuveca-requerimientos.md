# SESUVECA — Herramienta de gestión de proyectos y conocimiento

**Fuente**: reunión Google Meet, 18 de agosto de 2026 (impromptu, con Percy).
**Estado**: requerimientos extraídos del transcript. No validados con el cliente todavía.

> Convención de este doc:
> - **[T]** = viene textual del transcript
> - **[T-Pn]** = decidido al responder la pregunta *n* de §9 (ver fecha ahí)
> - **[I]** = inferencia nuestra a partir del transcript — hay que confirmarla
> - **[?]** = vacío abierto, bloquea diseño
>
> §9 conserva preguntas **y** respuestas con fecha. Las respuestas son decisiones tomadas con la info disponible ese día; si cambian, se agrega fila nueva en vez de editar la vieja.

---

## 1. Problema

**[T]** El conocimiento de los proyectos se pierde. Dos causas:

1. Documentación desordenada, sin sistema centralizado
2. Falta de visibilidad diaria de lo que pasa en los experimentos

**[T]** Consecuencia medible: **los informes llegan con 15 días de retraso**. La gestión no puede decidir de forma proactiva — decide sobre datos viejos.

**[T]** Caso concreto de pérdida: en una prueba anterior de Briquetas se usó un aglomerante costoso que volvió inviable el ensayo. Ese aprendizaje no quedó registrado en ningún lado.

**[I]** El costo real no es el retraso del informe, es que un experimento corre días o semanas con una variable mal puesta antes de que alguien lo note. El retraso de 15 días es el síntoma que el cliente puede nombrar.

---

## 2. Solución pedida

**[T]** Una herramienta de IA que centralice **tres tipos de conocimiento**:

| # | Tipo | Qué es | Origen |
|---|---|---|---|
| 1 | **Ideas de proyectos** | Digitalizar el "libro de Petete" de Percy | Documento(s) existente(s) de Percy |
| 2 | **Datos de proyectos** | Datos diarios de los experimentos | Captura nueva, desde planta |
| 3 | **Conocimiento interproyectos** | Conectar los aprendizajes entre proyectos | Derivado, generado por la herramienta |

**[T]** Prioridad inmediata, lo único que se construye primero: **"herramienta de producción para proyectos"** — seguimiento diario de experimentos. Los tipos 1 y 3 vienen después.

---

## 3. Alcance del primer entregable

**[T]** Registro diario de datos de experimentos. Objetivo explícito: eliminar el retraso de 15 días.

**[T]** Bonsight se comprometió a:
- Desarrollar la herramienta de producción para proyectos
- Definir una estructura de datos para **proyectos, experimentos y tareas**

**[I]** Interpretación de esa jerarquía:

```
Proyecto            (Briquetas, Flotación del carbón, Secador con cubier, Cribado de ultrafinos)
  └─ Experimento    (una corrida / ensayo con un set de variables)
      └─ Tarea      (lo que un operador tiene que registrar hoy)
          └─ Registro diario   (los valores que el operador carga)
```

**[?]** No está confirmado si "tarea" es una asignación de trabajo (hacé X) o un formulario de captura (registrá Y). El transcript sugiere ambas cosas: *"los supervisores asignan las tareas en la herramienta → los operadores registran los datos"*.

---

## 4. Roles y flujo de trabajo

**[T]** Tres roles, con permisos distintos:

| Rol | Personas nombradas | Qué hace |
|---|---|---|
| **Operadores** | la Binorte | Registran los datos diarios de los experimentos |
| **Supervisores** | Tocta, Giancarlo | Analizan los datos y generan informes |
| **Gestión** | Percy, Julio | Acceden a los datos en tiempo real para decidir |

**[T]** Flujo:

```
Supervisor asigna tareas en la herramienta
  → Operador registra los datos (diario)
    → La herramienta sintetiza el informe
      → Gestión lee y decide
```

**[T-P6]** "la Binorte" **no es contratista externa** — es parte de la empresa. Los operadores son personal interno de SESUVECA.

**[T-P5]** N operadores, sin número fijo y **sin manejo de turnos** en v1. El alta tiene que escalar sin cargar uno por uno a mano. Turnos → BL-02.

**[T-P7]** Registran **varias veces por día**, sin restricción de frecuencia en v1. O sea: el registro es por evento, no un formulario diario que se abre y se cierra.

---

## 5. Proyectos a cubrir

| Proyecto | Estado **[T]** | Notas |
|---|---|---|
| **Briquetas** | Laboratorio completo. Planta industrial al **70%** | Caso de uso principal. Convierte polvo de antracita (bajo margen) en briquetas (alto margen) para un mercado desatendido |
| **Flotación del carbón** | Nuevo | Lava carbón con químicos, en vez del método actual por gravedad |
| **Secador con cubier** | En evaluación, **alta prioridad** | — |
| **Cribado de ultrafinos** | Relacionado | Se vinculará a los anteriores |

**[I]** Los cuatro proyectos comparten materia prima (carbón/antracita) y etapas de proceso. Ese solapamiento es exactamente lo que hace valioso el "conocimiento interproyectos" del punto 2 — un aprendizaje sobre humedad o granulometría en Briquetas probablemente aplica a Cribado.

**[T]** Briquetas es el piloto: es donde hay que capturar datos diarios ya, para no repetir la pérdida del aglomerante.

---

## 6. Seguridad y datos

**[T]** Dos requisitos explícitos:

1. **Los datos residen en los servidores de Bonsight.** No en infraestructura del cliente ni de terceros.
2. **No se comparten con modelos de IA externos.**
3. **Los nombres de las empresas se pueden anonimizar.**

> ✅ **Resuelto el 19/08/2026** (ver P1 en §9). El requisito 2 se interpreta como "no se usa para entrenar modelos y no queda retenido" — se cumple con el stack actual vía API de Anthropic. **No hace falta modelo self-hosted.**
>
> Queda como decisión revisable: si el cliente después endurece el requisito a "ningún byte sale de nuestros servidores", cambia el stack entero. La anonimización de nombres de empresa (RF-16) sigue en pie como capa adicional.

---

## 7. Requisitos funcionales

Derivados de lo anterior. Prioridad: **P0** = primer entregable, **P1** = siguiente, **P2** = después.

### Captura de datos

| ID | Requisito | Prio | Fuente |
|---|---|---|---|
| RF-01 | Un operador puede registrar datos de un experimento sin cuenta corporativa | P0 | [I] |
| RF-02 | El formulario de registro es específico por experimento. **Campos simples en v1** (texto/número/nota), editables después sin redeploy | P0 | [T-P2] |
| RF-03 | Un supervisor asigna qué se registra y quién lo registra | P0 | [T] |
| RF-04 | El registro queda con timestamp y autor | P0 | [I] |
| RF-05 | **Sin límite de frecuencia**: un operador registra tantas veces por día como haga falta | P0 | [T-P7] |
| RF-06 | Soporta N operadores, sin concepto de turno | P0 | [T-P5] |
| RF-07 | Se puede registrar por voz (planta, guantes, polvo) | P1 | [I] |
| RF-08 | Se puede adjuntar foto al registro | P1 | [I] |

### Síntesis y visibilidad

| ID | Requisito | Prio | Fuente |
|---|---|---|---|
| RF-09 | La gestión ve el estado de cada experimento en tiempo real, sin esperar informe | P0 | [T] |
| RF-10 | La herramienta sintetiza los informes automáticamente a partir de los registros | P0 | [T] |
| RF-11 | El informe sintetizado **reemplaza** al informe actual de 15 días — tiene que cubrir lo que ese informe cubre | P0 | [T-P8] |
| RF-12 | La herramienta señala anomalías / desvíos respecto de corridas anteriores | P1 | [I] |
| RF-13 | El supervisor puede exportar el informe (PDF) | P1 | [I] |

### Conocimiento

| ID | Requisito | Prio | Fuente |
|---|---|---|---|
| RF-14 | Ingesta de documentos existentes (informes de Briquetas que Percy va a compartir) | P1 | [T] |
| RF-15 | Digitalización del "libro de Petete" como base de ideas de proyecto | P1 | [T] |
| RF-16 | Detección de aprendizajes que aplican a más de un proyecto | P2 | [T] |
| RF-17 | Búsqueda sobre el histórico ("¿qué pasó la última vez que usamos ese aglomerante?") | P2 | [I] |

### Acceso

| ID | Requisito | Prio | Fuente |
|---|---|---|---|
| RF-18 | Tres niveles de permiso: operador / supervisor / gestión | P0 | [T] |
| RF-19 | Anonimización de nombres de empresa | P1 | [T] |

### Backlog — fuera de v1, decidido explícitamente

| ID | Requisito | Por qué queda afuera |
|---|---|---|
| BL-01 | Captura offline con sincronización posterior | P3 de §9 — no es necesario por ahora. Si aparece una zona sin señal en planta, esto vuelve a P0 y cambia el frontend entero |
| BL-02 | Gestión de turnos de operador | P5 de §9 — no se manejan turnos por ahora |
| BL-03 | Tipos de campo tipados (unidad, rango válido, validación) | P2 de §9 — v1 va con campos simples. Entra cuando lleguen las variables reales de Briquetas |
| BL-04 | Captura de reuniones (Twilio + análisis) | No aparece en el transcript |

---

## 8. Qué se reusa de Bonsight Next

Mapeo contra lo que ya existe en este repo. Detalle de cada pieza en [CLAUDE.md](../CLAUDE.md).

### Reuso directo, casi sin tocar

| Necesidad SESUVECA | Pieza existente | Por qué encaja |
|---|---|---|
| RF-01 — operador sin cuenta corporativa | **Activities self-paced** (`lib/kai/activities.js`) + `/kai/activity/[code]` | El código **es** la credencial, no hay cookie. Pensado exactamente para gente que entra desde su celular sin onboarding. TTL de 14 días ya está subido para uso prolongado |
| RF-18 — tres niveles de permiso | Sistema de cookies multi-tenant (`lib/kai/auth.js`) | `accessCode` per-tenant + cookie global. Falta agregar el nivel intermedio (supervisor) |
| RF-07 — registro por voz | `whisper-1` en `app/api/kai/[tenant]/transcribe` | Ya funciona en el chat de Kai. Caso de uso de planta es más fuerte que el original |
| RF-08 — foto adjunta | Adjuntos de `KaiClientChat.jsx` (compresión canvas a 1280px) | Ya resuelto, incluye compresión cliente |
| RF-14 — ingesta de informes | **Knowledge sources** (`lib/kai/knowledgeSources.js`) + `lib/fileExtract.js` | PDF/DOCX/XLSX/CSV → texto → digest consolidado. Percy manda los informes de Briquetas y entran directo |
| RF-15 — libro de Petete | Mismo sistema + `lib/kai/googleDrive.js` | Si el libro está en Drive, se conecta la carpeta |
| RF-13 — export PDF | `lib/aria/generators/` (`pdf.jsx`, `fichaPdf.jsx`, `workshopCanvas.jsx`) | `@react-pdf/renderer` ya montado |
| RF-10 — síntesis de informes | `present_analysis` / `present_advisory` de Aria | El patrón de "datos → presentación estructurada, nunca markdown pelado" es justo lo que pide la gestión |
| Control de costo IA | `lib/kai/usage.js` | Tracking por tenant/feature ya existe |
| Persistencia en servidores Bonsight | Upstash Redis | Cumple el requisito 1 de la sección 6 |

### Reuso con adaptación

| Necesidad | Pieza | Qué hay que cambiar |
|---|---|---|
| RF-02 — formulario por experimento | **Ficha** (`lib/kai/ficha.js`) | Hoy `FICHA_TEMPLATE` son 5 preguntas fijas y hardcodeadas. Hay que volverlo un template configurable por experimento. **v1 con campos simples** (P2 de §9); los tipos con unidad y rango van a BL-03 |
| RF-04 — registro con timestamp | `activity:{id}:participant:{pid}:answers` | La shape ya guarda `viewedAt`/`answeredAt`/`timeOnQuestionMs`. Sirve como base para el registro |
| RF-05 — registro sin límite de frecuencia | `answers` con `items: [{ text, addedAt }]` | La shape **ya es multi-item por pregunta** (viene de las preguntas `multiple` de workshop). Encaja con "registran varias veces al día" sin cambio de modelo |
| RF-16 — conocimiento interproyectos | **Transversales** (`lib/kai/artifacts.js`) | Hoy cruza por *participante* (≥2 personas). Acá hay que cruzar por *proyecto*. Misma mecánica, otro eje |
| RF-17 — búsqueda histórica | `search_archive` de Aria + `lib/kai/bic.js` | `buildBIC()` arma el contexto de negocio; el análogo sería un `buildProjectContext()` |
| Perfil del negocio | **Business Profile** (`kai:{t}:profile`) | Se reencuadra como perfil de proyecto: en vez de `pains/kpis/stakeholders`, algo como `variables/hipótesis/resultados` |

### No se reusa

- **Sprint board** (`lib/aria/board.js`, `sprintDraft.js`, `sprintMetrics.js`) — ver P4 en §9. El transcript pide **asignación de tareas**, no gestión ágil de sprints. El board nuestro trae sprints, cierre, métricas congeladas y scope creep — vocabulario de desarrollo de software que no aplica a una corrida de planta. Además está atado a Notion con IDs de base hardcodeados, y Notion no aparece en el transcript. **La capa de tareas se escribe de cero sobre Redis** (ver §8, "desde cero")
- **Reuniones / Twilio** (`meetingCapture`, `meetingAnalysis`, `calendar`) — no hay señal en el transcript de que haga falta capturar llamadas. BL-04
- **GA4 / Search Console / Google Ads** (`lib/aria/ga4.js` y hermanos) — son fuentes de marketing digital, irrelevantes para una planta de carbón
- **Sitio de marketing, quiniela, proposals**

### Lo que hay que construir desde cero

1. **Series temporales de mediciones.** Es el hueco grande, y la respuesta P7 lo agranda: si se registra *varias veces por día* sin límite, el volumen crece más rápido de lo estimado. Hoy todo se guarda como string JSON en Redis, reescribiendo el objeto entero en cada write. Un experimento que corre 6 meses, con varios registros diarios sobre N variables, no entra en ese patrón: no se puede consultar por rango, ni graficar tendencia, ni comparar corridas sin traer todo a memoria — y hay riesgo de perder writes concurrentes (dos operadores registrando a la vez sobre la misma key). **Probablemente obliga a meter una base real (Postgres) al lado de Redis.** Decisión de arquitectura más cara del proyecto, hay que tomarla antes de escribir código.
2. **Modelo de datos Proyecto → Experimento → Tarea → Registro.** No hay análogo directo; `Activity` se le parece pero es de un solo uso, no de una corrida que dura meses.
3. **Capa de tareas.** El sprint board no se reusa (ver arriba). Hace falta: asignar tarea a operador, estado simple, vincularla al experimento. Sin sprints, sin story points, sin Notion.
4. **Rol intermedio (supervisor).** Hoy el modelo es binario: admin global o tenant. Faltan permisos de "puede asignar y ver todo de su proyecto, pero no configurar el tenant".
5. **Detección de anomalías (RF-12).** Comparar la corrida de hoy contra el histórico. Necesita (1) resuelto primero.
6. **Editor de template de experimento.** RF-02 dice campos simples *"que luego podemos cambiar"* — eso implica que el supervisor edita el formulario sin que nosotros toquemos código. Cambiar un template con registros históricos ya cargados tiene su propio problema (¿qué pasa con los registros viejos que no tienen el campo nuevo?). Diseñarlo pensando en versionado del template desde el día uno.

---

## 9. Preguntas y decisiones

Registro de las preguntas abiertas y lo que se respondió. **Se conservan las dos cosas a propósito**: las respuestas son decisiones tomadas con la información de hoy y pueden cambiar. Si alguna cambia, se agrega una fila nueva con la fecha — no se edita la vieja.

### Ronda 1 — respondida el 19/08/2026 (interna, no con el cliente)

| # | Pregunta | Respuesta | Consecuencia en el diseño |
|---|---|---|---|
| **P1** | "Sin modelos de IA externos" — ¿qué significa? | El stack actual con APIs cumple el requisito | §6 resuelto. Se sigue con Anthropic. **No** hace falta self-hosted. Revisable si el cliente endurece el requisito |
| **P2** | ¿Qué se mide en un experimento de Briquetas? | Los campos no están claros todavía. Poner campos simples, cambiables después | RF-02 va con campos simples en v1. Tipado con unidad/rango → BL-03. **Obliga a que el template sea editable sin redeploy** y versionado (§8, punto 6) |
| **P3** | ¿Hay conectividad en la planta? | No hace falta modo offline por ahora | → BL-01. Si aparece una zona sin señal, vuelve a P0 y cambia el frontend entero |
| **P4** | ¿SESUVECA usa Notion? ¿Hace falta el sprint board? | No hay certeza de que el board sea necesario | **Lectura del transcript**: pide *"los supervisores asignan las tareas"* y *"estructura de datos para proyectos, experimentos y tareas"* — o sea tareas sí, sprints no. Notion no se menciona nunca. **Decisión: capa de tareas propia sobre Redis, el sprint board no se reusa** |
| **P5** | ¿Cuántos operadores y en qué turnos? | Sin turnos por ahora. N operadores, sin número fijo | RF-06. Turnos → BL-02. El modelo de acceso tiene que escalar a N sin alta manual una por una |
| **P6** | ¿"la Binorte" es contratista externa? | No, es parte de la empresa | Baja el riesgo del modelo de acceso: son internos. La anonimización (RF-19) sigue en pie, pero por el requisito del cliente, no por ser terceros |
| **P7** | ¿Con qué frecuencia se registra? | Varias veces por día. **No restringir en v1**, ser flexibles | RF-05. El registro es por evento, no un formulario diario. **Agranda el problema de series temporales** (§8, punto 1): más volumen y writes concurrentes |
| **P8** | ¿El informe sintetizado reemplaza al de 15 días o convive? | Lo reemplaza | RF-11. **El informe generado tiene que cubrir todo lo que cubre el actual** — hay que conseguir un ejemplar del informe actual como referencia obligatoria, no opcional |

### Ronda 2 — respondida el 19/08/2026

| # | Pregunta | Respuesta | Consecuencia en el diseño |
|---|---|---|---|
| **P9** | ¿Cuáles son las variables reales de un experimento? | No están disponibles. **Poner un placeholder básico**, modificable después | Refuerza RF-02 + BL-03. El template arranca genérico y **debe** ser versionado — cambiarlo con registros cargados es el escenario esperado, no la excepción |
| **P10** | ¿Qué contiene el informe actual de 15 días? | No está disponible. **Placeholder básico**, modificable después | ⚠️ **Con una condición**: el informe tiene que ser siempre una **vista generada sobre los datos**, nunca una estructura persistida. Si se guardan campos precalculados con la forma del placeholder, cambiarlo después cuesta una migración; si se genera al vuelo, cuesta horas |
| **P11** | ¿Cómo registran hoy los operadores? | **"Mandan información de forma desordenada, distintos tipos, distintas vías"** | Ver análisis abajo — cambia el diseño de la captura |
| **P12** | Redis solo vs Redis + Postgres | ✅ Analizada → [sesuveca-decision-persistencia.md](sesuveca-decision-persistencia.md). **Híbrido**. P11 confirma que se sostiene | Pendiente de aprobación |

**Impacto de P11 — dos consecuencias:**

1. **No hay formulario existente que imitar.** Vamos a crear el primero. Más libertad de diseño, pero mayor riesgo de adopción: los operadores no tienen un hábito que transferir, tienen uno que abandonar
2. **La captura tiene que ser tolerante, no rígida.** Si hoy mandan texto suelto, fotos y audios por vías distintas, un formulario estricto de 15 campos numéricos se rechaza. Diseño: campo libre + voz + foto como base, con campos estructurados creciendo encima a medida que P9 se defina. Es exactamente lo que habilita `valores_jsonb`

P11 también **descarta** el principal escenario que invalidaba la recomendación de Postgres (§13 del doc de persistencia): no registran una vez por día en un formulario cerrado.

### Ronda 3 — decisiones de arquitectura, respondidas el 19/08/2026

| # | Decisión | Respuesta |
|---|---|---|
| **D1** | ¿Single-tenant? | Single-tenant conceptualmente, pero **no se toca el multi-tenant existente**. SESUVECA es un tenant más (`sesuveca`). Sacarlo sería trabajo, no ahorro — ver [arquitectura-unificada.md §3](sesuveca-arquitectura-unificada.md) |
| **D2** | ¿Repo nuevo o compartido? | **Mismo repo, branch aparte** |
| **D3** | ¿Login propio o externo? | **Login propio** |
| **D4** | ¿Tracking de costos IA? | Como se maneja actualmente (`lib/kai/usage.js`, sin cambios) |

### Sigue abierto

| # | Pregunta | Cómo se responde |
|---|---|---|
| **P13** | Las variables reales de experimento (ex-P9, diferida con placeholder) | Informes de Briquetas de Percy |
| **P14** | El contenido real del informe de 15 días (ex-P10, diferida con placeholder) | Ejemplar a pedir a Percy |

Ninguna de las dos bloquea el arranque: ambas están cubiertas por placeholders diseñados para cambiar.

---

## 10. Próximos pasos

**[T]** Comprometido en la reunión:

| Quién | Qué |
|---|---|
| **Bonsight** | Desarrollar la herramienta de producción para proyectos (registro diario) |
| **Bonsight** | Definir la estructura de datos: proyectos, experimentos, tareas |
| **Percy** | Compartir los informes existentes del proyecto Briquetas |
| **Percy** | Agendar reunión con los supervisores de la Binorte para definir su proceso de registro |

**[I]** Estado al 19/08/2026, después de las rondas 2 y 3:

- ✅ **P12 resuelta** → híbrido Redis + Postgres, pendiente de aprobación
- ✅ **D1–D4 resueltas** → mismo repo/branch, tenant `sesuveca`, login propio, usage sin cambios
- 🔄 **P13 y P14 diferidas con placeholder** — no bloquean el arranque, pero hay que pedirle a Percy los informes de Briquetas y un ejemplar del informe de 15 días para cerrarlas
- ▶️ **Siguiente**: plan de ejecución → [sesuveca-plan-ejecucion.md](sesuveca-plan-ejecucion.md)

Dos reglas de diseño que salen de las respuestas y que hay que respetar desde el primer commit:

1. **Versionado de template desde el día uno** (P2 + P13). Cambiar los campos con registros ya cargados es el escenario esperado
2. **El informe es una vista generada, nunca una estructura persistida** (P14). Así, cuando aparezca el informe real, cambiarlo cuesta horas y no una migración
