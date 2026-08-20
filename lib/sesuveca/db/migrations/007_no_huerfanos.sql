-- Un aporte no puede quedar huérfano de su ejecución.
--
-- EL PROBLEMA
--
-- `registro.ejecucion_id` era ON DELETE SET NULL. Al borrar una ejecución,
-- Postgres intentaba anular esa columna en sus registros — pero el CHECK
-- `registro_version_con_ejecucion` exige que si hay `template_version` haya
-- ejecución. Resultado: el borrado fallaba entero, con un error de constraint
-- que no dice nada sobre la causa real.
--
-- POR QUÉ SET NULL ERA LA SEMÁNTICA EQUIVOCADA, MÁS ALLÁ DEL ERROR
--
-- Un registro sin ejecución pero con valores rompe la coherencia de los
-- números: `resumenExperimento` filtra por experimento_id y LO CUENTA, mientras
-- que `estadisticasPorCampo` entra por el JOIN a ejecución y NO lo cuenta. Los
-- dos totales de la misma pantalla dejarían de coincidir, sin nada que lo
-- explique.
--
-- LA DECISIÓN
--
-- Las mediciones de planta no se borran. Una corrida que no vale se marca
-- `descartada` —el estado ya existe— y así queda el rastro de que se hizo y de
-- por qué no cuenta, que es de lo que se trata la trazabilidad de RF-04.
--
-- Con RESTRICT, intentar borrarla falla con un mensaje que se puede leer, en
-- vez de destruir el trabajo de un operador en silencio.
--
-- Borrar el experimento entero sigue funcionando: `registro.experimento_id` es
-- ON DELETE CASCADE, así que los registros se van primero y para cuando le toca
-- a las ejecuciones ya no queda quién los retenga.

SET LOCAL search_path TO sesuveca;

ALTER TABLE registro
  DROP CONSTRAINT registro_ejecucion_id_fkey;

ALTER TABLE registro
  ADD CONSTRAINT registro_ejecucion_id_fkey
  FOREIGN KEY (ejecucion_id) REFERENCES ejecucion (id) ON DELETE RESTRICT;
