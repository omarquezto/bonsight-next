# SESUVECA — plan de rediseño hacia el flujo del mockup

Plan de ejecución de los cambios identificados en
[`sesuveca-mockup-analysis.md`](./sesuveca-mockup-analysis.md).

## Decisiones tomadas

| Tema | Decisión |
|---|---|
| Jerarquía | `proyecto → experimento → prueba → ejecución → aporte` |
| Espacio del mockup | Es el **experimento** (`/sesuveca/experimentos/[id]`) |
| Hipótesis | **Prosa libre** en `experimento.hipotesis` → interpretable por [IA] |
| Criterios de éxito | **Estructurados y evaluables** (`{campo, operador, umbral}`) → "2 de 3 criterios" es [C] |
| `prueba` | FK simple a un experimento. Sin biblioteca compartida |
| `template` | Baja de `experimento` a `prueba`. Sigue versionado |
| Datos existentes | Descartables — schema en limpio, sin migración incremental |
| Voz / dictado | Descartado |

Clasificación [D] dato · [C] calculado · [IA] modelo: ver §1 del análisis.

---

## Fase 1 — Schema en limpio  ✅ **hecha**

Reescribir `001_initial.sql` con la jerarquía completa y resetear.

Verificado sobre datos de demo: `evaluarCriterios` devuelve **2 de 3 criterios**
calculado en SQL, y las pruebas dan 4 / 3 / 1 ejecuciones — igual que el mockup.

**1.1** Reescribir `lib/sesuveca/db/migrations/001_initial.sql`:
- `experimento` + `hipotesis text`, sin `template_version`
- `criterio_exito` (nueva) — evaluable en SQL
- `prueba` (nueva) — con `template_version` vigente
- `template` — de `experimento_id` a `prueba_id`
- `ejecucion` (nueva) — numerada, con condiciones, estado y validación
- `registro` — `+ ejecucion_id` (nullable), `+ tipo`, `template_version` nullable

**1.2** Libs de datos:
- `lib/sesuveca/db/pruebas.js` (nueva) — CRUD + template versionado
- `lib/sesuveca/db/ejecuciones.js` (nueva) — CRUD + numeración + validación
- `lib/sesuveca/db/criterios.js` (nueva) — CRUD + evaluación [C]
- `experimentos.js` — sacar template, sumar hipótesis
- `registros.js` — aceptar `ejecucionId` y `tipo`
- `agregados.js` / `anomalias.js` — reapuntar a campos por prueba

**1.3** Rutas API: `pruebas`, `ejecuciones`, `criterios`; ajustar
`experimentos/[id]` y `registros`.

**1.4** Reset y verificación:
```
DROP SCHEMA sesuveca CASCADE;
npm run sesuveca:migrate
npm run sesuveca:seed
npm run sesuveca:usuario
```

**1.5** Seed de demo con los datos de las capturas (Briquetas: 3 pruebas,
8 ejecuciones, criterios, hipótesis) — para poder ver las pantallas con
contenido real.

> **Regla que se conserva**: `template` sigue versionado y `registro` sella su
> `template_version`. No es por los datos de hoy (descartables) sino porque los
> campos van a cambiar con registros encima en producción.

---

### Pendiente de Fase 1

- **Recrear el supervisor**: el reset se llevó los usuarios.
  `npm run sesuveca:usuario "Oscar" developer@bonsight.co supervisor`
  (el script pide la contraseña por consola, así que va a mano).
- Volver a correr `npm run sesuveca:seed:demo` después, si se quiere la
  validación de la ejecución #3 firmada.

---

## Fase 2 — Shell y navegación  ✅ **hecha**

- Layout `/sesuveca/experimentos/[id]/layout.jsx` con sidebar por rol
- Secciones como rutas hijas: `resumen`, `aportar`, `pruebas`, `historia`,
  `feedback`, `reportes`
- Mapa de nav en `lib/sesuveca/nav.js`, derivado de capabilities
- Repartido lo que estaba apilado en `experimentos/[id]/page.jsx`
- Abierto el acceso del operador al espacio y a `/proyectos`
- Header con nombre + estado ("· vivo")
- "+ Crear experimento" pasó de `rol === 'supervisor'` a
  `can(rol, 'experimento:gestionar')`, así le aparece también al Director

Verificado contra el server corriendo. Sidebar por rol:

| Rol | Secciones |
|---|---|
| operador | Resumen · Aportar · Pruebas · Historia* · Feedback recibido* |
| supervisor | Resumen · Aportar · Pruebas · Historia* · Feedback recibido* · Reportes |
| gestion | Resumen · Pruebas · Historia* · Feedback* · Reportes |

`*` = pendiente, se muestra apagada con su fase.

Coincide con la tabla del mockup: el Director no tiene "Aportar", su ítem se
llama solo "Feedback", y el Registrador no tiene "Reportes".

**El guard no es cosmético**: `/reportes` devuelve 404 para un operador aunque
escriba la URL a mano (`guardSeccion` chequea la misma capability que arma el
menú).

### Refactor que salió de acá

`lib/sesuveca/auth/capabilities.js` (nuevo) separa la tabla de capacidades —que
es pura— de `guards.js`, que importa la sesión y solo corre en el servidor. Sin
esa separación, el sidebar (componente cliente) arrastraba el módulo de sesión
al bundle del navegador y el build fallaba. `guards.js` re-exporta `can` y
`CAPABILITIES` para no romper a quien ya los importaba de ahí.

