-- SESUVECA · migración inicial
--
-- Modelo: proyecto → experimento → prueba → ejecución → registro, más criterios
-- de éxito, tareas y usuarios.
-- Ver docs/sesuveca-arquitectura-unificada.md y docs/sesuveca-plan-rediseno.md.
--
-- Tres reglas de diseño que explican decisiones raras a primera vista:
--
--   1. `template` es versionado y `registro` guarda con qué versión se cargó.
--      Los campos de una prueba van a cambiar mientras ya hay registros encima
--      (P2/P13) — es el caso esperado, no la excepción.
--
--   2. `proyecto` es la raíz de las FK. Si alguna vez hay que soportar más de
--      una organización, se suma `organizacion_id` acá y es una migración
--      simple en vez de un rediseño.
--
--   3. La captura nunca bloquea (P11). Por eso `registro.ejecucion_id` es
--      NULL-able: una incidencia de planta —"el secadero 2 se cayó"— no
--      pertenece a ninguna ejecución y tiene que poder cargarse igual.

-- Todo vive en el schema `sesuveca`, no en `public`: la base es compartida con
-- el sistema de balanza y logística de la empresa, que ya ocupa public con sus
-- propias tablas. Aislar por schema evita choques de nombre (ellos tienen
-- `users`, acá hay `usuario`) y deja explícito qué pertenece a esta app.
--
-- El SET LOCAL vale solo dentro de la transacción de esta migración, así que
-- los CREATE de abajo caen en el schema correcto sin tener que calificar cada
-- uno. En runtime el search_path lo fija lib/sesuveca/db/client.js como
-- parámetro de arranque de la conexión.
CREATE SCHEMA IF NOT EXISTS sesuveca;
SET LOCAL search_path TO sesuveca;

CREATE EXTENSION IF NOT EXISTS pgcrypto;

-- ── Usuarios ───────────────────────────────────────────────────────────────
-- Dos clases conviven en la misma tabla (ver arquitectura §8):
--   · operador  → sin contraseña. Entra con código + nombre, se le persiste
--                 el id en el cliente. No necesita cuenta corporativa (RF-01)
--                 pero queda identificado en cada registro (RF-04).
--   · supervisor / gestion → login propio con contraseña (D3).

CREATE TABLE usuario (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre        text NOT NULL,
  email         text UNIQUE,
  rol           text NOT NULL CHECK (rol IN ('operador', 'supervisor', 'gestion')),
  password_hash text,
  activo        boolean NOT NULL DEFAULT true,
  creado_en     timestamptz NOT NULL DEFAULT now(),

  -- Un operador no tiene contraseña; supervisor y gestión sí la necesitan.
  CONSTRAINT usuario_credenciales_por_rol CHECK (
    (rol = 'operador'  AND password_hash IS NULL)
    OR (rol <> 'operador' AND password_hash IS NOT NULL AND email IS NOT NULL)
  )
);

CREATE INDEX usuario_rol_idx ON usuario (rol) WHERE activo;

-- ── Proyecto ───────────────────────────────────────────────────────────────
-- Los 4 del transcript: Briquetas, Flotación del carbón, Secador con cubier,
-- Cribado de ultrafinos.

CREATE TABLE proyecto (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  nombre      text NOT NULL,
  descripcion text,
  estado      text NOT NULL DEFAULT 'activo'
              CHECK (estado IN ('activo', 'pausado', 'cerrado')),
  creado_en   timestamptz NOT NULL DEFAULT now()
);

-- ── Experimento ────────────────────────────────────────────────────────────
-- El espacio de trabajo: todo lo que la UI muestra cuelga de acá. Dura semanas
-- o meses y agrupa varias pruebas.
--
-- `hipotesis` es prosa a propósito. Lo que se quiere probar rara vez entra en
-- {campo, operador, umbral} —"bajando la humedad al 12% se mantiene la
-- resistencia" relaciona dos variables— así que se guarda como texto y la
-- interpretación queda del lado del modelo. Los criterios de éxito, en cambio,
-- sí se estructuran: ver `criterio_exito`.

