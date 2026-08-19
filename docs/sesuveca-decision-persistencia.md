# SESUVECA — Decisión de persistencia: Redis solo vs híbrido

**Resuelve**: P12 de [sesuveca-requerimientos.md](sesuveca-requerimientos.md) §9.
**Fecha**: 19/08/2026. **Revisión 2** — la v1 planteaba una versión débil de la Opción A; ver §4.
**Estado**: recomendación, pendiente de aprobación.

---

## 1. Qué se decide acá

Dónde viven los **registros de experimento** — el dato que carga el operador varias veces por día durante meses.

No se discute el resto. Perfil de proyecto, digest documental, sesiones de chat y caches se quedan en Redis en cualquier escenario: ya funcionan y el patrón de acceso les calza.

**El eje de la decisión es el análisis, no la captura.** Como se ve en §4, Redis capta registros perfectamente bien si se lo indexa como corresponde. Donde se separan las opciones es en qué pasa después: agregar, comparar corridas, detectar desvíos y generar el informe que reemplaza al de 15 días.

---

## 2. Qué es distinto respecto de lo que el sistema ya hace

Vale aclararlo porque la lectura razonable —y en gran medida correcta— es *"el sistema ya hace estas funciones, solo hay que adaptarlo"*.

**Es cierto para ~80% de los requisitos.** De los 19 RF del doc de requerimientos: ~9 se reusan directo, ~6 con adaptación, ~4 son nuevos. Ingesta de documentos, digest, captura sin cuenta corporativa, voz, fotos, síntesis con IA, export PDF, multi-tenant — todo eso existe y funciona.

Lo que no existe es **un tipo de dato**, no una función:

| | Lo que el sistema guarda hoy | Registros de experimento |
|---|---|---|
| Naturaleza | Documentos | Mediciones |
| Cómo se lee | Entero, siempre | Por rango, agregado |
| Crecimiento | Con techo natural | Sin techo — meses × varias veces por día |
| Techo real | Perfil ≈ 2 páginas · digest capado a 40k chars · learnings deduplicados · canvas = 1 workshop | Ninguno |
| Destino | Se inyecta al prompt | Se agrega, se compara, se grafica |

Perfil, digest, learnings y canvas comparten un patrón: **cargar el objeto completo y meterlo en el prompt**. Los registros nunca se leen enteros. Es otra categoría de dato, y por eso el patrón de almacenamiento existente no se traslada solo.

---

## 3. Precedente: el sistema ya tomó esta decisión

**El tablero de sprints no vive en Redis. Vive en Notion.**

Proyectos, iniciativas, tareas, sprints y personas son bases de datos de Notion, consultadas por API desde [lib/aria/board.js](lib/aria/board.js). En Redis queda una sola key: `aria:{t}:sprint_metrics:{sprintId}`, un snapshot congelado al cerrar el sprint.

Es decir: **cuando este sistema necesitó datos estructurados, relacionales y consultables, no usó Redis — delegó en una base de datos real.** El tablero funciona bien precisamente por eso.

Lo que se propone acá es la misma decisión arquitectónica que el repo ya tiene tomada, no un desvío.

### ¿Y por qué no Notion también para SESUVECA?

Dos razones:

1. **§6 de requerimientos**: los datos residen en servidores de Bonsight. Notion es SaaS externo. Para el board interno de Bonsight está bien; para datos de planta del cliente, choca con el requisito explícito
2. **Rate limit** de ~3 req/s. N operadores registrando varias veces al día lo rozan, y no hay control sobre eso

---

## 4. Supuestos de volumen

⚠️ **Estimados, no medidos.** P9 (variables reales) y P11 (cómo registran hoy) siguen abiertas.

| Variable | Supuesto | Base |
|---|---|---|
| Proyectos activos | 4 | [T] Briquetas, Flotación, Secador, Cribado |
| Experimentos en paralelo | ~2 por proyecto | [I] |
| Registros/día por experimento | 3–10 | [T-P7] "varias veces al día" |
| Campos por registro | 10–20 | [I] — P9 lo confirma |
| Operadores | 5–15 | [T-P5] |
| Horizonte | 12 meses | [I] |

**Resultado**: ~40 registros/día → **~15.000 registros/año**.