---

## Fase 3 — Pruebas y ejecuciones (UI)  ✅ **hecha**

- Acordeón de pruebas con `N ejecución/ejecuciones · última hace X` [C]
- Editor de ejecución: condiciones (pares clave/valor), estado y resumen
- Ejecución expandible → qué criterios cumple, calculado en SQL
- ABM de criterios de éxito, junto a las pruebas (es donde se conocen los campos)
- `TemplateEditor` por prueba, alta de prueba y de ejecución, validación

### Por qué las condiciones son texto libre

`ejecucion.condiciones` es JSONB sin schema. Al cargar una ejecución, la UI
sugiere (`datalist`) las claves ya usadas en otras ejecuciones de la misma
prueba: si una corrida dice `presion` y otra `presion_bar`, la comparativa queda
partida en dos columnas que no se cruzan.

Declararlas en la prueba (como el template) sería más estricto pero agrega otra
estructura versionada. Se dejó libre + sugerencia. **A revisar** si en la
práctica las claves derivan igual.

### Lo que valida el diseño

La comparativa entre ejecuciones muestra, solo con datos [C]:

```
#3  presion_bar 160, humedad_objetivo 12  →  resistencia 38.4   falla
#4  presion_bar 180, humedad_objetivo 12  →  resistencia 47.2   cumple
```

Misma humedad, distinta presión. Es exactamente lo que el mockup le atribuye a
la IA —*"el fallo coincide con presión baja, no con humedad"*— y sale de un
`GROUP BY`. El modelo, cuando entre, redacta sobre esto; no lo deduce.

### Bugs encontrados y corregidos

- **`cerrada_en` quedaba seteada en estados abiertos.** `parcial` cuenta como
  abierta (RegistroForm le sigue ofreciendo la corrida), pero el `CASE` la
  dejaba con fecha de cierre al volver de `completa`. Verificadas las 6
  transiciones.
- **`Number(null)` es `0`, que es finito.** Un criterio con campo pero sin
  umbral pasaba la validación y se guardaba comparando contra cero en silencio.
  Ahora `esNumero()` chequea `null`/`undefined`/`''` antes de convertir.

---

## Fase 4 — Aportar + adjuntos  ✅ **hecha**

### El malentendido que hubo que corregir

El plan decía "storage + endpoint de upload". **Estaba mal.** El objetivo de
adjuntar no es guardar archivos para mirarlos después, es que la información
entre al sistema — como dice el mockup: *"Una sola acción. Habla, escribe o
adjunta evidencia — la solución organiza el resto."*

Y esa pregunta —"¿por qué antes no hacía falta blob storage?"— tiene respuesta:
**porque nunca se guardó nada.** `POST /api/sesuveca/documentos` recibe el
archivo, extrae el texto y descarta el binario. El PDF ni se parsea localmente:
se le manda a Haiku como bloque `document` (`extraer.js:34`).

Si el objetivo es procesar y no archivar, **el problema de storage no existe**.
No hay Vercel Blob, ni bytea, ni S3.

Lo que confundió: `registro.adjuntos` guardaba `{url, tipo: 'imagen'|'audio'}` —
residuo del diseño viejo (retener fotos y notas de voz). La voz se descartó y
las imágenes quedan fuera por ahora, así que esa columna codificaba una
suposición que ya no aplica. Se eliminó.

### El flujo

```
1. Operador elige prueba y ejecución
2. Adjunta el PDF / planilla / informe
3. POST /adjuntos/analizar
     → extraerTexto()      Haiku lee el PDF, mammoth el DOCX, XLSX las planillas
     → proponerValores()   Haiku busca los campos del template en ese texto
     → devuelve {texto, valores, evidencia}   SIN guardar nada
4. El formulario se precarga, con la cita textual de dónde salió cada valor
5. El operador verifica y confirma
6. POST /registros  → registro + adjunto en UNA transacción
7. El adjunto queda `pendiente`
8. El supervisor lo revisa → `sumado` (entra al digest) o `descartado`
```

Los 4 puntos de progreso de "Aportar" en el mockup encajan acá: elegir vía →
cargar → revisar lo que el sistema entendió → confirmar.

### La regla que sostiene todo

**Los valores se PROPONEN, no se escriben.** Si el modelo lee "47,2 kgf" y el
sistema lo guarda solo, el registro dice que lo cargó Marisol cuando lo dedujo
un modelo: la trazabilidad de RF-04 estaría mintiendo. Con el operador
confirmando, el dato vuelve a ser [D].

Por eso cada campo precargado muestra **la frase textual del documento** de
donde salió, se pinta distinto de uno tipeado, y la evidencia desaparece si la
persona lo edita. Confirmar sin poder verificar no es confirmar.

### Nada entra al conocimiento solo

Decisión del usuario: el supervisor analiza y decide. Un adjunto nace
`pendiente` y solo pasa al digest si alguien lo promueve. El digest tiene techo
duro de 40.000 caracteres — llenarlo con material operativo desplazaría los
informes de proceso que sí importan.

Promover reusa `addDocumento()`, que ya existía: no hizo falta maquinaria nueva
de conocimiento.

### Tabla `adjunto`, no columna JSONB

Justificación correcta (la primera que di —peso de fila— era falsa: Postgres
TOASTea los valores grandes solo): **cada adjunto tiene estado propio y
mutable**. El supervisor revisa uno sin tocar los demás. Dentro de un array
JSONB eso es leer-modificar-escribir el array completo, y dos revisiones
simultáneas se pisan. Además la cola es `WHERE estado = 'pendiente'` con índice
parcial, contra desplegar `jsonb_array_elements` sobre cada registro.

