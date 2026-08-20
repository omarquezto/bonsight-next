# Sesuveca — análisis de mockup "Briquetas" vs app actual

Análisis de 8 capturas de un flujo propuesto (espacio "Briquetas") con roles
**Registrador / Supervisor / Director**, comparado contra el código actual en
`app/sesuveca/`, `lib/sesuveca/` y `app/api/sesuveca/`.

Mapeo de roles: Registrador = `operador`, Supervisor = `supervisor`,
Director = `gestion` (`lib/sesuveca/auth/guards.js`).

Personas del mockup (útiles como seed): Marisol Peña y Tomás Reyes =
registradores · Daniela Vargas = supervisora · Rafael Ortiz = director.

---

## Decisiones del usuario (no derivadas del mockup)

- **Dictado por voz: descartado.** El mockup ofrece "Hablar → nota de voz" como
  una de las tres vías de aporte. Se decide NO implementarlo. Implica sacar
  `NotaConVoz` de `RegistroForm.jsx`, evaluar si sobra
  `app/api/sesuveca/transcribe/route.js`, y corregir dos lugares que dan la voz
  por sentada: `normalizarAdjuntos` acepta `tipo: 'audio'`
  (`lib/sesuveca/db/registros.js:150`) y el system prompt afirma *"Muchos
  registros son texto libre dictado por voz: esa es la materia prima real"*
  (`lib/sesuveca/agent/prompts.js:20`).
- **Selección de experimento + formulario de template: se mantienen.** El
  usuario confirma que ese flujo está bien como está.
- **Sin migración de datos: se puede empezar de cero.** El proyecto está en
  desarrollo y los datos actuales son descartables. Eso significa que los
  cambios de schema (§0) se hacen **editando `001_initial.sql` directamente**,
  no encadenando migraciones incrementales sobre datos vivos:

  ```
  DROP SCHEMA sesuveca CASCADE;      -- borra también la tabla `migracion`
  npm run sesuveca:migrate
  npm run sesuveca:seed              -- los 4 proyectos
  npm run sesuveca:usuario           -- una vez por usuario (el seed NO crea usuarios)
  ```

  Baja mucho el riesgo del rediseño: reacomodar `template` bajo `prueba` y
  recolgar `registro` de `ejecución` pasa de ser una migración delicada a ser
  diseño de tablas en limpio.

  ⚠ **Dos cosas que igual hay que cuidar**:
  - El **versionado de template** no se elimina. Existe porque los campos van a
    cambiar con registros ya cargados **en producción** (regla 1 de
    `001_initial.sql:8-10`, P2/P13). Lo que desaparece es la migración de los
    datos de hoy, no la necesidad de versionar mañana.
  - `seed.mjs` no siembra usuarios a propósito (no se versionan contraseñas),
    así que cada reset obliga a recrearlos a mano.
- **Adjuntar archivos al registro: prioridad confirmada.** Ver §4 — el modelo
  de datos ya lo soporta, falta almacenamiento y UI.

---

## 0. Cómo mapea la jerarquía

> **Dos correcciones respecto de lecturas anteriores de este documento:**
>
> 1. Se había interpretado que el mockup eliminaba la lista de proyectos. **No
>    es así**: las capturas son el *segundo paso*, ya con un proyecto elegido.
> 2. Se había propuesto mapear el espacio "Briquetas" al `proyecto`. **También
>    incorrecto.** El modelo correcto es el que ya tiene el schema: **un
>    proyecto tiene experimentos, y la información se asocia al experimento.**
>    El header "ESPACIO DE EXPERIMENTO" es literal.

### Mapeo correcto