> **El volumen no es el eje.** Es poco para Postgres y tampoco es problema de tamaño para Redis. Lo que separa las opciones es el patrón de acceso.

---

## 5. Opción A — Redis solo

> **Corrección respecto de la revisión 1.** La v1 de este doc planteaba guardar los registros como un array JSON por mes, y concluía que la concurrencia y los rangos se rompían. Eso es cierto de *esa* implementación, pero es la peor versión posible y no la única. La versión fuerte, abajo, resuelve las dos cosas.

### Implementación correcta: una key por registro

```
kai:{t}:exp:{id}:record:{recordId}   → string JSON, un registro
kai:{t}:exp:{id}:timeline            → sorted set, score = timestamp
kai:{t}:exp:{id}:meta                → string JSON
```

Append:

```js
await Promise.all([
  kv.set(recordKey, registro),
  kv.zadd(timelineKey, { score: Date.now(), member: recordId }),
]);
```

Lectura de un rango:

```js
const ids = await kv.zrangebyscore(timelineKey, desde, hasta);
const records = await Promise.all(ids.map((id) => kv.get(recordKey(id))));
```

### Qué funciona — más de lo que la v1 admitía

- ✅ **Escrituras concurrentes**: keys distintas, sin read-modify-write. Dos operadores simultáneos no se pisan. **El problema de la v1 desaparece**
- ✅ **Rango por fecha**: `ZRANGEBYSCORE` sobre el timeline devuelve los IDs del período
- ✅ **Captura y visualización de un experimento**: rápido y directo
- ✅ Cero infraestructura nueva

**Conclusión parcial: para capturar registros, Redis solo alcanza.**

### Qué se rompe — todo del lado del análisis

**1. Agregar cuesta N lecturas.** Un informe de 3 meses son ~3.750 registros → ~3.750 `GET` (pipelinables, pero siguen siendo 3.750 unidades) y después promediar en JS. Cada vez que alguien abre el informe. Con la gestión mirando a diario, son ~112.000 comandos/mes solo por eso.

**2. Filtrar por valor: imposible sin cargar todo.** "Registros con temperatura > 80" o "corridas donde se usó el aglomerante X" obliga a traer el universo y filtrar en memoria. El sorted set indexa tiempo, nada más.

**3. RF-12 (anomalías) necesita estadística sobre el conjunto.** Comparar el registro de hoy contra la media histórica y su desvío requiere el conjunto entero, no una ventana.

**4. Comparar corridas.** "Experimento 3 vs experimento 7 en rendimiento" son dos cargas completas más el cruce a mano.

**5. Sin schema ni versionado.** P2 garantiza que los campos cambian. Al año hay registros con formas distintas y nada que declare cuál corresponde a cuál.

### El workaround, y por qué no cierra

Se pueden mantener **agregados incrementales**: al escribir un registro, actualizar en paralelo un contador/promedio por semana. Es patrón Redis legítimo y elimina el costo de lectura.

El problema: **hay que saber de antemano qué se va a agregar.** Funciona para métricas fijas y conocidas. RF-12 y el análisis exploratorio —"¿qué tenían en común las corridas que fallaron?"— son por definición preguntas que no están definidas al momento de escribir. Cada pregunta nueva exige código nuevo y no aplica retroactivamente sobre los datos ya cargados.

### Costo

| Concepto | Estimado |
|---|---|
| Capa de captura (keys + timeline) | 3–5 días |
| Runtime mensual | ~USD 0 incremental |
| RF-12 anomalías | +8–15 días, o se descarta |
| Cada informe/consulta nueva | Días, no horas |
| **Migrar a Postgres después** | **Ver §8** |

---

## 6. Opción B — Híbrido Redis + Postgres

### Split de responsabilidad

| Dato | Dónde | Por qué |
|---|---|---|
| Registros de experimento | **Postgres** | Agregación, filtro por valor, comparación, schema |
| Definición de experimento + template versionado | **Postgres** | Relacional, P2 exige versionar |
| Tareas asignadas | **Postgres** | Estado + relaciones |
| Perfil de proyecto | Redis | Blob, se lee entero |
| Digest documental | Redis | Texto para el prompt |
| Sesiones de chat | Redis | Append de conversación, ya funciona |
| Caches (informes generados) | Redis | Efímero |
| Usage / costos IA | Redis | Hashes con `HINCRBY`, ya funciona |