### Verificado end-to-end

Informe de laboratorio de prueba contra "Resistencia a compresión":

| Campo | Propuesto | Evidencia citada |
|---|---|---|
| humedad | 12 | "Humedad de entrada al prensado ......... 12 %" |
| presion | 180 | "Presión de prensado aplicada ........... 180 bar" |
| resistencia | 47.2 | "Resistencia media a compresión: 47,2 kgf" |
| fisuras | sin fisuras | "No se observan fisuras en ninguna de las tres probetas" |

Tomó la **media** y no la probeta 1, resolvió la coma decimal, y mapeó la frase
libre a la opción del enum.

**El mismo archivo contra "Costo por unidad" propuso 0 campos** — el documento
dice "el costo no se evalúa en este informe" y no inventó nada. Esa es la prueba
que importaba.

Guards verificados por HTTP: el operador recibe 403 en la cola de revisión y en
la promoción al conocimiento.

### Pendiente

- **Imágenes**: fuera de alcance por ahora (decisión del usuario). `extraer.js`
  no soporta formatos de imagen; sumarlas implicaría visión y una decisión
  aparte sobre qué se hace con una foto.
- El mockup pide wizard de 4 pasos; hoy es formulario único con el adjunto
  arriba de los campos. Funciona igual, pero no es la misma UX.

---

## Fase 5 — Historia  ✅ **hecha**

### No hay tabla de eventos

El plan decía "tabla `evento` + escritura desde cada mutación". Se hizo distinto:
**el timeline se DERIVA** de las tablas que ya existen, uniendo sus marcas de
tiempo (`lib/sesuveca/db/historia.js`).

La bajada del mockup lo dice literal: *"emerge de los aportes, validaciones y
decisiones"*. Un log paralelo no emerge, se escribe.

Por qué así:

| | Log de eventos | Derivado |
|---|---|---|
| Puede desincronizarse | Sí — un script o una corrección a mano y la historia miente | No: es la misma fila |
| Datos anteriores | Requiere backfill | Aparecen solos |
| Borrar una ejecución | Hay que acordarse de limpiar el log | Su entrada desaparece sola |
| Costo de escritura | Cada mutación tiene que acordarse | Cero |

**El límite**: solo se pueden contar hechos que dejaron una fila con fecha. Un
cambio de estado sin columna propia —"pasó de parcial a completa"— no se
reconstruye. Si algún día hace falta registrar eso, ahí sí conviene la tabla;
hasta entonces sería mantenerla por nada.

### La redacción no pasa por el modelo

`lib/sesuveca/historia/narrar.js` tiene una plantilla por tipo de hecho.
Determinístico, gratis, instantáneo y testeable. Cuando el texto lo escribió una
persona —la nota del operador, la conclusión del supervisor— se muestra
**textual**: parafrasearlo sería cambiar un dato por una interpretación.

### Migración 002, sin destruir

Faltaba `creado_por` en `prueba`, `ejecucion` y `criterio_exito`: el mockup
muestra un actor en cada entrada ("Daniela creó la prueba") y el timeline se
deriva, así que la atribución tiene que estar en las tablas.

Se hizo como **migración aditiva** en vez de editar 001 y borrar todo. Es
aditiva y no destruye nada, y cada wipe le costaba al usuario recrear su cuenta
de supervisor a mano. El acuerdo de "podemos borrar todo" es un permiso, no una
obligación: si se puede evitar, se evita.

### Recuperar la autoría sin borrar nada

El supervisor se da de alta a mano (el script pide contraseña por consola) y
suele venir después del seed. Correr el seed sin supervisor deja las decisiones
de estructura sin autor y la Historia las lee como *"Alguien creó la prueba"*.

Por eso `seed-demo.mjs` ahora **completa la autoría** al volver a correrlo, en
vez de no hacer nada:

```
npm run sesuveca:usuario "Daniela Vargas" daniela@sesuveca.com supervisor
npm run sesuveca:seed:demo     → "Autoría completada en 15 fila(s)"
```

También restaura la validación de la ejecución #3, que es la entrada más
interesante del timeline: es donde queda escrito por qué falló la corrida de
160 bar.

### Verificado

24 hechos derivados sobre los datos de demo, en orden y con color por tipo:

```
[verde] Hoy, 06:21    Marisol Peña aportó — Resistencia a compresión, ejecución #4
                      Humedad 12 % · Presión 180 bar · Resistencia 47.2 kgf. Sin fisuras a las 48 h.
[azul ] Hace 3 días   Daniela validó la ejecución #3
                      Confirmado: el fallo a 160 bar se debe a presión insuficiente, no a la humedad.
[verde] Ayer, 06:21   Tomás Reyes registró una observación
                      El secadero 2 quedó fuera de servicio media jornada.
```

Se agregó desempate `ORDER BY ocurrido_en DESC, tipo, ref_id`: sin él, dos
hechos del mismo instante —lo normal al definir varias pruebas de una sentada—
salían en orden distinto en cada carga y la lista saltaba al refrescar.

---

## Fase 6 — Feedback  ✅ **hecha**

Migración `003_feedback.sql`: tablas `feedback` y `feedback_lectura`.

### Desviación del mockup: los privados son privados

