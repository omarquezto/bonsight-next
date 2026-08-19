# SESUVECA — Plan de ejecución

**Base**: [requerimientos](sesuveca-requerimientos.md) · [decisión de persistencia](sesuveca-decision-persistencia.md) · [arquitectura](sesuveca-arquitectura-unificada.md)
**Fecha**: 19/08/2026.
**Estado**: propuesta, pendiente de aprobación.

---

## 1. Principio de secuencia

**Requerimientos primero, simplificación después.** Se construye lo nuevo sin refactorizar lo existente.

Con una distinción que ordena todo el plan:

> **Agregar limpio ≠ refactorizar después.**
>
> Dos cosas no se pueden retrofitear barato una vez que hay datos cargados: **la capa de Postgres** y **el sistema de usuarios**. Van primero y bien hechas.
> Todo lo demás se puede mejorar sobre la marcha.

Por qué no simplificar antes:

1. La unificación no tiene valor para el usuario de SESUVECA — el operador nunca ve Kai ni Aria, ve la pantalla de registro
2. Refactorizar antes de tener software funcionando es simplificar una arquitectura cuyos requisitos nuevos todavía no se validaron
3. En un branch, un refactor grande diverge de `main` de inmediato y el costo de port compone
4. Construir las features enseña cuál es la forma unificada correcta — después se diseña con evidencia

---

## 2. Etapas

Ocho etapas. Las estimaciones son de desarrollo, sin contar revisión con el cliente.

### E0 · Preparación — 0,5 día

- Branch `sesuveca` desde `main`
- Alta del tenant `sesuveca` con el admin existente (D1 — sin tocar el schema de tenants)
- Provisión de Postgres (Neon o Supabase) + endpoint de pooler
- Env vars nuevas en Vercel: `DATABASE_URL`, `DATABASE_URL_UNPOOLED`
- Estructura de carpetas `app/sesuveca/`, `lib/sesuveca/`

**Verificación**: la app levanta, `/sesuveca` responde, hay conexión a Postgres desde una route de prueba.

---

### E1 · Capa de datos — 2,5 a 3 días · 🔒 no retrofiteable

Schema inicial (§10 de decisión de persistencia):

```sql
proyecto      (id, nombre, descripcion, estado, creado_en)
experimento   (id, proyecto_id, nombre, estado, template_version, inicio, fin)
template      (id, experimento_id, version, campos_jsonb, creado_en)
registro      (id, experimento_id, operador_id, template_version,
               valores_jsonb, registrado_en, nota, adjuntos_jsonb)
tarea         (id, experimento_id, asignado_a, descripcion, estado,
               creada_por, creada_en, vence_en)
usuario       (id, nombre, email, rol, password_hash, creado_en)
```

- Migraciones versionadas (elegir herramienta: `node-pg-migrate` o SQL plano con control de versión)
- Cliente Postgres con pooling correcto para serverless
- Índices: `registro(experimento_id, registrado_en)` es el crítico
- Seed con los 4 proyectos reales

**Regla 1** de arquitectura: `registro` guarda `template_version` para saber con qué forma se cargó.
**Regla 4**: `proyecto` es raíz de las FK.

**Verificación**: migraciones corren limpias desde cero; insert y select de un registro de prueba; el pooler aguanta 20 requests concurrentes sin agotar conexiones.

---

### E2 · Usuarios y roles — 3 a 4 días · 🔒 no retrofiteable

D3: login propio. Dos niveles (§8 de arquitectura):

- **Operadores**: código de acceso + nombre → `operadorId` persistente. Sin contraseña
- **Supervisores y gestión**: email + contraseña

> **Seguridad — no improvisar.** Login propio implica custodia propia de credenciales. Requisitos mínimos, no negociables:
> - Hash con **bcrypt o argon2**, nunca sha256 ni MD5
> - Cookie de sesión `httpOnly`, `secure`, `sameSite: lax`
> - Rate limiting en el endpoint de login
> - La contraseña nunca se loguea ni se devuelve en una respuesta
>
> El patrón actual del repo (sha256 de un código en cookie) sirve para un código compartido de acceso, **no** para contraseñas de usuario. No copiarlo para esto.

- Middleware de autorización por rol
- Pantalla de alta de usuarios en el admin

**Verificación**: los tres roles entran y ven lo que corresponde; un operador no puede alcanzar rutas de supervisor ni por URL directa; las sesiones sobreviven un redeploy.

---

### E3 · Captura del operador — 4 a 5 días · ▶ el P0 real

RF-01 a RF-08. Condicionado por P11: tolerante, no rígida (§6 de arquitectura).

- Pantalla de registro sin navegación — patrón `/kai/activity/[code]`
- Formulario desde `template`, con **campos placeholder** (P9/P13): nota libre + N campos genéricos etiquetables
- **Base siempre disponible**: texto libre, voz (Whisper — reusar la route existente), foto (reusar compresión canvas de `KaiClientChat`)
- Múltiples registros por día sin restricción (RF-05)
- Autor y timestamp automáticos (RF-04)
- Lista de tareas asignadas al operador

**Verificación end-to-end**: un operador entra con código desde el celular, se identifica, ve su tarea, registra por voz con foto, y el registro aparece en Postgres con autor y hora correctos. Dos operadores registrando a la vez no se pisan.

---

### E4 · Editor de template — 1,5 a 2 días

Consecuencia directa de P9/P13: los campos van a cambiar.

- El supervisor edita los campos del experimento sin redeploy
- Cada cambio genera una **versión nueva**; los registros viejos conservan la suya
- Vista de lectura que tolera registros de versiones distintas

