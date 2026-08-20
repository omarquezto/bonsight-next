-- Lo que necesitan los resúmenes por rol.
--
--   · `visita`           — para "Desde tu última revisión" / "Última visita"
--   · `atencion_revisada`— para que "Marcar como revisado" no se olvide

SET LOCAL search_path TO sesuveca;

-- ── Visitas ────────────────────────────────────────────────────────────────
-- Se guardan DOS fechas y no una.
--
-- Si solo se guardara la última, actualizarla al entrar dejaría la ventana
-- "qué cambió desde entonces" siempre vacía: uno abre la pantalla y la marca de
-- corte pasa a ser ese mismo instante. `anterior_visita` conserva el corte
-- previo, que es contra el que se compara.
--
-- Y solo se corre cuando pasó un rato: refrescar la página tres veces seguidas
-- no debería borrar el "desde la última vez".

CREATE TABLE visita (
  usuario_id      uuid NOT NULL REFERENCES usuario (id) ON DELETE CASCADE,
  experimento_id  uuid NOT NULL REFERENCES experimento (id) ON DELETE CASCADE,
  ultima_visita   timestamptz NOT NULL DEFAULT now(),
  anterior_visita timestamptz,

  PRIMARY KEY (usuario_id, experimento_id)
);

-- ── Ítems de atención ya revisados ─────────────────────────────────────────
-- La cola del supervisor —desvíos, campos faltantes, criterios sin cumplir— se
-- CALCULA, no se guarda: sale de comparar los registros contra su historia y
-- contra el template (lib/sesuveca/db/anomalias.js).
--
-- Pero "Marcar como revisado" sí tiene que persistir, o el mismo desvío vuelve
-- a aparecer para siempre y la cola se vuelve ruido que se deja de mirar.
--
-- Se guarda solo la DECISIÓN, identificada por una clave estable que se arma
-- con lo que la produjo (`desvio:{registroId}:{campo}`). Guardar el ítem entero
-- lo duplicaría, y la copia envejecería mal: el valor de referencia cambia a
-- medida que entran registros nuevos.

CREATE TABLE atencion_revisada (
  experimento_id uuid NOT NULL REFERENCES experimento (id) ON DELETE CASCADE,
  clave          text NOT NULL,
  estado         text NOT NULL CHECK (estado IN ('revisado', 'ignorado', 'pedido')),
  -- Cuando se resolvió pidiéndole el dato a alguien, qué tarea se creó.
  tarea_id       uuid REFERENCES tarea (id) ON DELETE SET NULL,
  revisado_por   uuid REFERENCES usuario (id) ON DELETE SET NULL,
  revisado_en    timestamptz NOT NULL DEFAULT now(),

  PRIMARY KEY (experimento_id, clave)
);