El mockup muestra un feedback marcado **"Privado a Daniela" dentro de la vista
de un registrador**. Eso no se implementó: un privado lo ven su autor y su
destinatario, nadie más.

Replicarlo tal cual habría dejado una etiqueta que promete privacidad sobre un
mensaje que cualquiera lee. Se asumió que es una inconsistencia de la maqueta
—las capturas reusan el mismo sidebar— y no una decisión de producto. **Si era
intencional, hay que revisarlo.**

La condición vive en `visibilidad()` (`lib/sesuveca/db/feedback.js`), en un solo
lugar, y la usan todas las consultas del módulo. Duplicada en cada una, tarde o
temprano alguna se olvida y filtra.

**También se filtra en la Historia**: el timeline lo lee cualquiera del
experimento, así que solo aparecen los de alcance `equipo`. Un privado ahí sería
filtrarlo por la puerta de atrás.

### [IA] que propone, persona que decide

`analizarFeedback()` corre **una vez al escribir** el comentario y guarda el
resultado en `feedback.sugerencia`. Recalcularlo en cada carga sería pagar
muchas veces por una respuesta que no cambia.

Reproduce el mockup exactamente:

| Comentario | Resultado |
|---|---|
| *"Antes de escalar, necesito ver si el +3% de costo se sostiene con un lote más grande…"* | **Sugiere** "Costo por unidad", `{lote: "escala"}` |
| *"Buen ritmo esta semana. Cuando tengas la comparación… me gustaría verla antes de la reunión"* | **No sugiere** |

Que el segundo NO dispare es lo que valida la regla: pedir *ver* algo ya medido
no es pedir una corrida nueva. El mockup tampoco le pone bloque de IA a esa
tarjeta.

Dos casos extra probados: un elogio no sugiere, y un pedido fuera del alcance de
las pruebas existentes tampoco (el nombre de prueba tiene que resolver contra
una real; si el modelo inventa uno, la sugerencia se descarta entera).

### Convertir en ejecución

`aceptarSugerencia()` va en transacción con `FOR UPDATE` sobre el feedback.
Verificado: el doble clic devuelve *"Esta sugerencia ya se resolvió"* y **no
crea una segunda corrida**. Sin eso, cada clic en un botón que tarda generaría
ejecuciones duplicadas.

Las condiciones propuestas se pueden ajustar antes de aceptar: lo del modelo es
un borrador, no una orden.

### Verificado

Privacidad, con tres usuarios reales:

```
QA director    ve 2 (privados: 1)  sin leer: 0   ← autor; lo propio no cuenta
Marisol Peña   ve 2 (privados: 1)  sin leer: 2   ← destinataria
Tomás Reyes    ve 1 (privados: 0)  sin leer: 1   ← el privado NO se filtra
```

Y en la Historia, solo aparece el de equipo.

### Detalles de UI

- El badge de no leídos se calcula en el layout y baja al sidebar; abrir la
  sección lo apaga (`marcarTodoLeido` en `after()`, para no demorar el render).
- Lo no leído se marca con un borde de color, no con negrita: el texto de un
  comentario ya es largo y en bold se lee peor.
- Un privado se distingue de un mensaje al equipo de un vistazo. Si se vieran
  igual, alguien lo responde en voz alta delante de todos.
- Lo que detectó el modelo va **siempre en su propio bloque ámbar**, con "La IA
  detecta que…". Nunca mezclado con lo que escribió la persona.
- La Historia suma el punto **ámbar** del mockup y cita el comentario textual.

---

## Fase 7 — Resúmenes por rol  ✅ **hecha**

Migración `005_resumen.sql` (numerada 004): tablas `visita` y `atencion_revisada`.

### 4 de los 5 medidores son cálculos, no juicio

Leyendo el mockup los cinco medidores parecen lectura del sistema. Solo uno lo
es:

| Medidor | Cómo sale | Clase |
|---|---|---|
| Éxito | criterios cumplidos / evaluables | [C] |
| Ejecución | corridas cerradas / totales | [C] |
| Conocimiento | criterios con datos / evaluables | [C] |
| Documentación | corridas validadas / cerradas | [C] |
| **Hipótesis** | ¿la evidencia la sostiene? | **[IA]** |

"Costo aún abierto" del mockup resulta ser **un criterio sin datos
suficientes** — un conteo, no una opinión. Mandar estos cuatro al modelo sería
pagar y esperar por números que ya están en la base, y perder el determinismo.

El de hipótesis lleva marca `IA` visible en la UI: no puede leerse igual que
"2 de 3 criterios".

Verificado:

```
Éxito          █████████████·······  67%  2 de 3 criterios
Ejecución      ██████████████████··  88%  8 ejecuciones, 1 en curso
Conocimiento   ████████████████████ 100%  Todos los criterios tienen datos
Documentación  ███·················  14%  1 de 7 corridas cerradas validadas
```

### La ventana de "desde tu última revisión"

`visita` guarda **dos** fechas. Con una sola, entrar a la pantalla movería el
corte a ese mismo instante y "qué cambió desde entonces" quedaría siempre
vacío. `anterior_visita` conserva el corte previo, y solo avanza si pasaron más
de 30 minutos — refrescar tres veces no borra la ventana.

Verificado: dos llamadas seguidas devuelven el mismo corte.

### La cola de atención se calcula, la decisión se guarda

Los ítems salen de SQL (desvíos por z-score, campos requeridos vacíos, criterios
sin cumplir). Lo que persiste es solo la **decisión**, con una clave estable
armada de lo que la produjo (`desvio:{registroId}:{campo}`).

