import { one } from './client.js';

/**
 * Cuándo vio cada persona este experimento por última vez.
 *
 * Es lo que hace posible "Desde tu última revisión": sin una marca de corte, la
 * pantalla del supervisor tendría que mostrar todo siempre y dejaría de servir
 * para lo que existe — enterarse de lo que cambió mientras no estaba.
 */

// Refrescar la página no debería mover el corte. Media hora es más que una
// sesión de trabajo mirando la pantalla y menos que volver al otro día.
const MINUTOS_SESION = 30;

/**
 * Registra la visita y devuelve DESDE CUÁNDO mirar.
 *
 * Devuelve `anterior_visita`, no `ultima_visita`: si devolviera la última —que
 * se acaba de escribir— el corte sería "ahora" y no habría nada nuevo nunca.
 *
 * `null` en la primera visita: no hay contra qué comparar, así que quien
 * consume esto muestra todo.
 */
export async function registrarVisita({ usuarioId, experimentoId }) {
  const r = await one(
    `INSERT INTO sesuveca.visita (usuario_id, experimento_id, ultima_visita)
     VALUES ($1, $2, now())
     ON CONFLICT (usuario_id, experimento_id) DO UPDATE
     SET anterior_visita = CASE
           -- El corte solo avanza si pasó tiempo real desde la última vez.
           -- Sin esto, tres refrescos seguidos lo dejan en "hace un minuto" y
           -- la pantalla queda vacía.
           WHEN sesuveca.visita.ultima_visita < now() - interval '${MINUTOS_SESION} minutes'
             THEN sesuveca.visita.ultima_visita
           ELSE sesuveca.visita.anterior_visita
         END,
         ultima_visita = now()
     RETURNING anterior_visita, ultima_visita`,
    [usuarioId, experimentoId],
  );

  return {
    desde: r?.anterior_visita ?? null,
    primeraVez: r?.anterior_visita == null,
  };
}

/** Lee sin registrar — para cuando solo se quiere mostrar "última visita: hace X". */
export async function getVisita({ usuarioId, experimentoId }) {
  return one(
    `SELECT ultima_visita, anterior_visita
     FROM sesuveca.visita
     WHERE usuario_id = $1 AND experimento_id = $2`,
    [usuarioId, experimentoId],
  );
}
