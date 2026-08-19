-- SESUVECA · migración inicial
--
-- Modelo: proyecto → experimento → registro, más tareas y usuarios.
-- Ver docs/sesuveca-decision-persistencia.md §10 y docs/sesuveca-plan-ejecucion.md E1.
--
-- Dos reglas de diseño que explican decisiones raras a primera vista:
--
--   1. `template` es versionado y `registro` guarda con qué versión se cargó.
--      Los campos de un experimento van a cambiar mientras ya hay registros
--      encima (P2/P13) — es el caso esperado, no la excepción.
--
--   2. `proyecto` es la raíz de las FK. Si alguna vez hay que soportar más de
--      una organización, se suma `organizacion_id` acá y es una migración
--      simple en vez de un rediseño.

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
-- Una corrida con un set de variables. Dura semanas o meses.
-- `template_version` apunta a la versión vigente; los registros viejos
-- conservan la suya.

CREATE TABLE experimento (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  proyecto_id      uuid NOT NULL REFERENCES proyecto (id) ON DELETE RESTRICT,
  nombre           text NOT NULL,
  descripcion      text,
  estado           text NOT NULL DEFAULT 'activo'
                   CHECK (estado IN ('activo', 'pausado', 'cerrado')),
  template_version integer NOT NULL DEFAULT 1,
  inicio           timestamptz,
  fin              timestamptz,
  creado_en        timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX experimento_proyecto_idx ON experimento (proyecto_id, estado);

-- ── Template ───────────────────────────────────────────────────────────────
-- Qué campos se le piden al operador, por versión.
--
-- `campos` es JSONB y no columnas porque las variables reales todavía no están
-- definidas (P13) y van a cambiar. Forma esperada:
--   [{ "id": "temp", "label": "Temperatura", "tipo": "numero", "unidad": "°C" }]
--
-- El tipado fuerte (unidad, rango válido, validación) es BL-03 — entra cuando
-- lleguen las variables de Briquetas.

CREATE TABLE template (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  experimento_id uuid NOT NULL REFERENCES experimento (id) ON DELETE CASCADE,
  version        integer NOT NULL,
  campos         jsonb NOT NULL DEFAULT '[]'::jsonb,
  creado_por     uuid REFERENCES usuario (id) ON DELETE SET NULL,
  creado_en      timestamptz NOT NULL DEFAULT now(),

  UNIQUE (experimento_id, version)
);

-- ── Registro ───────────────────────────────────────────────────────────────
-- El dato que carga el operador. Sin límite de frecuencia (RF-05): puede haber
-- varios por día y por persona.
--
-- `nota` y `adjuntos` van aparte de `valores` a propósito: P11 dice que hoy
-- mandan información desordenada por vías distintas, así que la captura tiene
-- que aceptar texto libre, voz y foto aunque no haya ningún campo estructurado
-- que llenar. El operador nunca queda bloqueado.

CREATE TABLE registro (
  id               uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  experimento_id   uuid NOT NULL REFERENCES experimento (id) ON DELETE CASCADE,
  operador_id      uuid NOT NULL REFERENCES usuario (id) ON DELETE RESTRICT,
  template_version integer NOT NULL,
  valores          jsonb NOT NULL DEFAULT '{}'::jsonb,
  nota             text,
  adjuntos         jsonb NOT NULL DEFAULT '[]'::jsonb,
  registrado_en    timestamptz NOT NULL DEFAULT now()
);

-- El índice crítico: toda consulta de informe filtra por experimento y rango
-- de fechas (RF-09 a RF-12).
CREATE INDEX registro_experimento_fecha_idx
  ON registro (experimento_id, registrado_en DESC);

CREATE INDEX registro_operador_idx ON registro (operador_id, registrado_en DESC);

-- Permite filtrar por valor de campo sin cargar todo — lo que Redis no podía.
CREATE INDEX registro_valores_gin_idx ON registro USING gin (valores);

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