Guardar el ítem entero lo duplicaría y la copia envejecería mal: el valor de
referencia de un desvío cambia a medida que entran registros.

**"Pedir a X" crea la tarea y marca el ítem en una transacción.** Separados, si
falla la marca queda la tarea creada y el ítem en la cola — y al segundo intento
hay dos tareas pidiendo lo mismo.

Verificado: marcar como revisado baja la cola de 1 a 0 y persiste con autor.

### La síntesis de dirección

Único punto donde entra un modelo en esta pantalla. Recibe **solo agregados** y
el prompt le prohíbe producir números. Si falla, la pantalla se muestra igual:
los medidores y los contadores no dependen de ella.

Lo que produjo sobre los datos de demo, sin edición:

> **Titular** — "A 180 bar y 12 % de humedad, resistencia 47,2 kgf y secado en
> 9,4 h — pero el costo sube 3,1 % en el piloto (límite: 1 %) y eso no está
> confirmado con lote grande."
>
> **Hipótesis: en duda** — "…la corrida #3 falló, aunque difería en DOS
> condiciones a la vez (160 bar y 12 % de humedad), por lo que no se puede
> atribuir el fallo solo a la humedad."

Tres cosas que salieron bien:

1. **Detectó el confounder solo.** Es el mismo razonamiento que el mockup le
   atribuye a la IA, pero correctamente acotado.
2. **Conectó una nota libre con una salvedad**: "el secadero 2 estuvo fuera de
   servicio media jornada — no se sabe si eso afectó el resultado de 9,4 h".
3. **Dijo "en duda", no "confirmándose"** como el mockup — y tiene razón: el
   criterio de costo no se cumple. El modelo fue más honesto que la maqueta.

### Las tres pantallas, verificadas por HTTP

| Rol | Encabezado | Contenido |
|---|---|---|
| Registrador | "¿Qué hiciste hoy en X?" | CTA aportar · 3 contadores · sus aportes · sus tareas |
| Supervisor | "Desde tu última revisión" | Qué cambió · cola accionable · adjuntos · criterios · tareas |
| Dirección | "En 30 segundos" | Titular · 5 medidores · Bien/Atención · acceso rápido |

El sidebar del Director salió `Resumen | Pruebas | Historia | Feedback |
Reportes` — sin "Aportar" y con "Feedback" a secas, exacto al mockup.

---

## Fase 8 — Reportes  ✅ **hecha**

Migración `005_reportes.sql`.

### Qué significa "borrador"

Decisión del usuario: **regenerable, no editable**. Se genera, se revisa, y se
aprueba o se regenera con otra entrada. Nadie retoca el texto adentro de la app.

El motivo no es ahorrar un editor. Todo el sistema separa lo que escribió una
persona de lo que redactó el modelo. Un texto editado a mano sobre uno generado
es un híbrido donde ya no se sabe qué frase es de quién — y alguien podría
suavizar *"el costo sube 3,1 %"* a *"el costo se mantiene"* con la credibilidad
del sistema puesta encima.

Si hay que matizar, se firma una **nota de aprobación** aparte, atribuida.

**Aprobar es firmar**: el aprobado queda inmutable. ¿Cambios? Se genera otro y
este queda en el historial. Supervisor genera, dirección aprueba.

### El aviso va ANTES de generar

Segunda corrección del usuario, y es la correcta: enterarse *después* de que
tres informes quedaron sin leer deja a alguien mirando un texto que ya no cree,
con la generación pagada.

La pantalla muestra la ventana, sobre qué se apoyaría y **qué quedaría afuera**,
con link para resolver cada cosa:

```
Antes de generar: hay información sin procesar
  7 corridas cerradas sin validar                    [Resolver →]
```

**No se bloquea.** En una planta siempre hay algo en vuelo; trabar la aprobación
empujaría a marcar cosas como revisadas sin revisarlas solo para destrabar el
reporte, que es peor que aprobar sabiendo.

La cobertura **igual viaja dentro del reporte**: el exportado tiene que poder
declarar sus huecos dentro de seis meses.

### La ventana se calcula sola

Arranca donde terminó el último **aprobado**, no el último generado: los
borradores descartados no deberían mover el corte y dejar días que nunca
entraron en ningún reporte firmado. Sin cron ni configuración de periodicidad.

### El reporte sabe si quedó viejo

Se guardan los agregados junto al texto. Un PDF de agosto se ve igual esté
vigente o no; con los totales congelados se puede decir *"se generó sobre 8
ejecuciones, hoy hay 11"*.

### Verificado

Generado sobre los datos de demo. **Confianza: baja** — reflejando las 7
corridas sin validar, que era exactamente la preocupación del usuario.

Extractos sin editar:

> *"A 160 bar la briqueta se abre por el canto (38.4 kgf)… La corrida #3 difería
> en presión (160 vs. 180 bar) y en humedad objetivo (12 %) al mismo tiempo, por
> lo que el efecto no puede atribuirse solo a la humedad."*

> *"Repetir la corrida de resistencia a 160 bar con una sola variable cambiada a
> la vez… para separar los efectos."*

---

## Bug encontrado POR el reporte generado

El modelo objetó nuestra propia clasificación:

> *"El criterio marcado como 'NO CUMPLE' está en realidad abierto: una medición
> parcial no alcanza para concluir incumplimiento."*