### Qué habilita

- Agregación en SQL: `WHERE fecha BETWEEN … GROUP BY semana` — una línea en lugar de un módulo
- Filtro por valor de campo, con índice
- RF-12 pasa de proyecto aparte a consulta con `AVG`/`STDDEV` sobre la ventana histórica
- Schema explícito con migraciones → el versionado de template tiene dónde vivir
- **Alimentar la IA con agregados en vez del volcado crudo.** Esto resuelve el techo de 8.000 chars del prompt: no se mandan 15.000 registros —imposible— sino "promedio semanal, desvíos, últimas 3 corridas comparadas"

### Fricciones reales

- **Pooling en serverless.** Vercel abre muchas instancias, Postgres limita conexiones. Se resuelve con endpoint de pooler (Neon, Supabase, Vercel Postgres lo traen), pero mal configurado da errores intermitentes bajo carga
- Dos stores: backups, migraciones, un lugar más donde mirar cuando falla algo
- Latencia extra en cold start

### Punto a favor concreto

**`pg` ya está en `package.json` y en producción.** [lib/aria/databases.js](lib/aria/databases.js) lo usa para las bases externas de clientes. No es dependencia nueva ni stack desconocido.

### Costo

| Concepto | Estimado |
|---|---|
| Setup (provisión, pooler, migraciones) | 1–2 días |
| Schema + capa de registros | 3–4 días |
| **Desarrollo total** | **4–6 días** (vs 3–5 de A) |
| Runtime mensual | USD 0–25. El free tier de Neon/Supabase cubre este volumen holgado |
| RF-12 anomalías | 2–4 días |
| Informes nuevos | Horas |

---

## 7. Opción C — Postgres solo

Migrar también perfil, digest, sesiones y caches. **Descartada**: esos datos son blobs que se leen enteros, justo lo que Redis hace bien. Obligaría a reescribir `lib/kai/*` y `lib/aria/*` completos y se perdería el reuso que motivó partir de este repo. Se anota para dejar constancia de que se evaluó.

---

## 8. El costo de cambiar de opinión

Los costos de desarrollo son parecidos (3–5 vs 4–6 días). La diferencia está en qué pasa si la decisión sale mal.

| | Empezar en A, migrar a B después | Empezar en B |
|---|---|---|
| Migración de datos | Extraer JSON sin schema, inferir tipos, reconciliar registros con formas distintas por cambios de template | — |
| Reescritura de la capa de acceso | Completa | — |
| Riesgo | Datos en producción, operadores cargando durante la migración | — |
| **Costo** | **8–15 días, creciente cada mes** | **+1–2 días hoy** |

Al revés casi no cuesta: si Postgres resulta innecesario, se deja de usar. No hay que desarmar nada.

---

## 9. Comparación

| Criterio | A · Redis solo | B · Híbrido |
|---|---|---|
| Desarrollo inicial | 3–5 días | 4–6 días |
| Infra nueva | ninguna | Postgres + pooler |
| Runtime mensual | ~0 | 0–25 USD |
| **Captura de registros** | ✅ | ✅ |
| **Writes concurrentes** | ✅ con key por registro | ✅ |
| **Rango por fecha** | ✅ con sorted set | ✅ |
| Agregación | ❌ N lecturas + JS | ✅ SQL |
| Filtro por valor de campo | ❌ cargar todo | ✅ indexado |
| Comparar corridas | ❌ manual | ✅ SQL |
| RF-12 anomalías | ❌ +8–15 días | ✅ +2–4 días |
| Análisis no previsto de antemano | ❌ código nuevo por pregunta | ✅ consulta |
| Versionado de template (P2) | ❌ sin schema | ✅ migraciones |
| Alimentar la IA con agregados | ❌ solo crudo | ✅ calculados |
| Reuso del repo actual | ✅ total | ✅ total |
| Costo de cambiar después | 8–15 días, creciente | ~0 |

---

## 10. Recomendación

**Opción B — híbrido.** Sobre bases honestas:

**No** porque Redis no pueda con los registros. Con una key por registro y un sorted set por timestamp, capta y consulta por fecha sin problema.

**Sí** porque el entregable P0 no es capturar — es **el informe que reemplaza al de 15 días** (RF-10, RF-11, decidido en P8). Ese informe tiene que agregar, comparar corridas y señalar desvíos (RF-12). Todo eso está del lado donde Redis obliga a leer N registros y calcular en JS, con código nuevo por cada pregunta que aparezca.