CREATE TABLE experimento (
  id          uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  proyecto_id uuid NOT NULL REFERENCES proyecto (id) ON DELETE RESTRICT,
  nombre      text NOT NULL,
  descripcion text,
  hipotesis   text,
  estado      text NOT NULL DEFAULT 'activo'
              CHECK (estado IN ('activo', 'pausado', 'cerrado')),
  inicio      timestamptz,
  fin         timestamptz,
  creado_en   timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX experimento_proyecto_idx ON experimento (proyecto_id, estado);

-- ── Criterio de éxito ──────────────────────────────────────────────────────
-- "2 de 3 criterios" tiene que ser un cálculo, no una opinión del modelo.
--
-- Por eso el criterio se guarda evaluable: `campo` apunta a un campo numérico
-- del template de una prueba, y {operador, umbral} definen cuándo se cumple.
-- Con eso la evaluación es SQL puro, determinística y testeable.
--
-- Los tres campos de evaluación son NULL-ables porque hay criterios que no se
-- reducen a un número ("el proceso tiene que ser replicable por el turno
-- noche"). Esos se muestran, se cuentan como no evaluados y no se inventan:
-- el prompt tiene prohibido comparar contra objetivos que nadie definió.

CREATE TABLE criterio_exito (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  experimento_id uuid NOT NULL REFERENCES experimento (id) ON DELETE CASCADE,
  -- Contra qué prueba se evalúa. NULL = criterio no ligado a una prueba puntual.
  prueba_id      uuid,
  descripcion    text NOT NULL,
  campo          text,
  operador       text CHECK (operador IN ('>=', '<=', '>', '<', '=', 'entre')),
  umbral         numeric,
  umbral_max     numeric,
  orden          integer NOT NULL DEFAULT 0,
  creado_en      timestamptz NOT NULL DEFAULT now(),

  -- O el criterio es evaluable entero, o no lo es. Un criterio con `campo` pero
  -- sin `umbral` no se puede calcular y ensuciaría el conteo de cumplidos.
  CONSTRAINT criterio_evaluable_completo CHECK (
    (campo IS NULL AND operador IS NULL AND umbral IS NULL)
    OR (campo IS NOT NULL AND operador IS NOT NULL AND umbral IS NOT NULL)
  ),
  -- 'entre' necesita el segundo extremo; el resto no lo usa.
  CONSTRAINT criterio_entre_tiene_max CHECK (
    (operador = 'entre' AND umbral_max IS NOT NULL)
    OR (operador IS DISTINCT FROM 'entre' AND umbral_max IS NULL)
  )
);

CREATE INDEX criterio_experimento_idx ON criterio_exito (experimento_id, orden);

-- ── Prueba ─────────────────────────────────────────────────────────────────
-- Un formato repetible dentro del experimento: "Resistencia a compresión",
-- "Tiempo de secado", "Costo por unidad".
--
-- El template cuelga de acá y no del experimento porque cada prueba mide cosas
-- distintas —kgf, horas, % de costo— y no entran en un único set de campos.
-- `template_version` apunta a la versión vigente; los registros viejos
-- conservan la suya.

CREATE TABLE prueba (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  experimento_id   uuid NOT NULL REFERENCES experimento (id) ON DELETE CASCADE,
  nombre           text NOT NULL,
  descripcion      text,
  orden            integer NOT NULL DEFAULT 0,
  template_version integer NOT NULL DEFAULT 1,
  estado           text NOT NULL DEFAULT 'activa'
                   CHECK (estado IN ('activa', 'pausada', 'cerrada')),
  creado_en        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX prueba_experimento_idx ON prueba (experimento_id, orden);

-- La FK de criterio_exito → prueba se agrega acá porque `prueba` se define
-- después: un criterio referencia una prueba, y una prueba pertenece a un
-- experimento, así que el orden de creación no permite declararla inline.
ALTER TABLE criterio_exito
  ADD CONSTRAINT criterio_prueba_fk
  FOREIGN KEY (prueba_id) REFERENCES prueba (id) ON DELETE SET NULL;

-- ── Template ───────────────────────────────────────────────────────────────
-- Qué campos se le piden al operador para esa prueba, por versión.
--
-- `campos` es JSONB y no columnas porque las variables reales todavía no están
-- definidas (P13) y van a cambiar. Forma esperada:
--   [{ "id": "temp", "label": "Temperatura", "tipo": "numero", "unidad": "°C" }]

CREATE TABLE template (
  id         uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prueba_id  uuid NOT NULL REFERENCES prueba (id) ON DELETE CASCADE,
  version    integer NOT NULL,
  campos     jsonb NOT NULL DEFAULT '[]'::jsonb,
  creado_por uuid REFERENCES usuario (id) ON DELETE SET NULL,
  creado_en  timestamptz NOT NULL DEFAULT now(),

  UNIQUE (prueba_id, version)
);

-- ── Ejecución ──────────────────────────────────────────────────────────────
-- Una corrida concreta de una prueba, con sus condiciones: la #3 a 160 bar y la
-- #4 a 180 bar son dos ejecuciones de la misma prueba.
--
-- `numero` es visible y estable —se referencia como "ejecución #3" en toda la
-- app— así que es un correlativo por prueba y no el uuid.
--
-- `condiciones` va en JSONB por lo mismo que `template.campos`: qué se varía
-- entre corridas cambia con el proceso y no está definido de antemano.
--
-- La validación del supervisor vive acá y no en una tabla aparte porque es 1:1
-- con la ejecución: quién la revisó, cuándo, y qué concluyó. Esa nota es dato
-- ingresado, no texto generado — la escribe una persona que conoce el proceso.

CREATE TABLE ejecucion (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  prueba_id       uuid NOT NULL REFERENCES prueba (id) ON DELETE CASCADE,
  numero          integer NOT NULL,
  condiciones     jsonb NOT NULL DEFAULT '{}'::jsonb,
  estado          text NOT NULL DEFAULT 'en_curso'
                  CHECK (estado IN ('en_curso', 'parcial', 'completa', 'descartada')),
  resumen         text,
  validada_por    uuid REFERENCES usuario (id) ON DELETE SET NULL,
  validada_en     timestamptz,
  validacion_nota text,
  iniciada_en     timestamptz NOT NULL DEFAULT now(),
  cerrada_en      timestamptz,

  UNIQUE (prueba_id, numero)
);

CREATE INDEX ejecucion_prueba_idx ON ejecucion (prueba_id, numero DESC);

-- ── Registro (aporte) ──────────────────────────────────────────────────────
-- El dato que carga el operador. Sin límite de frecuencia (RF-05): puede haber
-- varios por día y por persona.
--
-- `experimento_id` se mantiene además de `ejecucion_id` a propósito: todo aporte
-- pertenece al experimento aunque no cuelgue de ninguna ejecución, y es la
-- columna por la que filtran todos los agregados.
--
-- `nota` y `adjuntos` van aparte de `valores` por P11: hoy mandan información
-- desordenada por vías distintas, así que la captura acepta texto libre y foto
-- aunque no haya ningún campo estructurado que llenar.

CREATE TABLE registro (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  experimento_id   uuid NOT NULL REFERENCES experimento (id) ON DELETE CASCADE,
  -- NULL cuando el aporte no corresponde a una corrida: una incidencia, una
  -- observación suelta. La captura nunca bloquea (regla 3).
  ejecucion_id     uuid REFERENCES ejecucion (id) ON DELETE SET NULL,
  operador_id      uuid NOT NULL REFERENCES usuario (id) ON DELETE RESTRICT,
  -- Solo tiene sentido junto a una ejecución: sin prueba no hay template.
  template_version integer,
  tipo             text CHECK (tipo IN ('actividad', 'resultado', 'bloqueo')),
  valores          jsonb NOT NULL DEFAULT '{}'::jsonb,
  nota             text,
  registrado_en    timestamptz NOT NULL DEFAULT now(),

  CONSTRAINT registro_version_con_ejecucion CHECK (
    ejecucion_id IS NOT NULL OR template_version IS NULL
  )
);

-- El índice crítico: toda consulta de informe filtra por experimento y rango
-- de fechas (RF-09 a RF-12).
CREATE INDEX registro_experimento_fecha_idx
  ON registro (experimento_id, registrado_en DESC);

CREATE INDEX registro_ejecucion_idx ON registro (ejecucion_id, registrado_en DESC);

CREATE INDEX registro_operador_idx ON registro (operador_id, registrado_en DESC);

-- Permite filtrar por valor de campo sin cargar todo — lo que Redis no podía.
CREATE INDEX registro_valores_gin_idx ON registro USING gin (valores);

-- ── Adjunto ────────────────────────────────────────────────────────────────
-- Un archivo que el operador subió junto a un aporte.
--
-- NO se guarda el binario. El archivo se procesa al subirlo —Haiku lee el PDF,
-- mammoth el DOCX, XLSX las planillas— y lo que queda es el TEXTO. El objetivo
-- del adjunto es que la información entre al sistema, no tener un depósito de
-- archivos para mirar después.
--
-- De ahí que no haga falta ningún blob storage: nunca hay un binario que
-- almacenar. Lo que sí se conserva es la referencia de QUÉ archivo se procesó
-- (nombre, tipo, tamaño, cuándo), para poder rastrear de dónde salió un dato.
--
-- Es tabla aparte y no un JSONB en `registro` porque cada adjunto tiene ciclo
-- de vida propio: el supervisor revisa uno y lo suma al conocimiento o lo
-- descarta, sin tocar los demás. Dentro de un array, cambiar el estado de uno
-- obliga a reescribir el array entero y dos revisiones simultáneas se pisan.

CREATE TABLE adjunto (
  id            uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  registro_id   uuid NOT NULL REFERENCES registro (id) ON DELETE CASCADE,
  nombre        text NOT NULL,
  mime          text,
  bytes         integer,
  -- El texto extraído. Es la evidencia de dónde salieron los valores del
  -- registro: sin esto, si mañana alguien discute un número no hay contra qué
  -- chequearlo.
  texto         text,
  -- Cuando el modelo llega al tope de tokens corta la transcripción a mitad de
  -- camino. Un informe leído por la mitad se ve idéntico a uno completo, así
  -- que si no se marca, nadie se entera de que falta la otra mitad.
  truncado      boolean NOT NULL DEFAULT false,
  -- El conocimiento del negocio lo decide una persona, no la carga de un
  -- archivo: nada entra al digest automáticamente. El supervisor revisa y
  -- promueve lo que vale.
  estado        text NOT NULL DEFAULT 'pendiente'
                CHECK (estado IN ('pendiente', 'sumado', 'descartado')),
  revisado_por  uuid REFERENCES usuario (id) ON DELETE SET NULL,
  revisado_en   timestamptz,
  creado_en     timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX adjunto_registro_idx ON adjunto (registro_id);

-- La cola de revisión del supervisor: los pendientes, más viejo primero.
CREATE INDEX adjunto_pendientes_idx ON adjunto (creado_en)
  WHERE estado = 'pendiente';

-- ── Tarea ──────────────────────────────────────────────────────────────────
-- El supervisor asigna, el operador ve y completa (RF-03).
-- Sin sprints ni story points: no aplica a una corrida de planta.

CREATE TABLE tarea (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  experimento_id uuid NOT NULL REFERENCES experimento (id) ON DELETE CASCADE,
  asignado_a     uuid REFERENCES usuario (id) ON DELETE SET NULL,
  creada_por     uuid REFERENCES usuario (id) ON DELETE SET NULL,
  descripcion    text NOT NULL,
  estado         text NOT NULL DEFAULT 'pendiente'
                 CHECK (estado IN ('pendiente', 'en_curso', 'hecha', 'cancelada')),
  vence_en       timestamptz,
  creada_en      timestamptz NOT NULL DEFAULT now(),
  completada_en  timestamptz
);

CREATE INDEX tarea_asignado_idx ON tarea (asignado_a, estado);
CREATE INDEX tarea_experimento_idx ON tarea (experimento_id, estado);