Tenía razón — **y el mockup también**: dice *"Costo aún abierto"*, no "no
cumple". `evaluarCriterios` marcaba `false` con una sola medición fallida.
Concluir incumplimiento sobre n=1 puede hacer que se abandone una línea de
trabajo por una corrida parcial.

Se agregó `MIN_MEDICIONES_PARA_FALLAR = 2`, con asimetría deliberada:

| | Mínimo | Por qué |
|---|---|---|
| Para **cumplir** | 1 medición | Que algo se haya logrado una vez prueba que es posible |
| Para **fallar** | 2 mediciones | Que no se haya logrado una vez no prueba que no se pueda |

No cuesta lo mismo equivocarse en cada dirección.

Resultado: ahora coincide con el mockup en las dos cosas a la vez —
**"2 de 3 criterios"** y **"Costo aún abierto"**— que antes se contradecían.

El criterio no desaparece de la cola: cambia de encuadre, de *"No se cumple"* a
*"Falta medir: hace falta al menos una corrida más"*. Que es lo accionable.

---

## Decisión abierta: tema claro vs oscuro

El mockup es **oscuro** con acento verde. La app es **clara**, y no por
descuido: `sesuveca.css:3` lo justifica —*"el operador usa esto desde el celular
en planta, a la luz del día. Un tema oscuro se vuelve ilegible al sol."*

Se mantuvo el tema claro. Cambiarlo es swap de variables CSS, no restructura,
así que la decisión puede tomarse en cualquier momento — pero conviene tomarla
a sabiendas de por qué se eligió claro.

---

## Fase 8b — Export  ✅ **hecha**

PDF con `@react-pdf/renderer` (mismo motor que usa Aria) y texto plano.

### El PDF carga todo lo que necesita para leerse solo

Lo exportado circula por mail y termina impreso en una reunión, fuera de la app
y sin nadie que lo explique. Por eso el documento lleva **siempre**:

- sobre qué se apoya y **qué quedó sin procesar**
- la confianza
- quién firmó y con qué salvedad
- que el cuerpo lo redactó un modelo

La sección de cobertura va aunque no haya huecos: un reporte que solo la muestra
cuando le falta algo enseña a no buscarla.

### Un borrador exportado se ve como borrador

Se puede exportar sin aprobar —a veces hay que mandarlo para que alguien lo mire
antes de firmarlo— pero lo dice en el encabezado, en el pie de cada página y en
el nombre del archivo:

```
BORRADOR-briquetas-12-de-humedad-v1.pdf     ← sin aprobar
briquetas-12-de-humedad-v1.pdf              ← aprobado
```

Un borrador que se ve igual que un aprobado termina circulando como si lo fuera.

### También como texto plano

Mucha gente no adjunta: pega el reporte en el cuerpo de un mail. Sin esa salida
copian del navegador y se pierden la cobertura y la firma — que es justo lo que
evita que el reporte se lea como más sólido de lo que es.

### Bug encontrado probando

**El supervisor podía aprobar sus propios reportes.** La aprobación estaba atada
a `experimento:gestionar`, que el supervisor también tiene, así que la
separación "supervisor genera, dirección firma" no existía en la práctica.

Se separaron dos capacidades nuevas:

| Capacidad | Quién | Qué |
|---|---|---|
| `reporte:generar` | supervisor | Redacta el borrador, no lo firma |
| `reporte:aprobar` | dirección | Firma, no genera |

A la dirección **no** se le dio `reporte:generar` a propósito: si pudiera
redactar y aprobar lo suyo, la separación quedaría a criterio de cada uno.

Verificado por HTTP: director generando → 403; supervisor aprobando → 403;
aprobar dos veces → 409.

### Verificado

PDF real de 2 páginas (`%PDF-1.3`), con cobertura, confianza baja, firma y nota:

```
SOBRE QUÉ SE APOYA
  9 aportes de 2 persona(s), 8 corridas.
  Quedó sin procesar al momento de generarlo:
    - 7 corridas cerradas sin validar
  Confianza baja — …

Aprobado por QA director el 20/8/2026
  "Aprobado con la salvedad de que el dato de costo es preliminar."
```

---

## Fase 9 — Preguntar  ✅ **hecha**

No estaba en el plan ni en el mockup. Salió de una pregunta del usuario
—"¿existe alguna sección de chat con IA?"— que destapó una regresión.

### La regresión

**El agente había quedado inalcanzable.** `Informe.jsx` era su único llamador y
vivía en la sección Reportes; al reemplazar esa página en la Fase 8, el
componente quedó huérfano y con él todo `lib/sesuveca/agent/`: el loop y sus
**8 tools**, incluida `check_success_criteria` agregada en la Fase 1.

No lo detectó el build: código sin usar compila igual.

### Lo que había no era un chat

`Informe.jsx` eran **tres botones fijos** que disparaban una consulta y listo.
Útil, pero sin poder repreguntar — y la primera respuesta casi nunca es la
pregunta real. Esos tres atajos ahora son sugerencias de arranque de la
conversación, así que no se perdió nada.

El backend ya estaba listo: `/api/sesuveca/agent` acepta `mensajes[]` con roles
y tope de 20. Solo faltaba la pantalla.

### Solo supervisor y dirección

Decisión del usuario. El operador ya estaba bloqueado (`informe:ver` no la
tiene), así que no había un agujero abierto — pero se creó **`agente:usar`**
como capacidad propia en vez de reusar `informe:ver`.

