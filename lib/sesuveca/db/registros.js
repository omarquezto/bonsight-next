import { one, rows, transaction } from './client.js';
import { getTemplateVigente } from './pruebas.js';

/**
 * Registros (aportes) — el dato que carga el operador.
 *
 * Sin límite de frecuencia (RF-05): puede haber varios por día y por persona.
 * Cada INSERT es atómico, así que dos operadores registrando a la vez no se
 * pisan — que era justamente lo que no se podía garantizar guardando un array
 * JSON en Redis (ver docs/sesuveca-decision-persistencia.md §5).
 *
 * Un aporte puede colgar de una ejecución o no. Sin ejecución no hay prueba, y
 * sin prueba no hay template: queda la nota libre y los adjuntos. Es a propósito
 * (P11): una incidencia de planta —"se cayó el secadero 2"— no pertenece a
 * ninguna corrida y tiene que poder cargarse igual.
 */

const MAX_NOTA = 5000;
const MAX_ADJUNTOS = 10;
const MAX_TEXTO_ADJUNTO = 60_000;
const TIPOS = ['actividad', 'resultado', 'bloqueo'];

/**
 * Crea un registro.
 *
 * `template_version` se sella en el momento de escribir, tomándola de la prueba
 * a la que pertenece la ejecución: es lo que después permite leer el registro
 * con los campos que existían ese día, aunque el template haya cambiado
 * (regla 1 de 001_initial.sql).
 */
export async function crearRegistro({
  experimentoId = null,
  ejecucionId = null,
  operadorId,
  valores = {},
  nota = null,
  adjuntos = [],
  tipo = null,
}) {
  let expId = experimentoId;
  let version = null;
  let limpios = {};

  if (ejecucionId) {
    // El experimento sale de la ejecución y no del body: si viniera del cliente
    // se podría cargar un aporte de una ejecución bajo otro experimento, y el
    // aislamiento entre experimentos dejaría de valer.
    const ctx = await one(
      `SELECT p.id AS prueba_id, p.experimento_id
       FROM sesuveca.ejecucion e
       JOIN sesuveca.prueba p ON p.id = e.prueba_id
       WHERE e.id = $1`,
      [ejecucionId],
    );
    if (!ctx) throw new Error('La ejecución no existe.');

    expId = ctx.experimento_id;

    const tpl = await getTemplateVigente(ctx.prueba_id);
    version = tpl.version;
    limpios = filtrarValores(valores, tpl.campos);
  }

  if (!expId) throw new Error('Falta el experimento.');

  const notaLimpia = nota ? String(nota).trim().slice(0, MAX_NOTA) || null : null;
  const adjuntosLimpios = normalizarAdjuntos(adjuntos);
  const tipoLimpio = TIPOS.includes(tipo) ? tipo : null;

  // Un registro sin nada no aporta y ensucia los promedios.
  const vacio =
    Object.keys(limpios).length === 0 && !notaLimpia && adjuntosLimpios.length === 0;
  if (vacio) {
    throw new Error('El registro está vacío: cargá al menos un dato, una nota o un archivo.');
  }

  // El registro y sus adjuntos entran juntos o no entra ninguno: un adjunto
  // huérfano no tendría de qué colgar, y un registro que dice "salió de este
  // informe" sin el informe pierde la trazabilidad que justifica adjuntarlo.
  return transaction(async (client) => {
    const { rows: [registro] } = await client.query(
      `INSERT INTO sesuveca.registro
         (experimento_id, ejecucion_id, operador_id, template_version, tipo,
          valores, nota)
       VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7)
       RETURNING id, experimento_id, ejecucion_id, operador_id, template_version,
                 tipo, valores, nota, registrado_en`,
      [expId, ejecucionId, operadorId, version, tipoLimpio, JSON.stringify(limpios), notaLimpia],
    );

    const guardados = [];
    for (const a of adjuntosLimpios) {
      const { rows: [adj] } = await client.query(
        `INSERT INTO sesuveca.adjunto
           (registro_id, nombre, mime, bytes, texto, truncado)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, nombre, mime, bytes, truncado, estado`,
        [registro.id, a.nombre, a.mime, a.bytes, a.texto, a.truncado],
      );
      guardados.push(adj);
    }

    return { ...registro, adjuntos: guardados };
  });
}