Los tres apoyos:

1. **RF-10 + RF-11 + RF-12** viven del análisis, no de la captura
2. **P2** (campos que cambian) necesita schema y versionado
3. **Precedente propio** (§3): el sistema ya delegó los datos estructurados en una base real cuando los necesitó — Notion para el sprint board. Postgres es la misma decisión donde Notion no aplica por §6

Y el diferencial hoy es **1–2 días**, contra 8–15 si hay que migrar con datos vivos.

### Alcance del primer paso

```sql
proyecto        (id, nombre, estado)
experimento     (id, proyecto_id, nombre, template_version, estado, inicio, fin)
template        (id, experimento_id, version, campos_jsonb, creado_en)
registro        (id, experimento_id, operador_id, valores_jsonb, registrado_en)
tarea           (id, experimento_id, asignado_a, descripcion, estado)
```

`valores_jsonb` deja los campos flexibles (P2: simples, cambiables) mientras fecha, autor y experimento quedan como columnas indexadas. Postgres indexa JSONB, así que cuando P9 defina las variables reales se puede filtrar por campo sin rehacer el modelo.

---

## 11. Cómo consume la IA los datos de Postgres

Los tres mecanismos ya tienen implementación en el repo. No hay que inventar el patrón.

### A) Contexto siempre presente — patrón `buildBIC`

Resumen chico y precalculado, inyectado en el system prompt en cada llamada:

```
[EXPERIMENTOS ACTIVOS]
  · Briquetas-04 · 47 registros · último hace 3h · rendimiento prom. semana: 62%
  · Flotación-01 · 12 registros · último hace 2d · sin desvíos
```

Es lo que [lib/kai/bic.js](../lib/kai/bic.js) hace con el perfil de negocio. Barato, siempre disponible, sin tool call. Sirve para que el modelo sepa qué existe antes de pedir nada.

### B) Tool parametrizada — patrón `get_activity_results` ← vía principal

Nosotros escribimos la consulta; el modelo solo elige parámetros:

```js
query_experiment_records({ experimentoId, desde, hasta, agrupar_por: 'semana' })
```

Precedente exacto: [lib/aria/activities.js](../lib/aria/activities.js) — `runActivityResultsQuery` **calcula los promedios en JS antes de devolver**. No entrega respuestas crudas al modelo, entrega `completionRatePct`, `avgTotalDurationMs`, `avgTimePerQuestionMs`.

Ese es el patrón que necesitan los registros: el modelo recibe **agregados**, nunca 3.750 filas.

### C) SQL generado por Claude — patrón `query_database`

Ya funciona hoy para las bases externas de clientes. `buildDbSourcesContext` ([lib/aria/databases.js](../lib/aria/databases.js)) inyecta el schema al prompt, Claude escribe el SQL, vuelve con tope de 200 filas y timeout de 8 s.

> **Advertencia de seguridad — leer antes de habilitar esta vía.**
>
> `queryPostgres` ejecuta `client.query(sql)` con SQL escrito por el modelo, sin restricción de comandos. Para bases de terceros que el cliente conectó bajo su propio riesgo, es aceptable. Para nuestra base de producción con los registros de los operadores, no: un `DELETE` o un `UPDATE` generado por error destruye datos reales, y el propósito del producto es justamente no perder información.
>
> Si se habilita, tiene que ser con un **usuario de Postgres de solo lectura**, restringido a las tablas de registros, con la conexión separada de la que usa la app para escribir. Pedírselo al modelo en el prompt no es un control — es una sugerencia.

**Recomendación**: **B** como vía principal. **C** solo con el rol de solo lectura, y limitado a exploración del supervisor.

### El límite que gobierna el diseño

El modelo **nunca ve registros crudos en volumen**: tope de 200 filas en el tool, ~8.000 chars de contexto documental en el prompt.

Por eso importa dónde vive el dato. La agregación tiene que ocurrir *antes* de llegar al prompt. En SQL es una línea; en JS sobre N lecturas de Redis es un módulo por cada pregunta nueva (§5).

---

## 12. Interacción entre Redis y Postgres

