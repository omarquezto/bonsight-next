-- Feedback sobre el experimento.
--
-- Lo que la dirección comparte: un comentario anclado a una prueba o al
-- experimento en general, dirigido a todo el equipo o a una sola persona.
--
-- ALCANCE Y PRIVACIDAD
--
-- El mockup muestra un feedback marcado "Privado a Daniela" dentro de la vista
-- de un registrador. Eso no se implementó así: un mensaje privado lo ven el
-- autor y su destinatario, nadie más. Mostrarlo a terceros haría que "privado"
-- no signifique nada, y la etiqueta seguiría ahí prometiendo lo contrario.
-- El filtro vive en las consultas de lib/sesuveca/db/feedback.js.

SET LOCAL search_path TO sesuveca;

CREATE TABLE feedback (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  experimento_id uuid NOT NULL REFERENCES experimento (id) ON DELETE CASCADE,
  autor_id       uuid NOT NULL REFERENCES usuario (id) ON DELETE RESTRICT,

  -- Ancla: a qué se refiere. NULL = al experimento en general.
  prueba_id      uuid REFERENCES prueba (id) ON DELETE SET NULL,

  alcance        text NOT NULL DEFAULT 'equipo'
                 CHECK (alcance IN ('equipo', 'privado')),
  destinatario_id uuid REFERENCES usuario (id) ON DELETE CASCADE,

  texto          text NOT NULL,

  -- Lo que el modelo detectó al escribirlo: si el comentario pide, de hecho,
  -- una corrida nueva. Se calcula UNA vez al crear y se guarda, en vez de
  -- recalcularlo en cada carga de la pantalla.
  --
  -- Es [IA] y se muestra atribuida ("La IA detecta que…"). Nunca crea nada
  -- sola: propone, y una persona acepta o descarta.
  sugerencia     jsonb,
  sugerencia_estado text
                 CHECK (sugerencia_estado IN ('pendiente', 'aceptada', 'descartada')),
  -- Qué ejecución salió de aceptar la sugerencia, si se aceptó.
  ejecucion_id   uuid REFERENCES ejecucion (id) ON DELETE SET NULL,

  creado_en      timestamptz NOT NULL DEFAULT now(),

  -- Un privado sin destinatario no se le puede mostrar a nadie; un mensaje al
  -- equipo con destinatario sería ambiguo sobre quién debe verlo.
  CONSTRAINT feedback_privado_tiene_destinatario CHECK (
    (alcance = 'privado' AND destinatario_id IS NOT NULL)
    OR (alcance = 'equipo' AND destinatario_id IS NULL)
  )
);

CREATE INDEX feedback_experimento_idx ON feedback (experimento_id, creado_en DESC);
CREATE INDEX feedback_destinatario_idx ON feedback (destinatario_id)
  WHERE destinatario_id IS NOT NULL;

-- ── Lecturas ───────────────────────────────────────────────────────────────
-- Quién leyó qué. Es lo que alimenta el contador de no leídos del sidebar.
--
-- Se modela como "leído" y no como "no leído" porque lo no leído es el estado
-- por defecto: un feedback nuevo no necesita crear una fila por cada persona
-- del equipo para que a todas les figure pendiente.

CREATE TABLE feedback_lectura (
  feedback_id uuid NOT NULL REFERENCES feedback (id) ON DELETE CASCADE,
  usuario_id  uuid NOT NULL REFERENCES usuario (id) ON DELETE CASCADE,
  leido_en    timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (feedback_id, usuario_id)
);

CREATE INDEX feedback_lectura_usuario_idx ON feedback_lectura (usuario_id);