El motivo: las tools leen el **digest de conocimiento** —documentos que solo
gestiona el supervisor— y **cruzan los cuatro proyectos**. Si alguna vez se
decide que el operador pueda ver un reporte (razonable), con una capacidad
compartida se le estaría dando también una vía para consultar todo lo demás sin
que nadie lo note.

Hoy las dos dan el mismo conjunto de roles. La separación existe para que puedan
divergir sin abrir un agujero.

### Verificado

Pregunta y repregunta reales, con el historial completo:

> **P:** ¿Por qué falló la ejecución #3 de resistencia?
>
> **R:** "La ejecución #3 **no falló por la humedad: falló por la presión de
> prensado.**" — y arma la tabla comparativa: #3 es la única a 160 bar, y la #4
> con la misma humedad (12 %) pero 180 bar volvió a 47,2 kgf.
>
> **P:** ¿Y entonces qué me falta medir para poder afirmarlo con seguridad?
>
> **R:** Entiende que "afirmarlo" es la conclusión anterior, sin repetir contexto.

Guards: operador → 404 en la página, 403 en la API.

### Markdown, no texto plano

El modelo contesta con tablas y negritas para comparar corridas. Renderizado
como texto plano, una comparativa sale como una hilera de pipes — justo lo
contrario de lo que se pidió. Se usa `react-markdown` + `remark-gfm`, que ya
estaban en el repo, con las tablas envueltas en un contenedor que scrollea solo:
no entran a lo ancho en un celular y sin eso rompen la tarjeta.

### Nav resultante

| Rol | Secciones |
|---|---|
| operador | Resumen · Aportar · Pruebas · Historia · Feedback recibido |
| supervisor | Resumen · Aportar · Pruebas · **Preguntar** · Historia · Feedback recibido · Reportes |
| gestion | Resumen · Pruebas · **Preguntar** · Historia · Feedback · Reportes |

---

## Fase 10 — Conversaciones persistidas  ✅ **hecha**

Migración `006_conversaciones.sql`. Sale de mirar cómo lo resuelve Aria en
"Investigaciones" y copiar lo que sirve.

### Qué se copió de Aria

| | Aria | SESUVECA |
|---|---|---|
| Índice por actividad reciente | `zadd` con `Date.now()` | `actualizada_en DESC` |
| La meta es el **destilado**, no un título | `resumen_sesion`, `nuevos_insights`… | `titulo`, `resumen`, `preguntas_abiertas` |
| Extracción con revisión | `[ARIA_SUGGESTION]` → cola que Kai valida | `propose_learning` → cola que revisa el supervisor |

### Qué NO se copió

**`save_session_memory` de Aria escribe sin revisión.** Es lo único de ese
sistema que rompe la separación que sostuvimos en todas las fases.

Acá se partió en dos según a quién le pertenece lo que se escribe:

| Tool | Qué escribe | ¿Revisión? |
|---|---|---|
| `save_session_memory` | Título y resumen **de la conversación propia** | No — organizar lo tuyo no es conocimiento del negocio |
| `propose_learning` | Un aprendizaje **para el equipo** | **Sí** — cola del supervisor |

### Bug encontrado

**`save_learning` escribía directo al conocimiento** (`addAprendizaje` con
`origen: 'informe'`) — exactamente el patrón que se había descartado. Se renombró
a `propose_learning` y ahora encola. Que un modelo redacte algo convincente
dentro de un chat privado no lo vuelve algo que el equipo deba dar por sabido.

### Privacidad: cada uno ve las suyas

Decisión del usuario. El filtro es por `autor_id` contra la sesión, dentro de
`lib/sesuveca/db/conversaciones.js`, y **es obligatorio en todas las funciones
de lectura** — no un parámetro opcional que se pueda olvidar.

Aria resuelve esto con un `owner` que viaja en el query string, y su propio
código aclara que *"no es un mecanismo de auth real"*: cambiando el parámetro se
leen las conversaciones de otro. Acá no.

El motivo no es secretismo: **las preguntas revelan intención.** *"¿Qué me falta
para cerrar el criterio de costo?"* es neutral; *"¿quién está registrando
menos?"* es sobre personas.

Verificado en las tres direcciones:

```
QA sup   ve 1: "Fallo a 160 bar"
QA dir   ve 1: (la suya)

dir abre la conversación del sup   → null
dir escribe en la del sup          → "La conversación no existe o no es tuya"
```

El 404 no distingue "no existe" de "no es tuya": el id de una conversación
ajena no confirma nada.

### Lo que sí circula

La conversación es privada; **el conocimiento no**. Al proponer un aprendizaje,
sale del chat y entra a una cola que ve cualquiera que revise. Se muestra quién
lo propuso y el título de la conversación de origen —para poder preguntarle— pero
**nunca su contenido**.

Verificado: aprobar escribe con `addAprendizaje({ origen: 'conversación' })` y
queda buscable por `search_knowledge`. Doble aprobación → rechazada.

### Mensajes en tabla, no en array

Aria reescribe el array entero de mensajes en cada turno: con 100 mensajes
reescribe 100 para sumar 1. En Redis no hay alternativa; en Postgres un INSERT
cuesta lo mismo tenga la conversación 3 mensajes o 300.

### Detalles

- La conversación **se crea con la primera pregunta**, no al abrir la pantalla:
  entrar a mirar y salir no deja hilos vacíos en la lista.
