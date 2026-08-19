import { one, rows } from './client.js';
import { getTemplateVigente } from './experimentos.js';

/**
 * Registros de experimento — el dato que carga el operador.
 *
 * Sin límite de frecuencia (RF-05): puede haber varios por día y por persona.
 * Cada INSERT es atómico, así que dos operadores registrando a la vez no se
 * pisan — que era justamente lo que no se podía garantizar guardando un array
 * JSON en Redis (ver docs/sesuveca-decision-persistencia.md §5).
 */

const MAX_NOTA = 5000;
const MAX_ADJUNTOS = 10;

/**
 * Crea un registro.
 *
 * `template_version` se sella en el momento de escribir, tomándola del
 * experimento: es lo que después permite leer el registro con los campos que
 * existían ese día, aunque el template haya cambiado (regla 1).
 */
export async function crearRegistro({
  experimentoId,
  operadorId,
  valores = {},
  nota = null,
  adjuntos = [],
}) {
  const tpl = await getTemplateVigente(experimentoId);
  const limpios = filtrarValores(valores, tpl.campos);

  const notaLimpia = nota ? String(nota).trim().slice(0, MAX_NOTA) || null : null;
  const adjuntosLimpios = normalizarAdjuntos(adjuntos);

  // Un registro sin nada no aporta y ensucia los promedios.
  const vacio =
    Object.keys(limpios).length === 0 && !notaLimpia && adjuntosLimpios.length === 0;
  if (vacio) {
    throw new Error('El registro está vacío: cargá al menos un dato, una nota o una foto.');
  }

  return one(
    `INSERT INTO registro
       (experimento_id, operador_id, template_version, valores, nota, adjuntos)
     VALUES ($1, $2, $3, $4::jsonb, $5, $6::jsonb)
     RETURNING id, experimento_id, operador_id, template_version,
               valores, nota, adjuntos, registrado_en`,
    [
      experimentoId,
      operadorId,
      tpl.version,
      JSON.stringify(limpios),
      notaLimpia,
      JSON.stringify(adjuntosLimpios),
    ],
  );
}

export async function listRegistros({
  experimentoId,
  desde = null,
  hasta = null,
  operadorId = null,
  limit = 100,
} = {}) {
  const where = ['r.experimento_id = $1'];
  const params = [experimentoId];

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
    `SELECT r.id, r.template_version, r.valores, r.nota, r.adjuntos, r.registrado_en,
            u.id AS operador_id, u.nombre AS operador_nombre
     FROM registro r
     JOIN usuario u ON u.id = r.operador_id
     WHERE ${where.join(' AND ')}
     ORDER BY r.registrado_en DESC
     LIMIT $${params.length}`,
    params,
  );
}

/** Últimos registros de un operador, para que vea lo que viene cargando. */
export async function listRegistrosDeOperador(operadorId, limit = 20) {
  return rows(
    `SELECT r.id, r.valores, r.nota, r.adjuntos, r.registrado_en,
            e.id AS experimento_id, e.nombre AS experimento_nombre,
            p.nombre AS proyecto_nombre
     FROM registro r
     JOIN experimento e ON e.id = r.experimento_id
     JOIN proyecto p ON p.id = e.proyecto_id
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

function normalizarAdjuntos(adjuntos) {
  if (!Array.isArray(adjuntos)) return [];

  return adjuntos
    .filter((a) => a && typeof a === 'object' && typeof a.url === 'string')
    .slice(0, MAX_ADJUNTOS)
    .map((a) => ({
      url: a.url,
      tipo: a.tipo === 'audio' ? 'audio' : 'imagen',
      nombre: a.nombre ? String(a.nombre).slice(0, 120) : null,
    }));
}
