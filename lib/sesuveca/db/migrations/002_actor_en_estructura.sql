-- Quién creó cada prueba, ejecución y criterio.
--
-- La Historia del experimento muestra un actor en cada entrada ("Daniela creó
-- la prueba Tiempo de secado"). El timeline no se guarda: se deriva de las
-- tablas que ya existen, así que la atribución tiene que estar en ellas.
--
-- `registro` y `ejecucion.validada_por` ya guardaban su autor; faltaban las
-- tres decisiones estructurales.
--
-- Va como migración aparte y no editando 001 porque es aditiva y no destruye
-- nada: correrla en una base ya creada no obliga a rehacer usuarios.

SET LOCAL search_path TO sesuveca;

ALTER TABLE prueba
  ADD COLUMN creado_por uuid REFERENCES usuario (id) ON DELETE SET NULL;

ALTER TABLE ejecucion
  ADD COLUMN creado_por uuid REFERENCES usuario (id) ON DELETE SET NULL;

ALTER TABLE criterio_exito
  ADD COLUMN creado_por uuid REFERENCES usuario (id) ON DELETE SET NULL;