**Regla base: no se cruzan.** No hay joins entre stores. La unión ocurre **en el prompt**, no en una consulta.

| | Redis | Postgres |
|---|---|---|
| Responde | **qué significa** | **qué pasó** |
| Contiene | Perfil de proyecto, digest documental, learnings, conversaciones, caches | Registros, experimentos, templates, tareas |
| Naturaleza | Cualitativo, curado, con techo | Cuantitativo, acumulativo, sin techo |
| Acceso | `GET` de blob completo | `SELECT` con agregación |

La costura son los **IDs**: `experimentoId` existe de los dos lados. Redis nunca guarda un registro; Postgres nunca guarda contexto narrativo.

### Flujo de una consulta

```
Usuario: "¿cómo viene Briquetas esta semana?"
   │
   ├─ Redis    → perfil del proyecto, digest de informes, learnings previos
   └─ Postgres → agregados de la semana, desvíos contra el histórico
   │
   └─→ ambos como bloques separados del prompt
          ├─ [CONTEXTO DEL PROYECTO]     (Redis)
          └─ [DATOS DE EXPERIMENTOS]     (Postgres, ya agregados)
                 │
                 └─→ Claude sintetiza
                        ├─ respuesta al usuario
                        ├─ cache del informe                      → Redis
                        └─ [KAI_LEARNING] si hay algo que recordar → Redis
```

**No es un patrón nuevo.** [app/api/aria/[tenant]/route.js](../app/api/aria/[tenant]/route.js) ya hace esto: junta contexto de Redis (investigación, perfil de cliente, BIC) con datos externos (GA4, Search Console, Notion, bases BYO) y los fusiona en el prompt. Postgres entra como una fuente más, con la misma forma.

### El conocimiento fluye en una sola dirección

```
Postgres (datos) → análisis con IA → learning → Redis (conocimiento)
```

Cuando el análisis de los registros descubre algo que vale recordar —*"el aglomerante X sube el costo 40%"*— se guarda como learning en Redis, por el mecanismo `[KAI_LEARNING]` que ya existe. **Redis nunca escribe hacia Postgres.**

Con esto se cierra el bucle que pide el transcript: los datos diarios alimentan el conocimiento interproyectos (RF-16) sin duplicar nada.

### Consistencia

Eventual, y alcanza. Redis dice "planta industrial al 70%", Postgres tiene los registros de hoy: responden preguntas distintas, no pueden contradecirse.

El único riesgo real es **duplicar el mismo hecho en los dos lados**. Regla: cada dato tiene un solo hogar. Si el rendimiento promedio se calcula en Postgres, no se cachea además como campo del perfil en Redis — se cachea el *informe generado*, que es otra cosa.

---

## 13. Qué invalidaría esta recomendación

**Actualizado el 19/08/2026, tras la ronda 2 de respuestas.**

| Escenario | Estado |
|---|---|
| **Registran una vez por día en formulario cerrado**, un operador por experimento → desaparece la concurrencia y la Opción A alcanza | ❌ **Descartado por P11**: *"mandan información de forma desordenada, distintos tipos, distintas vías"*. Ni formulario cerrado, ni frecuencia fija, ni una sola vía |
| **Un registro son 2 campos de texto libre** y nadie va a agregar nada | ⚠️ **Parcialmente abierto.** P9 difirió las variables con un placeholder. Pero P8 ya decidió que el informe generado reemplaza al de 15 días, y eso exige agregación **independientemente de cuántos campos tenga el registro** |
| **Límite de infraestructura del cliente** que impida sumar un servicio | ❌ Descartado: infraestructura aparte, controlada por Bonsight (D1) |

**La recomendación se sostiene.** El escenario más plausible para invalidarla —el de P11— quedó descartado por la propia respuesta.

### Riesgo residual

Queda uno, ligado a **P14** (contenido real del informe de 15 días, diferido con placeholder): si al aparecer resulta ser **puramente descriptivo** —lista lo que pasó, sin comparar ni promediar— el peso analítico baja y la Opción A se vuelve defendible.

Mitigación, ya incorporada como regla de diseño: **el informe se genera como vista sobre los datos, nunca como estructura persistida.** Con eso, ajustarlo cuando llegue el informe real cuesta horas. Y si además resultara que no hace falta agregación, Postgres simplemente queda sobredimensionado — no hay que desarmar nada.
