/**
 * Convierte un hecho del experimento en las dos líneas que muestra la Historia.
 *
 * TODO acá es determinístico. La prosa del mockup —"Marisol aportó —
 * Resistencia a compresión, ejecución #4" / "Humedad 12 %, 180 bar → 47.2 kgf"—
 * se arma con plantillas sobre datos que ya existen. No pasa por el modelo:
 * sería pagar y esperar por texto que sale igual de un `${}`.
 *
 * Que la bajada del mockup diga "emerge de los aportes" no significa que lo
 * escriba una IA: significa que nadie lleva una bitácora a mano.
 *
 * Cuando algo lo escribió una persona —la nota del operador, la conclusión del
 * supervisor— se muestra TEXTUAL. Parafrasearlo sería reemplazar un dato por
 * una interpretación.
 */

/** "humedad" → "Humedad". Los ids del template vienen en minúscula y con guiones bajos. */
function legible(clave) {
  const s = String(clave).replace(/_/g, ' ');
  return s.charAt(0).toUpperCase() + s.slice(1);
}

/** `{humedad: 12, presion: 180}` → "Humedad 12 · Presión 180" */
function valoresLegibles(datos, campos = []) {
  const entradas = Object.entries(datos ?? {});
  if (!entradas.length) return null;

  const buscar = (id) => campos.find((c) => c.id === id);

  return entradas
    .map(([k, v]) => {
      const campo = buscar(k);
      const unidad = campo?.unidad ? ` ${campo.unidad}` : '';
      return `${campo?.label ?? legible(k)} ${v}${unidad}`;
    })
    .join(' · ');
}

const SIN_ACTOR = 'Alguien';

/**
 * Devuelve `{ titulo, detalle }`.
 *
 * `campos` es opcional: sirve para poner etiqueta y unidad a los valores del
 * aporte ("Resistencia 47.2 kgf" en vez de "resistencia 47.2").
 */
export function narrar(hecho, campos = []) {
  const actor = hecho.actor ?? SIN_ACTOR;
  const enPrueba = hecho.prueba ? ` — ${hecho.prueba}` : '';
  const conEjecucion = hecho.ejecucionNumero ? `, ejecución #${hecho.ejecucionNumero}` : '';

  switch (hecho.tipo) {
    case 'aporte': {
      // Un aporte sin ejecución es una observación suelta: típicamente una
      // incidencia de planta, que es justo el caso que el mockup muestra.
      const titulo = hecho.prueba
        ? `${actor} aportó${enPrueba}${conEjecucion}`
        : `${actor} registró una observación`;

      const medidas = valoresLegibles(hecho.datos, campos);
      // La nota va textual: la escribió una persona.
      const detalle = [medidas, hecho.texto].filter(Boolean).join('. ');

      return { titulo, detalle: detalle || 'Sin detalle.' };
    }

    case 'validacion':
      return {
        titulo: `${actor} validó la ejecución #${hecho.ejecucionNumero}`,
        detalle: hecho.texto || 'Sin conclusión registrada.',
      };

    case 'ejecucion_creada': {
      const condiciones = valoresLegibles(hecho.datos);
      const detalle = [
        condiciones ? `Condiciones: ${condiciones}.` : 'Sin condiciones cargadas.',
        hecho.texto,
      ].filter(Boolean).join(' ');

      return {
        titulo: `${actor} abrió la ejecución #${hecho.ejecucionNumero}${enPrueba}`,
        detalle,
      };
    }

    case 'prueba_creada':
      return {
        titulo: `${actor} creó la prueba “${hecho.prueba}”`,
        detalle: hecho.texto || 'Definida como formato repetible con ejecuciones propias.',
      };

    case 'criterio_creado':
      return {
        titulo: `${actor} definió un criterio de éxito`,
        detalle: hecho.texto || 'Sin descripción.',
      };

    case 'adjunto': {
      const estado = {
        pendiente: 'Esperando revisión del supervisor.',
        sumado: 'Su contenido pasó al conocimiento del experimento.',
        descartado: 'Se revisó y no se sumó al conocimiento.',
      }[hecho.extra] ?? '';

      return {
        titulo: `${actor} adjuntó ${hecho.texto}${conEjecucion ? ` (${hecho.prueba}${conEjecucion})` : ''}`,
        detalle: `Se procesó el archivo y se extrajo su contenido. ${estado}`.trim(),
      };
    }

    case 'feedback': {
      const sobre = hecho.prueba ? ` sobre ${hecho.prueba}` : '';
      return {
        titulo: `${actor} dejó feedback${sobre}`,
        // Se cita textual y entre comillas: es la voz de una persona, no un
        // resumen del sistema.
        detalle: `“${hecho.texto}” Visible para todo el equipo.`,
      };
    }

    default:
      return { titulo: `${actor} hizo un cambio`, detalle: '' };
  }
}

/** Fecha relativa, como la muestra el mockup ("Hoy, 10:12" · "Hace 2 días"). */
export function cuando(fecha) {
  const d = new Date(fecha);
  const hora = d.toLocaleTimeString('es', { hour: '2-digit', minute: '2-digit' });

  const hoy = new Date();
  const dias = Math.floor(
    (new Date(hoy.getFullYear(), hoy.getMonth(), hoy.getDate())
      - new Date(d.getFullYear(), d.getMonth(), d.getDate())) / 86_400_000,
  );

  if (dias === 0) return `Hoy, ${hora}`;
  if (dias === 1) return `Ayer, ${hora}`;
  if (dias < 7) return `Hace ${dias} días`;

  return d.toLocaleDateString('es', { day: '2-digit', month: 'short', year: 'numeric' });
}