**Verificación**: cambiar el template con registros ya cargados no rompe la vista ni pierde datos; los registros viejos se siguen leyendo con sus campos originales.

---

### E5 · Informes y agente — 4 a 5 días

RF-09 a RF-13. Es el entregable que reemplaza al informe de 15 días (P8).

- Loop agéntico partiendo del de Aria, con el set de tools de §7 de arquitectura
- `query_experiment_records` devolviendo **agregados**, no filas crudas (patrón `runActivityResultsQuery`)
- `present_report` con estructura **placeholder** (P10/P14)
- Vista en tiempo real para gestión (RF-09)
- Export PDF reusando `lib/aria/generators/`

**Regla 2**: el informe se genera al vuelo sobre los datos. Nada de su estructura se persiste.

**Verificación**: con datos reales cargados en E3, el informe se genera en menos de 30 s y no requiere esperar 15 días. La gestión ve el estado sin pedirle nada a nadie.

---

### E6 · Tareas — 2 días

RF-03. Capa propia sobre Postgres, sin sprint board ni Notion (§3 de decisión de persistencia).

- El supervisor crea y asigna tareas a operadores
- Estados simples: pendiente / en curso / hecha
- Vinculadas al experimento
- `query_tasks` como tool del agente

**Verificación**: supervisor asigna, el operador la ve en su pantalla, la completa, el supervisor ve el cambio.

---

### E7 · Conocimiento — 3 a 4 días

RF-14 a RF-17.

- Ingesta de documentos reusando `knowledgeSources` + `fileExtract` (informes de Briquetas, libro de Petete)
- Learnings con dedup Levenshtein — importado sin cambios
- Transversales con el eje cambiado a **proyecto** (RF-16)
- Búsqueda sobre el histórico (RF-17)

**Verificación**: se sube un informe de Briquetas, se procesa, y el asistente lo cita al responder una pregunta sobre el proyecto.

---

### E8 · Anomalías — 2 a 3 días

RF-12. Va último porque depende de que haya histórico cargado.

- Comparación contra la ventana histórica en SQL (`AVG`, `STDDEV`)
- `present_anomalies` en el agente
- Señalización en la vista de registros

**Verificación**: se carga un registro con un valor fuera de rango y el sistema lo marca sin que nadie lo pida.

---

## 3. Resumen

| Etapa | Días | Bloquea a | Crítica |
|---|---|---|---|
| E0 · Preparación | 0,5 | todas | |
| E1 · Datos | 2,5–3 | E2…E8 | 🔒 no retrofiteable |
| E2 · Usuarios | 3–4 | E3, E6 | 🔒 no retrofiteable |
| E3 · Captura | 4–5 | E4, E5, E8 | ▶ el P0 real |
| E4 · Template | 1,5–2 | | |
| E5 · Informes | 4–5 | E8 | ▶ reemplaza el informe de 15 días |
| E6 · Tareas | 2 | | |
| E7 · Conocimiento | 3–4 | | |
| E8 · Anomalías | 2–3 | | |
| **Total** | **23–28 días** | | |

Ruta crítica: **E0 → E1 → E2 → E3 → E5**. E6 y E7 pueden ir en paralelo si hay más de una persona.

### Primer hito demostrable

**E0 + E1 + E2 + E3 ≈ 10–12,5 días.** Ahí ya hay algo que se le puede mostrar a Percy: operadores registrando datos de Briquetas desde el celular, con autor y hora, visible en tiempo real. Es el corazón de lo que pidió en la reunión.

**E5 cierra la promesa**: el informe que reemplaza al de 15 días. ≈ 15–17,5 días acumulados.

---

## 4. Qué queda fuera

| | Por qué |
|---|---|
| Modo offline (BL-01) | P3 — no es necesario por ahora |
| Turnos de operador (BL-02) | P5 |
| Campos tipados con unidad y rango (BL-03) | P13 — entra cuando lleguen las variables reales |
| Captura de reuniones (BL-04) | No está en el transcript |
| Anonimización de empresas (RF-19) | P1 resolvió que el stack cumple. Se evalúa si el cliente endurece el requisito |
| Refactor de `bonsight-next` | §4 de arquitectura — se evalúa después, con evidencia |

---

## 5. Riesgos

| Riesgo | Impacto | Mitigación |
|---|---|---|
| **Adopción de los operadores.** P11: hoy mandan info desordenada; no hay hábito que transferir | Alto — sin registros no hay producto | Captura tolerante (§6 arquitectura). Validar E3 con operadores reales **antes** de construir E5 |
| **P13 llega tarde o muy distinta** | Medio | Template versionado desde E1. Es el escenario previsto |
| **P14 revela un informe muy distinto al placeholder** | Medio | Regla 2: informe como vista generada. Ajuste de horas, no migración |
| **Pooling de Postgres en serverless mal configurado** | Medio | Se prueba en E1 con carga concurrente, no al final |
| **Login propio (D3) con fallo de seguridad** | Alto | Requisitos mínimos explícitos en E2. Considerar una revisión de seguridad antes de producción |

---

## 6. Antes de arrancar

1. **Aprobar** la recomendación de persistencia (híbrido) y esta secuencia
2. **Pedirle a Percy**: informes de Briquetas (P13) y un ejemplar del informe de 15 días (P14). No bloquean el arranque, pero cuanto antes lleguen, menos placeholder hay que rehacer
3. **Confirmar la reunión con los supervisores de la Binorte** — sirve para validar E3 con quienes van a usarlo
4. **Definir quién ejecuta** — el total de 23–28 días asume una persona; con dos, E6 y E7 salen del camino crítico
