-- Reportes del experimento.
--
-- Un reporte NO es un documento editable: es una FOTO. Se genera sobre los
-- datos de un período, se revisa, y se aprueba o se regenera. Nadie retoca el
-- texto adentro de la app.
--
-- El motivo no es ahorrar un editor. Todo el sistema separa lo que escribió una
-- persona de lo que redactó el modelo —la evidencia de un campo precargado, la
-- nota de una validación, las sugerencias de feedback—. Un texto editado a mano
-- sobre uno generado es un híbrido donde ya no se sabe qué frase es de quién, y
-- alguien podría suavizar "el costo sube 3,1 %" a "el costo se mantiene" con la
-- credibilidad del sistema puesta encima.
--
-- Si hace falta matizar, se firma una nota aparte (`nota_aprobacion`).

SET LOCAL search_path TO sesuveca;

CREATE TABLE reporte (
  id             uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  experimento_id uuid NOT NULL REFERENCES experimento (id) ON DELETE CASCADE,
  version        integer NOT NULL,

  -- Ventana que cubre. `desde` NULL = desde el principio del experimento.
  desde          timestamptz,
  hasta          timestamptz NOT NULL,

  -- Lo que redactó el modelo.
  contenido      jsonb NOT NULL,

  -- Los agregados con los que se construyó. Se guardan junto al texto y no se
  -- recalculan al mostrarlo: un reporte aprobado tiene que poder leerse dentro
  -- de seis meses con los números que tenía el día que se firmó. Además es lo
  -- que permite avisar "se generó sobre 8 ejecuciones, hoy hay 11".
  datos          jsonb NOT NULL,

  -- Qué quedó AFUERA: archivos sin procesar, desvíos sin revisar, corridas en
  -- curso. Es un cálculo, no una opinión, y viaja con el reporte hasta el
  -- export. Un reporte que no declara sus huecos se lee como si no tuviera.
  cobertura      jsonb NOT NULL,

  -- Con qué se pidió esta versión ("enfocate en el costo"). Regenerar cambiando
  -- la entrada es distinto de apretar un botón que tira otra cosa cada vez.
  enfoque        text,

  generado_por   uuid REFERENCES usuario (id) ON DELETE SET NULL,
  generado_en    timestamptz NOT NULL DEFAULT now(),

  estado         text NOT NULL DEFAULT 'borrador'
                 CHECK (estado IN ('borrador', 'aprobado', 'reemplazado')),

  -- Aprobar es firmar. Un aprobado no se toca más: si hay que cambiar algo, se
  -- genera otro y este queda en el historial.
  aprobado_por   uuid REFERENCES usuario (id) ON DELETE SET NULL,
  aprobado_en    timestamptz,
  -- La salvedad de quien firma, atribuida y aparte del cuerpo generado.
  nota_aprobacion text,

  UNIQUE (experimento_id, version),

  CONSTRAINT reporte_aprobado_tiene_firma CHECK (
    (estado = 'aprobado' AND aprobado_por IS NOT NULL AND aprobado_en IS NOT NULL)
    OR estado <> 'aprobado'
  )
);

CREATE INDEX reporte_experimento_idx ON reporte (experimento_id, generado_en DESC);

-- Para calcular la ventana del próximo: arranca donde terminó el último
-- aprobado.
CREATE INDEX reporte_aprobados_idx ON reporte (experimento_id, hasta DESC)
  WHERE estado = 'aprobado';