| Mockup | Entidad actual | Estado |
|---|---|---|
| *(paso 1, no capturado)* | `proyecto` | ✅ existe |
| Espacio "Briquetas · vivo" | **`experimento`** | ✅ existe |
| **Prueba** ("Resistencia a compresión") | — | ❌ **falta** |
| **Ejecución** (#3, #4) | — | ❌ **falta** |
| **Aporte** | `registro` | ✅ existe (`registro.experimento_id`) |

```
proyecto                                    ✅ existe
  └── experimento ("Briquetas", vivo)       ✅ existe  ← el espacio del mockup
        ├── hipótesis · criterios · metas   ❌ faltan (campos)
        └── prueba ("Resistencia a compresión")   ❌ falta (nivel nuevo)
              └── ejecución (#3 a 160 bar, #4 a 180 bar)  ❌ falta (nivel nuevo)
                    └── aporte = registro   ✅ existe (hay que recolgarlo)
```

La app actual salta de `experimento` directo a `registro`. El mockup mete **dos
niveles en el medio**.

### La ruta de entrada ya existe

`proyectos/page.jsx` ya hace exactamente el paso 1→2 que el mockup asume: lista
los proyectos con sus experimentos anidados, y cada experimento linkea a
`/sesuveca/experimentos/[id]`.

Y esa página de destino **ya está scopeada al experimento correcto**: hoy apila
`Anomalias` + `Informe` + `Tareas` + `TemplateEditor` + `Registros` en una sola
pantalla larga. El mockup toma **ese mismo scope** y lo reparte en las secciones
del sidebar (Resumen / Aportar / Pruebas / Historia / Feedback / Reportes).

O sea: buena parte del trabajo de shell es **reorganizar una página que ya
existe**, no crear una jerarquía nueva.

### Dónde pega el nivel `prueba` — el detalle que importa

Hoy `template` cuelga del experimento: **un solo set de campos por experimento**
(`template.experimento_id`, UNIQUE por versión).

El mockup dice *"cada prueba es un formato repetible"*, y las tres pruebas de la
captura tienen campos obviamente distintos:

| Prueba | Campos que implica |
|---|---|
| Resistencia a compresión | kgf, fisuras, humedad, presión |
| Tiempo de secado | horas |
| Costo por unidad | % vs. proceso actual |

Con un solo template por experimento eso no entra. **El `template` tendría que
bajar al nivel de `prueba`** (`template.prueba_id`), y un experimento pasaría a
tener N formatos en vez de uno.

Como no hay datos que preservar (ver Decisiones), esto es **rediseño de tablas
en limpio, no una migración**: se reescribe `001_initial.sql` y se recrea el
schema. El versionado de template **sí se conserva** — no por los datos de hoy,
sino porque los campos van a seguir cambiando con registros encima en
producción.

### Lo que falta de verdad

1. **`prueba`** — formato repetible dentro del experimento, con su propio
   template versionado.
2. **`ejecución`** — corrida numerada de una prueba, con condiciones propias
   (160 bar vs 180 bar) y estado (`parcial`).
3. **`hipótesis`, `criterios de éxito` y `metas`** como campos del
   **experimento** — no existen en `001_initial.sql` y bloquean la mitad de las
   pantallas del Director y del Supervisor (§1, §3).
4. Recolgar `registro` de la ejecución.

---

## 1. Qué es dato, qué es cálculo y qué es IA

Sección pedida explícitamente. La distinción útil **no es binaria** — son tres
categorías, y confundir las dos primeras es el error caro:

| Marca | Categoría | Definición | Propiedades |
|---|---|---|---|
| **[D]** | **Dato ingresado** | Una persona lo escribió, eligió o subió | Es la verdad. Auditable, atribuible a un usuario |
| **[C]** | **Calculado (determinístico)** | SQL/JS sobre datos. Sin modelo | Reproducible, testeable, barato, instantáneo |
| **[IA]** | **Generado por modelo** | Prosa, interpretación, sugerencia | No determinístico, con costo y latencia. **Requiere atribución y hedge** |
| **[D+IA]** | Híbrido | Números reales, redacción/interpretación del modelo | Los números deben venir de [D]/[C], nunca del modelo |

**Advertencia principal de esta sección**: mucho de lo que en el mockup *parece*
IA es un `COUNT(*)`. "3 pruebas activas", "8 ejecuciones", "última hace 2 días",
"4 aportes esta semana" son consultas SQL. Mandarlos por el modelo sería caro,
lento y no determinístico a cambio de nada.

### La regla que el código ya tiene establecida

Esto no es nuevo — la arquitectura actual ya trazó esa frontera y conviene no
romperla:

1. **`lib/sesuveca/db/agregados.js:6`** — *"El modelo NUNCA recibe registros
   crudos: recibe promedios, desvíos, series y conteos calculados acá."*
   El cálculo pasa en SQL; el modelo solo redacta encima.
2. **`lib/sesuveca/db/anomalias.js`** — la detección de desvíos es **[C] puro**
   (z-score en SQL, `UMBRAL_Z = 2.5`, `MIN_MUESTRA = 8`). La IA no detecta
   nada: solo *presenta* lo que el SQL encontró, y el prompt la obliga a
   hedgear ("sospechas, no hallazgos").
3. **`lib/sesuveca/agent/tools.js:305`** — `present_report` **no ejecuta nada:
   su input ES el resultado**, y el cliente lo renderiza. Es exactamente el
   patrón que el mockup necesita: la IA emite un objeto estructurado, la UI lo
   pinta. No devuelve markdown suelto.
4. **`prompts.js:23`** — *"Nunca inventes ni estimes números."*
5. **`prompts.js:44`** — *"No compares contra objetivos que nadie definió."*
   ⚠ Esta regla **choca de frente con el mockup**: "contradice la hipótesis",
   "2 de 3 criterios" y "dentro de la meta" exigen que hipótesis, criterios y
   metas estén **cargados como [D]**. Hoy no existen en el schema. Sin eso, esa
   parte del mockup no se puede construir sin que el modelo invente el objetivo.

### Clasificación pantalla por pantalla

#### Resumen · Registrador

| Elemento | Clase | Nota |
|---|---|---|
| "Briquetas · vivo" | [D] | Nombre + `estado` del experimento |
| "3 pruebas activas" | [C] | `COUNT` |
| "4 aportes esta semana" | [C] | `COUNT` con ventana |
| "1 feedback sin leer" | [C] | `COUNT` sobre estado de lectura |
| Autor + avatar + "hoy, 10:12" | [D] | Actor y timestamp del registro |
| "Aportó resultado de la ejecución #4 de resistencia a compresión — humedad al 12%, 47.2 kgf, sin fisuras." | **[C] con plantilla** | Todo el contenido es dato: prueba, nº ejecución y campos del template. Se arma con `{actor} aportó resultado de la ejecución #{n} de {prueba} — {campos}`. **No necesita IA** |
| "Registró que el secadero 2 estuvo fuera de servicio media jornada — se usó el secadero 1 para el lote de prueba." | [D] o [IA] | **A definir**: ¿es la nota libre textual, o un resumen del modelo? |

#### Resumen · Supervisor

| Elemento | Clase | Nota |
|---|---|---|
| "Última revisión: hace 4 días" | [C] | Sobre un timestamp [D] que hoy no se guarda |
| "4 aportes nuevos de Marisol y Tomás" | [C] | `COUNT` + `DISTINCT` autores |
| "La ejecución #4 de resistencia cumple el criterio de éxito" | [C] **si** el criterio es una regla evaluable; [IA] si es prosa | **Decisión de modelado**: criterio como `{campo, operador, umbral}` lo vuelve [C] y testeable |
| "Se registró una incidencia no planificada en el secadero 2" | [D] o [IA] | [D] si "incidencia" es un tipo de aporte que el operador marca; [IA] si hay que clasificar la nota libre |
| `4` / `1` / `2` (los tres números) | [C] | El de "inconsistencias" depende de qué se define como tal |
| "Ejecución #3 (160 bar) contradice la hipótesis" | **[IA]** | Interpretación. Exige hipótesis cargada [D] |
| "**La IA nota** que el fallo coincide con presión baja, no con humedad…" | **[IA]** | IA pura y **explícitamente atribuida en la UI** |
| "Falta el dato de hora de prensado en el aporte de hoy" | **[C]** | Validación de completitud: campo requerido vacío. No es IA |
| "No bloqueante, pero afecta la comparación entre turnos si se repite" | [C] copy fijo | Texto de la regla de validación |
| "3 aportes validados sin inconsistencias" | [C] | `COUNT` |

#### Resumen · Director

| Elemento | Clase | Nota |
|---|---|---|
| "Última visita: hace 4 días" | [C] | Necesita el timestamp [D] |
| "Bajando al 12% de humedad, la resistencia se mantiene y el secado baja de 14.5 a 9.4 horas — dentro de la meta." | **[D+IA]** | 12%, 14.5, 9.4 son agregados [C]; la relación causal y "dentro de la meta" son [IA] + exigen meta [D] |
| "El costo por unidad sube 3.1%… Daniela ya pidió repetir la ejecución de 160 bar." | [D+IA] | +3.1% es [C]; el pedido de Daniela es un evento [D] referenciado; la síntesis es [IA] |
| HIPÓTESIS → "Confirmándose" | **[IA]** | Juicio. Exige hipótesis [D] |
| ÉXITO → "2 de 3 criterios" | [C] | Si los criterios son evaluables. Exige criterios [D] |
| EJECUCIÓN → "8 ejecuciones" | [C] | `COUNT`. La barra implica un total planificado [D] |
| CONOCIMIENTO → "Costo aún abierto" | **[IA]** | Juicio sobre qué quedó sin responder |
| DOCUMENTACIÓN → "Validado por Daniela" | [D] | Evento de validación |
| Bullets BIEN / REQUIERE ATENCIÓN | **[D+IA]** | La *selección* de qué bullets mostrar y su redacción es [IA]; cada uno se apoya en [C] ("secado cae 35% frente a la línea base" exige línea base [D]) |
| "Falla a 160 bar — **posible** efecto de presión, no de humedad" | **[IA]** | Hipótesis causal. El "posible" es el hedge correcto |

#### Aportar

| Elemento | Clase |
|---|---|
| Campos del template, nota libre, archivo adjunto | **[D]** — es la materia prima de todo el resto |
| "la solución organiza el resto" / clasificar el aporte en actividad·resultado·bloqueo | **[IA]** (o [D] si el usuario lo elige) |

#### Pruebas y ejecuciones

| Elemento | Clase |
|---|---|
| Nombre de la prueba, fecha de la ejecución, condiciones | [D] |
| "4 ejecuciones · última hace 2 días" | [C] |
| Badge `parcial` | [C] sobre completitud, o [D] si es un estado que alguien setea |
| "Secado adicional por deshumidificación previa → costo estimado **+3.1%** vs. proceso actual" | [D+IA] — +3.1% es [C], la redacción es [IA] o campo de resultado [D] |

#### Historia

Ojo con la bajada: *"No se escribe a mano — emerge de los aportes,
validaciones y decisiones"*. **"Emerge" significa derivado de eventos, no
necesariamente escrito por IA.** La mayor parte de esta pantalla es [D] + [C]:

| Elemento | Clase |
|---|---|
| Timestamp, actor, tipo de evento, color del punto | [D] |
| Título "Marisol aportó — Resistencia a compresión, ejecución #4" | [C] plantilla |
| "Humedad 12%, 180 bar → 47.2 kgf, sin fisuras visibles a las 48h." | [C] plantilla sobre campos |
| "Cumple el criterio de éxito." | [C] si el criterio es evaluable |
| "Confirmó que el fallo a 160 bar se debe a presión insuficiente… Sugiere no bajar de 175 bar." | **[D]** — es lo que **Daniela escribió** al validar. No es IA |
| Cita textual del feedback de Rafael + "Visible para todo el equipo" | [D] |
| "Definida como prueba repetible con ejecuciones por nivel de humedad" | [D] — descripción de la prueba |

**Conclusión de esta pantalla: Historia se puede construir entera sin IA.** Es
un event log + plantillas de redacción.

#### Feedback recibido

| Elemento | Clase |
|---|---|
| Texto del comentario, autor, fecha, alcance, ancla a prueba | **[D]** — lo escribió Rafael, se muestra textual |
| "**La IA detecta** que este comentario podría convertirse en una nueva ejecución de 'Costo por unidad' con un lote de mayor tamaño" | **[IA]** — atribuida, en bloque visualmente separado |
| Botones `Descartar` / `Convertir en ejecución` | Acción del usuario → produce [D] |

#### Reportes

| Elemento | Clase |
|---|---|
| "Cubre del 05 al 18 de agosto" | [C] ventana |
| "4 aportes, 8 ejecuciones, 2 feedback" | [C] counts |
| El borrador generado | **[IA]** sobre agregados [C] — es el `present_report` que ya existe |

### Resumen de la clasificación

**Solo estos elementos necesitan modelo de verdad:**

1. Interpretación de evidencia contra la hipótesis (Supervisor + Director).
2. La narrativa de "En 30 segundos" y "Qué cambió".
3. Selección y redacción de los bullets Bien / Requiere atención.
4. Medidores de juicio: HIPÓTESIS y CONOCIMIENTO.
5. Detección de que un feedback puede volverse una ejecución.
6. El borrador del reporte.
7. *(a definir)* clasificación del tipo de aporte y paráfrasis de notas libres.

**Todo lo demás es [D] o [C]** — contadores, tiempos relativos, plantillas de
redacción de eventos, validación de campos faltantes, el timeline entero, el
texto de los feedbacks y la detección estadística de desvíos.

### Reglas de diseño que salen de esto

1. **Los números nunca los produce el modelo.** Vienen de SQL y se le pasan ya
   calculados. Regla ya vigente (`agregados.js:6`, `prompts.js:23`).
2. **Todo lo [IA] va atribuido y marcado visualmente.** El mockup lo hace: "La
   IA nota…", "La IA detecta…", siempre en ámbar, separado del texto normal.
   Nada de [IA] debe poder confundirse con [D].
3. **Lo [IA] debe poder degradarse.** Si el modelo falla o no hay presupuesto,
   la pantalla tiene que seguir sirviendo con [D] + [C]. Historia, contadores y
   la cola de "falta el dato X" funcionan sin modelo.
4. **Lo [IA] no se persiste como si fuera [D].** Si un borrador de reporte o un
   aprendizaje sugerido se guarda, debe quedar marcado su origen. Ya hay
   precedente: `aprendizaje.origen` distingue `'informe'` de carga manual.
5. **Antes de pedirle un juicio al modelo, chequear si falta un [D].** "2 de 3
   criterios" no es un problema de IA: es que los criterios no están cargados.

---

## 2. Shell / navegación por rol

**Mockup**: sidebar persistente, ítems **distintos por rol** (verificado en las
capturas, no asumido):

| Ítem | Registrador | Supervisor | Director |
|---|:--:|:--:|:--:|
| Resumen | ✓ | ✓ | ✓ |
| Aportar | ✓ | ✓ | — |
| Pruebas | ✓ | ✓ | ✓ |
| Historia | ✓ | ✓ | ✓ |
| Feedback | "Feedback recibido" + badge `2` | "Feedback recibido" + badge `2` | "Feedback" sin badge |
| Reportes | — | ✓ | ✓ |

Detalles que se leen de eso:
- El **Director no aporta** (sin "Aportar") y su ítem se llama solo "Feedback"
  sin badge — porque él **escribe** feedback, no lo recibe. Su CTA principal en
  el Resumen es "Dejar feedback →".
- Botón **"+ Crear experimento"** en el header: presente para Supervisor y
  Director, **ausente para Registrador**.
- El selector de rol arriba al centro (Registrador/Supervisor/Director) parece
  ser un control de demo, no producto.

El sidebar está scopeado al experimento ("BRIQUETAS" como título, breadcrumbs
"SECCIÓN · BRIQUETAS"). **El paso previo —lista de proyectos con sus
experimentos— sigue siendo necesario y ya existe** (`/sesuveca/proyectos`).

**Actual**: no hay shell ni sidebar. Cada rol aterriza en una ruta distinta sin
nav persistente:
- `operador` → `/sesuveca/registro` (formulario suelto, sin nav)
- `supervisor` / `gestion` → `/sesuveca/proyectos` (con 2 links en el header:
  "Conocimiento" y "Salir")

La navegación es por links puntuales (`← Proyectos`). Y la diferenciación por
rol hoy es mínima: supervisor y gestion ven **la misma página**; lo único que
cambia es que `NuevoExperimento` no se renderiza para `gestion`
(`proyectos/page.jsx:92`).

**Gap**: un layout con sidebar por rol montado sobre
`/sesuveca/experimentos/[id]/*`, con el mapa de navegación derivado de
`CAPABILITIES`. Como la página de experimento ya concentra el scope correcto
(§0), es sobre todo **repartir en secciones lo que hoy está apilado**, más las
secciones nuevas (Historia, Feedback, Pruebas).

⚠ **Dos pendientes de acceso**:
- El operador hoy va directo a `/sesuveca/registro` sin pasar por proyectos
  (`app/sesuveca/page.jsx:13`) y elige el experimento con un select dentro del
  formulario. En el mockup el Registrador **sí** tiene sidebar de experimento
  (ve Resumen, Pruebas, Historia, Feedback). Hay que decidir si entra por la
  navegación o mantiene el atajo.
- Hoy el operador está **bloqueado** de la vista de experimento:
  `experimentos/[id]/page.jsx:21` lo redirige a registrar. El mockup requiere
  levantar eso.

---

## 3. Resumen — un dashboard distinto por rol (NO EXISTE)

Es la sección más nueva del mockup: tres pantallas totalmente diferentes.
Clasificación [D]/[C]/[IA] de cada elemento en §1.

### Registrador — "¿Qué hiciste hoy en Briquetas?"
- Eyebrow "HOY · BRIQUETAS", CTA verde "Aportar al experimento →".
- 3 contadores inline: `3 pruebas activas` · `4 aportes esta semana` ·
  `1 feedback sin leer`. **Todos [C].**
- Feed "TUS ÚLTIMOS APORTES": avatar con iniciales, nombre, tiempo relativo y
  una línea describiendo el aporte.
- ⚠ **Inconsistencia del mockup**: el título dice "TUS últimos aportes" pero
  lista a 4 personas distintas (Marisol, Tomás, Marisol, Daniela) e incluye una
  validación de la supervisora. O es feed de equipo, o el título está mal.
  **A definir.**

### Supervisor — "Desde tu última revisión"
- Bajada: *"Última revisión: hace 4 días. Primero la síntesis, el detalle está
  a un clic."* — principio de diseño explícito.
- Card **"Qué cambió"**: párrafo de prosa + 3 números grandes
  (`4 aportes nuevos`, `1 inconsistencia a revisar`, `2 pruebas actualizadas`).
- Sección **"NECESITA TU ATENCIÓN"** — cola accionable, 2 tipos de ítem:
  1. *"Ejecución #3 (160 bar) contradice la hipótesis"* **[IA]** — subtítulo en
     ámbar: "**La IA nota** que el fallo coincide con presión baja, no con
     humedad — podría no ser evidencia contra la hipótesis principal."
     Botones: `Ver ejecución` · `Marcar como revisado`.
  2. *"Falta el dato de hora de prensado en el aporte de hoy"* **[C]** — "No
     bloqueante, pero afecta la comparación entre turnos si se repite."
     Botones: `Pedir a Marisol` · `Ignorar`.
- Sección **"TODO LO DEMÁS"**: una sola línea en itálica y gris —
  *"3 aportes validados sin inconsistencias — visibles en Historia cuando
  quieras revisarlos."*

### Director — "En 30 segundos"
- "Última visita: hace 4 días."
- Card con **conclusión en prosa en negrita** [D+IA]: *"Bajando al 12% de
  humedad, la resistencia se mantiene y el secado baja de 14.5 a 9.4 horas —
  dentro de la meta."* + párrafo secundario.
- **5 medidores con barra**: HIPÓTESIS → "Confirmándose" [IA] · ÉXITO → "2 de 3
  criterios" [C] · EJECUCIÓN → "8 ejecuciones" [C] · CONOCIMIENTO → "Costo aún
  abierto" [IA] · DOCUMENTACIÓN → "Validado por Daniela" [D].
- Dos columnas: **BIEN** (3 bullets) / **REQUIERE ATENCIÓN** (3 bullets). Ojo
  al matiz: el encabezado de sección dice "QUÉ SALIÓ MAL" pero la card se
  titula "REQUIERE ATENCIÓN" — lenguaje suavizado a propósito.
- "ACCESO RÁPIDO": `Ver historia completa` · `Dejar feedback →` (primario).

**Actual**: no existe ninguna de las tres. `app/sesuveca/page.jsx` es un
redirect puro; `proyectos/page.jsx` es una lista plana sin síntesis, sin
narrativa, sin contadores, sin cola de acción.

Lo más cercano es `Anomalias.jsx` ("Para revisar": desvíos por z-score +
silencio de registros), pero:
- Es **solo lectura** — sin `Marcar como revisado`, `Ignorar` ni `Pedir a X`.
- **No persiste estado**: se recalcula en cada carga, así que un desvío ya
  revisado vuelve a aparecer para siempre.
- Vive dentro de la página del experimento, no en un resumen.
- Sí acierta en el tono: el `sv-disclaimer` ("sirve para mirarlo, no para
  concluir") es el mismo criterio que el "La IA nota…" del mockup.

**Requisitos de datos que esto implica y hoy no existen**:
- `ultima_visita` / `ultima_revision` **por usuario y por experimento** [D].
- Estado persistido por ítem de atención: `revisado` / `ignorado` / `pedido`.
- Campos de experimento: **hipótesis**, **criterios de éxito** y **metas** [D] —
  no existen en `001_initial.sql`. Sin eso no se computa "Confirmándose", "2 de
  3 criterios" ni "dentro de la meta", y el prompt actual **prohíbe
  explícitamente** comparar contra objetivos no definidos (`prompts.js:44`).
- Definición de completitud para los medidores CONOCIMIENTO y DOCUMENTACIÓN.

**Reuso disponible**: `Pedir a Marisol` es exactamente una `tarea` asignada —
la tabla `tarea` y `POST /api/sesuveca/tareas` ya existen y sirven tal cual.

---

## 4. Aportar / Registrar datos

**Mockup** (pantalla "Cuéntanos qué pasó"):
- Bajada: *"Una sola acción. Habla, escribe o adjunta evidencia — la solución
  organiza el resto."*
- **Es un wizard**: hay 4 puntos de progreso bajo el título, el primero activo.
  Lo que se ve es el **paso 1 de 4** (elegir vía de entrada), no un formulario
  completo.
- 3 tarjetas: `Hablar` (descartada) · `Escribir` · `Adjuntar evidencia` (foto,
  resultado o archivo).
- Pie: *"No hace falta decidir de antemano de qué tipo de información es —
  actividad, resultado o bloqueo. Todo entra como un aporte."* → esa
  clasificación es lo único **[IA]** de la pantalla; el resto es captura de [D].
- No hay selector de experimento, porque el espacio ya está scopeado a uno.

**Actual** (`RegistroForm.jsx`): pantalla única, no wizard. Selector de
experimento (con memoria del último en `localStorage`) → campos del template →
nota libre + botón de dictado → guardar. Muestra "Tus últimos registros" y
"Tus tareas" con check optimista.

### Adjuntar archivos — el estado real es mejor de lo que parecía

**El backend ya soporta adjuntos de punta a punta.**

| Capa | Estado |
|---|---|
| Columna `registro.adjuntos jsonb NOT NULL DEFAULT '[]'` | ✅ existe (`001_initial.sql:125`) |
| `crearRegistro({ adjuntos })` | ✅ acepta y persiste |
| `normalizarAdjuntos()` — máx 10, forma `{url, tipo: 'imagen'\|'audio', nombre}` | ✅ existe (`registros.js:150`) |
| Regla "registro vacío" ya cuenta adjuntos como contenido válido | ✅ (`registros.js:37`) |
| `POST /api/sesuveca/registros` pasa `adjuntos` del body | ✅ (`registros/route.js:22`) |
| `listRegistros` / `listRegistrosDeOperador` devuelven `adjuntos` | ✅ |
| **Endpoint de subida que devuelva una URL** | ❌ **no existe** |
| **Almacenamiento de blobs** (Vercel Blob / S3 / etc.) | ❌ **no configurado** |
| **UI: input de archivo en `RegistroForm.jsx`** | ❌ no existe |
| **UI: render de adjuntos** en registros del experimento | ❌ no se muestran |

`normalizarAdjuntos` **exige un `url` ya existente** — descarta cualquier
adjunto sin él. El contrato está definido y espera que algo suba el archivo
primero y devuelva la URL. Ese "algo" es lo que falta.

Ojo, `POST /api/sesuveca/documentos` **no sirve** como modelo directo: extrae
el texto del archivo y **descarta el binario** (solo guarda el texto en Redis
para el digest). Para evidencia hace falta conservar el archivo real.

**Trabajo concreto**: elegir storage → endpoint de upload que devuelva
`{url, tipo, nombre}` → input de archivo en el formulario → render de miniatura
/ link en las vistas de lectura. Sin migración de base.

---

## 5. Pruebas y ejecuciones (PARCIAL — falta el nivel "ejecución")

**Mockup**:
- Bajada: *"Cada prueba es un formato repetible. Puede tener varias ejecuciones
  con distintas condiciones."*
- Lista tipo acordeón, cada prueba con **ícono propio** y línea de meta
  "`N` ejecuciones · última hace `X`" [C]:
  - Resistencia a compresión — 4 ejecuciones · hace 2 días
  - Tiempo de secado — 3 ejecuciones · hace 1 día
  - Costo por unidad — 1 ejecución · hace 6 días *(expandida)*
- Fila de ejecución expandida: fecha (`12 ago`) + resumen del resultado
  ("Secado adicional por deshumidificación previa → costo estimado **+3.1%** vs.
  proceso actual") + **badge de estado ámbar `parcial`**.
- Las ejecuciones se referencian con número en todo el producto ("Ejecución
  #3", "#4") — tienen identidad estable y visible.

**Actual**: esta es la sección con más faltante estructural (§0). Hoy el
experimento va directo a registros; no existe ni `prueba` ni `ejecución`.

Lo que falta:
- **`prueba`** como entidad, con **su propio template versionado**. Hoy el
  template cuelga del experimento y es uno solo, pero las tres pruebas de la
  captura necesitan campos distintos (kgf / horas / % de costo). Sin datos que
  migrar, es reescribir `001_initial.sql` — ver §0.
- **`ejecución`**: hoy los registros son lista plana por fecha, sin agrupador ni
  numeración estable. Define las condiciones de la corrida (160 bar vs 180 bar),
  que hoy serían campos sueltos repetidos en cada registro.
- **Estado por ejecución** (`parcial` / completo).
- **Resumen por ejecución** — hoy se muestran chips de valores crudos vía
  `ValoresLeidos`.
- **Reuso de pruebas entre experimentos**: los nombres del mockup suenan a
  formatos aplicables a más de un experimento. **A definir** si `prueba` cuelga
  de un experimento (FK simple) o si hay una biblioteca de formatos compartida.

Lo que **sí** se puede reusar: `proyectos/page.jsx:83-85` ya renderiza la misma
forma de línea de meta que pide el mockup —

```jsx
{Number(e.registros_count)} registros · {haceCuanto(e.ultimo_registro)}
```

— contra `4 ejecuciones · última hace 2 días`. Misma estructura, distinta unidad
de conteo. Y `TemplateEditor.jsx` ya resuelve la edición de campos versionados;
habría que reapuntarlo de experimento a prueba.

Nota de acceso: "Pruebas" aparece en el sidebar del Registrador, pero hoy el
operador no llega a ninguna vista de experimento
(`experimentos/[id]/page.jsx:21` lo redirige).

---

## 6. Historia — memoria del experimento (NO EXISTE)

**Mockup**:
- Bajada: *"No se escribe a mano — emerge de los aportes, validaciones y
  decisiones del equipo."* Recordar (§1): **"emerge" = derivado de eventos, no
  "escrito por IA"**. Esta pantalla se puede construir entera con [D] + [C].
- Timeline vertical con línea conectora y **puntos de color que codifican el
  tipo de evento**:
  - 🟢 verde lleno → aporte / registro / evidencia adjunta
  - 🔵 azul hueco → validación o decisión estructural (validó ejecución, creó
    prueba)
  - 🟠 ámbar hueco → feedback
- Cada entrada: timestamp · título en negrita (`actor + verbo + objeto`) ·
  línea de descripción.
- Tipos de evento visibles: **aportó resultado**, **validó ejecución**,
  **registró incidencia no planificada**, **dejó feedback**, **adjuntó
  evidencia fotográfica**, **creó prueba**.
- Detalles que muestran qué carga cada evento:
  - *"Humedad 12%, 180 bar → 47.2 kgf, sin fisuras visibles a las 48h. Cumple
    el criterio de éxito."* → el resultado se evalúa contra un criterio.
  - *"Confirmó que el fallo a 160 bar se debe a presión insuficiente, no a la
    humedad. Sugiere no bajar de 175 bar."* → **[D]**: la validación lleva
    conclusión + recomendación escritas por la supervisora.
  - *"Se documentó el cambio de secadero para no perder trazabilidad del
    lote."* → trazabilidad explícita.
  - El feedback se cita textual y aclara **"Visible para todo el equipo."**

**Actual**: no existe nada equivalente. La página del experimento muestra
"Registros" como lista plana de valores crudos. No hay:
- tabla/key de **eventos** — los hechos viven dispersos en `registro`, `tarea`
  y `experimento`, y varios tipos (validación, incidencia, feedback, creación
  de prueba) no se registran en ningún lado;
- noción de **validación** de un registro/ejecución por el supervisor;
- plantillas de redacción por tipo de evento.

---

## 7. Feedback recibido (NO EXISTE)

**Mockup**:
- Bajada: *"Lo que Rafael comparte sobre el experimento, en un solo lugar."*
- Cada feedback: avatar + nombre + **badge de alcance** + fecha relativa +
  **ancla** — todo [D]:
  - Card 1 → badge `Todo el equipo` · "hace 2 días · **Costo por unidad**"
    (anclado a una **prueba**)
  - Card 2 → badge `Privado a Daniela` · "hace 6 días · **Experimento
    general**" (sin ancla a prueba)
- Card 1 lleva además un **bloque [IA]** con borde ámbar: *"La IA detecta que
  este comentario podría convertirse en una nueva ejecución de 'Costo por
  unidad' con un lote de mayor tamaño."* → `Descartar` · `Convertir en
  ejecución`.
- Card 2 **no** tiene bloque de IA — la sugerencia aparece solo cuando hay algo
  accionable, no en todos los comentarios.
- ⚠ **Inconsistencia del mockup**: esta pantalla se muestra con el sidebar de
  Registrador, pero incluye un feedback "Privado a Daniela". O el sidebar de la
  captura es genérico, o falta el filtrado por destinatario. **A definir.**

**Actual**: no existe ningún sistema de comentarios/feedback en sesuveca — sin
tabla, sin endpoint, sin componente. Necesita: entidad feedback con `autor`,
`alcance` (equipo | privado a X), `ancla` (prueba | experimento general),
estado leído/no leído por destinatario (para el badge), y la detección [IA] →
acción "convertir en ejecución".

Referencia de patrón en el repo: Kai/Aria hacen algo análogo con
`[ARIA_SUGGESTION]` → cola `kai:{tenant}:aria_suggestions` que Kai valida. Otro
producto, mismo esquema de "sugerencia detectada + aceptar/descartar".

---

## 8. Reportes (PARCIAL — existe como "Informe", con otra forma)

**Mockup**:
- Título "El reporte, como subproducto" + bajada *"No nace de cero — se
  sintetiza a partir de lo que ya quedó registrado."*
- Una card: **"Reporte quincenal — Briquetas"** / "Cubre del 05 al 18 de agosto
  · 4 aportes, 8 ejecuciones, 2 feedback" [C] / botón `Generar borrador →`.
- Tres cosas implícitas: el reporte es **periódico** (ventana fija), declara
  **de qué material se alimenta**, y produce un **borrador** — un artefacto que
  después se edita, no una vista efímera.
- Visible para Supervisor y Director; **no** para Registrador.

**Actual** (`Informe.jsx`): existe, pero con otra forma:
- Vive **dentro** de la página del experimento, no como sección top-level.
- Se genera on-demand vía `POST /api/sesuveca/agent` con 3 atajos (últimos 7
  días / últimas 24 h / qué observar) — no hay ventana quincenal.
- El resultado es **efímero**: estado de React, se pierde al navegar.
- El render sí es rico y reusable: título, titular, métricas, hallazgos,
  recomendaciones, y un pie con **confianza + base muestral** — buen criterio ya
  implementado que el mockup no muestra pero conviene conservar.
- El comentario del código (`Informe.jsx:11-14`) declara "es una VISTA
  generada, nunca una estructura persistida" — el mockup pide lo contrario (un
  borrador guardado). **Decisión de arquitectura a tomar**, y si se persiste,
  marcar el origen [IA] (regla 4 de §1).

---

## 9. Principios de diseño que el mockup deja explícitos

1. **Síntesis primero, detalle a un clic** (bajada del Resumen de Supervisor).
2. **Solo lo excepcional ocupa espacio**: lo normal se colapsa en una línea
   gris ("TODO LO DEMÁS: 3 aportes validados sin inconsistencias"). Coincide con
   `Anomalias.jsx:37`, que directamente no renderiza si no hay nada.
3. **La IA siempre está atribuida y marcada visualmente**: "La IA nota que…",
   "La IA detecta que…", siempre en ámbar, distinto del texto normal. Nunca
   afirma como hecho del sistema. Ver §1, regla 2.
4. **Lenguaje suavizado y no bloqueante**: "REQUIERE ATENCIÓN" en vez de "MAL";
   "No bloqueante, pero…"; "Para revisar" en vez de "Error".
5. **Prosa en lugar de datos crudos**: aportes, ejecuciones e historia se
   describen en lenguaje natural, no como chips de `campo: valor`. Pero ojo
   (§1): esa prosa es mayormente **plantilla sobre datos**, no IA.
6. **Todo evento tiene actor visible**: nombre + avatar de iniciales en cada
   ítem, en todas las pantallas.

---

## 10. Otras diferencias puntuales

- **"+ Crear experimento"**: en el mockup es botón fijo del header para
  Supervisor **y Director**. Actual: `NuevoExperimento` solo para `supervisor`,
  embebido por proyecto; `gestion` no puede crear. Chequear si se le da esa
  capability.
- **Conocimiento** (documentos + aprendizajes) **no aparece en ningún sidebar
  del mockup**. Hoy es un link suelto en el header de Proyectos, con capability
  `documento:gestionar` (solo supervisor). **A definir** si se absorbe en
  Historia/Reportes.
- **Badges de no leído**: el mockup los usa. Hoy no se trackea "leído" para
  nada.
- **Estado del experimento como identidad**: el mockup lo muestra como
  "· *vivo*" con punto verde. Hoy `estado` es `activo|pausado|cerrado` y no se
  muestra en ninguna vista.
- **Naming de roles**: mockup usa Registrador/Supervisor/Director; el código usa
  `operador`/`supervisor`/`gestion`, con CHECK constraint en `usuario`.
- **Tareas no aparecen como sección** en el sidebar del mockup, pero están
  implícitas ("Pedir a Marisol"). Hoy `Tareas` es un bloque dentro del
  experimento y "Tus tareas" dentro del registro. **A definir** dónde viven.

---

## 11. Resumen — qué falta construir

| # | Sección / feature del mockup | Clase | Estado actual |
|---|---|:--:|---|
| 0 | `proyecto → experimento → aporte` | [D] | ✅ Ya existe |
| 0 | Ruta de entrada proyecto → experimento | — | ✅ Ya existe (`proyectos/page.jsx` → `experimentos/[id]`) |
| 0 | Nivel **prueba** con template propio versionado | [D] | ❌ Falta — schema en limpio, sin migración |
| 0 | Nivel **ejecución** (numerada, condiciones, estado) | [D] | ❌ Falta |
| 0 | Campos `hipótesis`, `criterios de éxito`, `metas` en el experimento | [D] | ❌ No existen — **bloquean casi todo lo [IA] del Director** |
| 2 | Sidebar/shell por rol sobre `/experimentos/[id]` | — | 🟡 El scope ya existe como página única; falta repartirlo en secciones |
| 2 | Acceso del operador a la vista de experimento | — | ❌ Hoy está redirigido fuera (`experimentos/[id]/page.jsx:21`) |
| 3 | Resumen Registrador (contadores + feed) | [C] | ❌ No existe (pero es todo SQL) |
| 3 | Resumen Supervisor: "qué cambió" + contadores | [C] | ❌ No existe |
| 3 | Resumen Supervisor: cola "necesita tu atención" | [C]+[IA] | 🟡 `Anomalias.jsx` detecta [C], pero solo lectura y sin estado |
| 3 | Resumen Director: narrativa + bullets bien/mal | [IA] | ❌ No existe |
| 3 | Medidores del Director | [C]+[IA] | ❌ No existe, y faltan los [D] de base |
| 3 | `última visita/revisión` por usuario+experimento | [D] | ❌ No existe |
| 3 | Acciones `Marcar revisado` / `Ignorar` / `Pedir a X` | [D] | 🟡 "Pedir a X" reusa `tarea`; el resto no |
| 4 | Aportar: vía voz | — | 🚫 Descartada |
| 4 | Aportar: escribir (nota libre) | [D] | ✅ Ya existe |
| 4 | Aportar: **adjuntar archivos** | [D] | 🟡 **Datos y API listos**; faltan storage, upload y UI |
| 4 | Aportar como wizard de 4 pasos | — | ❌ Hoy es formulario único |
| 4 | Clasificación del tipo de aporte | [IA] | ❌ No existe |
| 5 | Pruebas como formato repetible con template propio | [D] | ❌ Falta — hoy hay un solo template por experimento |
| 5 | Ejecuciones numeradas bajo una prueba | [D] | ❌ Falta |
| 5 | Estado por ejecución (badge `parcial`) | [C]/[D] | ❌ Falta |
| 5 | Editor de campos versionados | [D] | ✅ `TemplateEditor.jsx` existe — hay que reapuntarlo a `prueba` |
| 6 | Historia (timeline de eventos) | [D]+[C] | ❌ No existe — **pero no necesita IA** |
| 6 | Validación de ejecución por el supervisor | [D] | ❌ No existe |
| 7 | Feedback recibido (alcance, ancla, no leído) | [D] | ❌ No existe |
| 7 | "Convertir feedback en ejecución" | [IA] | ❌ No existe |
| 8 | Reportes periódicos con borrador persistido | [IA] | 🟡 `Informe.jsx` genera on-demand y efímero |
| 10 | Estado del experimento visible ("vivo") | [D] | 🟡 El campo existe, no se muestra |
| 10 | Badges de no leído | [C] | ❌ No se trackea nada como leído |

Leyenda: ✅ listo · 🟡 parcial · ❌ falta · 🚫 descartado.

---

## 12. Puntos a definir antes de implementar

1. **`ejecución`**: ¿tabla propia con FK desde `registro`, o una columna
   agrupadora en `registro` (`ejecucion_nro` + condiciones)? La tabla permite
   estado y condiciones propias; la columna es una migración mucho más barata.
2. **¿El `template` baja al nivel de `prueba`?** Hoy es uno por experimento
   (`template.experimento_id`). Las tres pruebas del mockup necesitan campos
   distintos, así que parece inevitable. Sin datos que migrar es diseño en
   limpio; lo único a preservar es el versionado + `registro.template_version`,
   que sigue haciendo falta para producción.
3. **Hipótesis, criterios de éxito y metas**: ¿se cargan como [D] estructurado
   (`{campo, operador, umbral}` → evaluable en SQL) o como prosa (obliga a [IA]
   para todo)? Es la decisión con más impacto en cuánta IA hace falta.
4. ¿Una `prueba` cuelga de **un solo experimento** (FK simple), o hay una
   biblioteca de formatos reusables entre experimentos?
5. **Acceso del Registrador**: en el mockup ve el espacio del experimento
   (Resumen, Pruebas, Historia, Feedback). Hoy está redirigido fuera. ¿Se le
   abre la vista, y entra navegando o mantiene el atajo a registrar?
6. Las líneas de prosa de Historia y del feed: ¿**plantilla determinística** o
   generación [IA]? La plantilla es gratis, instantánea y testeable.
7. Las notas libres: ¿se muestran textuales [D] o parafraseadas [IA]?
8. "Incidencia no planificada": ¿es un tipo de aporte que el operador marca
   [D], o una clasificación [IA] de la nota?
9. El feed del Registrador: ¿son **sus** aportes o los del equipo? (el mockup
   se contradice).
10. Feedback "Privado a X": ¿lo ve el Registrador? (el mockup lo muestra en su
    sidebar).
11. ¿"Aportar" pasa a ser un wizard de 4 pasos, o queda como formulario único?
    Y al aportar, ¿se elige prueba y ejecución, o solo experimento como hoy?
12. ¿El reporte se **persiste** como borrador editable, contra la regla actual
    de "informe = vista generada, nunca estructura"?
13. ¿Dónde viven **Conocimiento** y **Tareas** en el nuevo shell?
14. ¿Se renombran los roles en UI, en DB, o en ninguno?
15. Storage para adjuntos: ¿Vercel Blob, S3, u otro?

Este es el análisis; no se tocó código.
