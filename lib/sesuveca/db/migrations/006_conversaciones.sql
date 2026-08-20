-- Conversaciones con el asistente.
--
-- VISIBILIDAD: cada uno ve las suyas. El filtro es por `autor_id` en las
-- consultas de lib/sesuveca/db/conversaciones.js, contra el usuario de la
-- sesión — no un parámetro de la URL.
--
-- (Aria resuelve esto con un `owner` que viaja en el query string y su propio
-- código aclara que "no es un mecanismo de auth real": cambiando el parámetro
-- se ven las conversaciones de otro. Acá no.)
--
-- El motivo de que sean privadas no es secretismo: las preguntas revelan
-- intención. "¿Qué me falta para cerrar el criterio de costo?" es neutral;
-- "¿quién está registrando menos?" es sobre personas, y quien la hace
-- probablemente no quiere que lo vean explorando.
--
-- Lo que sí circula es el CONOCIMIENTO, no la conversación: se destila, se
-- revisa y recién ahí pasa a ser del experimento.

SET LOCAL search_path TO sesuveca;

CREATE TABLE conversacion (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  experimento_id uuid NOT NULL REFERENCES experimento (id) ON DELETE CASCADE,
  autor_id       uuid NOT NULL REFERENCES usuario (id) ON DELETE CASCADE,

  -- Lo escribe el modelo al destilar. Organizar la propia conversación no
  -- necesita aprobación de nadie: no es conocimiento del negocio todavía.
  titulo         text,
  resumen        text,
  preguntas_abiertas jsonb NOT NULL DEFAULT '[]'::jsonb,
  sugerencia_proxima text,
  destilado_en   timestamptz,

  creada_en      timestamptz NOT NULL DEFAULT now(),
  -- Se toca con cada mensaje: la lista se ordena por actividad reciente, que es
  -- lo que hace que la conversación viva quede arriba sin tener que buscarla.
  actualizada_en timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX conversacion_autor_idx
  ON conversacion (autor_id, experimento_id, actualizada_en DESC);

-- ── Mensajes ───────────────────────────────────────────────────────────────
-- Tabla propia y no un array JSONB en `conversacion`.
--
-- Un array obliga a reescribir el historial entero para agregar un mensaje: con
-- 100 mensajes se reescriben 100 para sumar 1. Así lo hace Aria en Redis, donde
-- no hay otra opción; acá un INSERT cuesta lo mismo tenga la conversación 3
-- mensajes o 300.

CREATE TABLE conversacion_mensaje (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversacion_id uuid NOT NULL REFERENCES conversacion (id) ON DELETE CASCADE,
  rol             text NOT NULL CHECK (rol IN ('user', 'assistant')),
  contenido       text NOT NULL DEFAULT '',
  -- El informe estructurado de `present_report`, cuando la respuesta lo trajo.
  informe         jsonb,
  creado_en       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX conversacion_mensaje_idx
  ON conversacion_mensaje (conversacion_id, creado_en);

-- ── Aprendizajes propuestos ────────────────────────────────────────────────
-- Lo que sale de una conversación y podría valer para todo el equipo.
--
-- NO entra solo al conocimiento. Mismo criterio que los adjuntos: se propone,
-- queda pendiente, y una persona decide. Que un modelo haya redactado algo
-- convincente en un chat privado no lo convierte en conocimiento del negocio.
--
-- Al aprobarlo se escribe con `addAprendizaje` (Redis), que es donde ya viven
-- los aprendizajes y donde el asistente los busca con `search_knowledge`.

CREATE TABLE aprendizaje_propuesto (
  id              uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  experimento_id  uuid NOT NULL REFERENCES experimento (id) ON DELETE CASCADE,
  conversacion_id uuid REFERENCES conversacion (id) ON DELETE SET NULL,
  -- Quién tuvo la conversación de la que salió.
  propuesto_por   uuid REFERENCES usuario (id) ON DELETE SET NULL,

  contenido       text NOT NULL,
  impacto         text NOT NULL DEFAULT 'medio'
                  CHECK (impacto IN ('alto', 'medio', 'bajo')),

  estado          text NOT NULL DEFAULT 'pendiente'
                  CHECK (estado IN ('pendiente', 'sumado', 'descartado')),
  revisado_por    uuid REFERENCES usuario (id) ON DELETE SET NULL,
  revisado_en     timestamptz,

  creado_en       timestamptz NOT NULL DEFAULT now()
);

CREATE INDEX aprendizaje_propuesto_pendientes_idx
  ON aprendizaje_propuesto (experimento_id, creado_en)
  WHERE estado = 'pendiente';
