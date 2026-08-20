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

## Fase 6 — Feedback  ⬅ **siguiente**

- Tablas `feedback` + `feedback_lectura` (badge de no leídos)
- Alcance (equipo / privado) y ancla (prueba / experimento general)
- [IA]: detectar cuándo un feedback puede volverse ejecución

---

## Fase 7 — Resúmenes por rol

- `visita` (última revisión por usuario+experimento) [D]
- Contadores [C] de las tres vistas
- Cola "necesita tu atención" con estado persistido (revisado/ignorado/pedido)
- "Pedir a X" → reusa `tarea`, que ya existe
- Evaluación de criterios [C] → "2 de 3 criterios"
- [IA]: narrativa del Director, bullets bien/mal, medidores de juicio

---

## Fase 8 — Reportes

- Ventana periódica + contadores de material [C]
- Borrador persistido, con origen [IA] marcado
- Reusar el render de `Informe.jsx` (métricas, hallazgos, confianza, base)

---

## Decisión abierta: tema claro vs oscuro

El mockup es **oscuro** con acento verde. La app es **clara**, y no por
descuido: `sesuveca.css:3` lo justifica —*"el operador usa esto desde el celular
en planta, a la luz del día. Un tema oscuro se vuelve ilegible al sol."*

Se mantuvo el tema claro. Cambiarlo es swap de variables CSS, no restructura,
así que la decisión puede tomarse en cualquier momento — pero conviene tomarla
a sabiendas de por qué se eligió claro.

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