- El turno se persiste en `after()`, después de responder: si falla el guardado
  la persona igual ve la respuesta. Perder el historial de un turno es mucho
  menos grave que perder la respuesta que se acaba de pagar.
- Borrar una conversación **no borra** los aprendizajes ya propuestos
  (`ON DELETE SET NULL`): una vez propuesto al equipo dejó de ser de quien lo
  propuso.
- El `contexto` de las tools (quién, qué experimento, qué conversación) lo arma
  el route desde la sesión, **nunca el modelo**: una propuesta no se puede
  firmar a nombre de otro ni colgar de un experimento ajeno.

### El conocimiento no baja al operador — y está bien

Se evaluó darle al operador acceso a los aprendizajes aprobados. **Se descartó**
por decisión del usuario: su trabajo es agregar información del proceso, no
consumir las conclusiones que se sacan de ella.

No hizo falta tocar nada — es lo que el sistema ya hacía
(`documento:gestionar` es de supervisor) y coincide con la arquitectura §5: el
operador entra, registra y sale.

Lo que el operador SÍ ve —Resumen propio, Pruebas, Historia, Feedback dirigido a
él— es actividad del proceso, no el digest de conocimiento. La línea queda donde
estaba.

---

## Prueba funcional completa

Pasada de punta a punta contra el servidor corriendo, con las tres sesiones
reales (registrador, supervisor, dirección). **87 verificaciones, 0 fallas.**

| Bloque | Qué se verificó | Resultado |
|---|---|---|
| Autenticación | Los tres logins + password incorrecta rechazada | 4/4 |
| Secciones por rol | Las 7 secciones × 3 roles, cada una con su código esperado | 21/21 |
| Contenido | Que cada resumen muestre lo suyo y NO lo del otro rol | 10/10 |
| Datos | Pruebas, historia, reportes con contenido real | 6/6 |
| Guards de escritura | 7 intentos que deben dar 403 o pasar | 7/7 |
| Flujo completo | prueba → template → ejecución → aporte → validación | 8/8 |
| Privacidad de chats | Autor sí, tercero no, ni en la lista | 4/4 |
| Chat con IA | Pregunta, repregunta con contexto, persistencia | 5/5 |
| Adjuntos | Extracción, propuesta de valores, no inventar | 6/6 |
| Reportes | Generar, cobertura, PDF, aprobar, doble aprobación | 12/12 |
| Feedback [IA] | Detecta corrida pedida, ignora un elogio, convierte | 4/4 |

Verificaciones que valen la pena nombrar porque son las que sostienen el
diseño:

- El operador recibe **404 en `/preguntar` y `/reportes`**, y **403** en crear
  pruebas, criterios, feedback, ver la cola de adjuntos y usar el agente.
- La dirección recibe **404 en `/aportar`** y **403 al generar un reporte**;
  el supervisor recibe **403 al aprobar el que él mismo generó**.
- `"51,3"` se guardó como `51.3` — la coma decimal del teclado de planta.
- El adjunto propuso la **media (45,7)** y no la probeta 1, y contra otra
  prueba **propuso 0 campos** en vez de inventar.
- El feedback *"necesito ver si el +3 % se sostiene con un lote más grande"*
  disparó sugerencia; *"buen ritmo esta semana"* no.
- El PDF del borrador salió con `BORRADOR-` en el nombre; el aprobado sin él.

---

## Bug encontrado por la prueba

**Borrar una prueba o una ejecución fallaba entero.**

`registro.ejecucion_id` era `ON DELETE SET NULL`. Al borrar una ejecución,
Postgres intentaba anular esa columna en sus aportes, pero el CHECK
`registro_version_con_ejecucion` exige que si hay `template_version` haya
ejecución. El borrado se abortaba con un error de constraint que no dice nada
de la causa.

No lo detectó ninguna prueba anterior porque **la app no expone ningún endpoint
de borrado** — apareció recién al limpiar los datos de la prueba funcional.

`SET NULL` además era la semántica equivocada por otro motivo: un aporte sin
ejecución pero con valores rompe la coherencia de los números.
`resumenExperimento` filtra por `experimento_id` y **lo cuenta**;
`estadisticasPorCampo` entra por el JOIN a ejecución y **no lo cuenta**. Los dos
totales de la misma pantalla dejarían de coincidir sin nada que lo explique.

**Arreglo** (`007_no_huerfanos.sql`): `ON DELETE RESTRICT`. Las mediciones de
planta no se borran — una corrida que no vale se marca `descartada`, estado que
ya existía, y queda el rastro de que se hizo y de por qué no cuenta.

Verificados los tres caminos:

```
borrar ejecución CON aportes   → bloqueada (23503)
borrar ejecución SIN aportes   → funciona
borrar el experimento entero   → funciona (registro cascadea primero)
```

---

## Pendientes de definir (no bloquean la Fase 1)

Del §12 del análisis, quedan abiertos:

- ¿"Aportar" es wizard de 4 pasos o formulario único?
- Las notas libres: ¿textuales [D] o parafraseadas [IA]?
- "Incidencia no planificada": ¿tipo que marca el operador [D] o clasificación [IA]?
- El feed del Registrador: ¿sus aportes o los del equipo?
- Feedback "Privado a X": ¿lo ve el Registrador?
- ¿El reporte se persiste como borrador editable?
- ¿Dónde viven Conocimiento y Tareas en el nuevo shell?
- ¿Se renombran los roles (operador/supervisor/gestion)?
- Storage para adjuntos: ¿Vercel Blob, S3, otro?