export async function listRegistros({
  experimentoId,
  ejecucionId = null,
  desde = null,
  hasta = null,
  operadorId = null,
  limit = 100,
} = {}) {
  const where = ['r.experimento_id = $1'];
  const params = [experimentoId];

  if (ejecucionId) {
    params.push(ejecucionId);
    where.push(`r.ejecucion_id = $${params.length}`);
  }
  if (desde) {
    params.push(desde);
    where.push(`r.registrado_en >= $${params.length}`);
  }
  if (hasta) {
    params.push(hasta);
    where.push(`r.registrado_en <= $${params.length}`);
  }
  if (operadorId) {
    params.push(operadorId);
    where.push(`r.operador_id = $${params.length}`);
  }

  params.push(Math.min(Number(limit) || 100, 500));

  return rows(
    `SELECT r.id, r.template_version, r.tipo, r.valores, r.nota,
            r.registrado_en, r.ejecucion_id,
            u.id AS operador_id, u.nombre AS operador_nombre,
            e.numero AS ejecucion_numero,
            p.id AS prueba_id, p.nombre AS prueba_nombre,
            -- Solo cuántos y si alguno espera revisión. El texto de un adjunto
            -- puede ser de decenas de miles de caracteres y la lista no lo usa.
            (SELECT count(*) FROM sesuveca.adjunto a WHERE a.registro_id = r.id)
              AS adjuntos_count,
            (SELECT count(*) FROM sesuveca.adjunto a
              WHERE a.registro_id = r.id AND a.estado = 'pendiente')
              AS adjuntos_pendientes
     FROM sesuveca.registro r
     JOIN sesuveca.usuario u ON u.id = r.operador_id
     LEFT JOIN sesuveca.ejecucion e ON e.id = r.ejecucion_id
     LEFT JOIN sesuveca.prueba p ON p.id = e.prueba_id
     WHERE ${where.join(' AND ')}
     ORDER BY r.registrado_en DESC
     LIMIT $${params.length}`,
    params,
  );
}

/** Últimos registros de un operador, para que vea lo que viene cargando. */
export async function listRegistrosDeOperador(operadorId, limit = 20) {
  return rows(
    `SELECT r.id, r.valores, r.nota, r.tipo, r.registrado_en,
            (SELECT count(*) FROM sesuveca.adjunto a WHERE a.registro_id = r.id)
              AS adjuntos_count,
            x.id AS experimento_id, x.nombre AS experimento_nombre,
            pr.nombre AS proyecto_nombre,
            e.numero AS ejecucion_numero,
            p.nombre AS prueba_nombre
     FROM sesuveca.registro r
     JOIN sesuveca.experimento x ON x.id = r.experimento_id
     JOIN sesuveca.proyecto pr ON pr.id = x.proyecto_id
     LEFT JOIN sesuveca.ejecucion e ON e.id = r.ejecucion_id
     LEFT JOIN sesuveca.prueba p ON p.id = e.prueba_id
     WHERE r.operador_id = $1
     ORDER BY r.registrado_en DESC
     LIMIT $2`,
    [operadorId, Math.min(Number(limit) || 20, 100)],
  );
}

// ── Normalización ──────────────────────────────────────────────────────────

/**
 * Deja pasar solo los campos declarados en el template y castea según el tipo.
 *
 * Sin esto, cualquier cliente podría escribir claves arbitrarias en el JSONB y
 * los agregados posteriores encontrarían basura — no hay schema que lo frene
 * una vez adentro.
 */
function filtrarValores(valores, campos) {
  if (!valores || typeof valores !== 'object' || !Array.isArray(campos)) return {};

  const out = {};

  for (const campo of campos) {
    const bruto = valores[campo.id];
    if (bruto === undefined || bruto === null || bruto === '') continue;

    if (campo.tipo === 'numero') {
      // Se acepta coma decimal: en planta se escribe "12,5", no "12.5".
      const num = Number(String(bruto).replace(',', '.'));
      if (Number.isFinite(num)) out[campo.id] = num;
      continue;
    }

    if (campo.tipo === 'seleccion') {
      const texto = String(bruto).trim();
      if (!campo.opciones?.length || campo.opciones.includes(texto)) out[campo.id] = texto;
      continue;
    }

    out[campo.id] = String(bruto).trim().slice(0, 1000);
  }

  return out;
}

/**
 * Adjuntos ya procesados que vienen del paso de análisis.
 *
 * No traen binario ni URL: el archivo se leyó al subirlo y lo que llega es el
 * texto extraído más la referencia de qué archivo lo produjo. Por eso no hace
 * falta ningún almacenamiento de archivos — nunca hay un binario que guardar.
 *
 * Un adjunto sin nombre no sirve como referencia, así que se descarta.
 */
function normalizarAdjuntos(adjuntos) {
  if (!Array.isArray(adjuntos)) return [];

  return adjuntos
    .filter((a) => a && typeof a === 'object' && String(a.nombre ?? '').trim())
    .slice(0, MAX_ADJUNTOS)
    .map((a) => ({
      nombre: String(a.nombre).trim().slice(0, 300),
      mime: a.mime ? String(a.mime).slice(0, 120) : null,
      bytes: Number.isFinite(Number(a.bytes)) ? Number(a.bytes) : null,
      texto: a.texto ? String(a.texto).slice(0, MAX_TEXTO_ADJUNTO) : null,
      truncado: a.truncado === true,
    }));
}
