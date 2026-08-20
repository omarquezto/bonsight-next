import Anthropic from '@anthropic-ai/sdk';
import mammoth from 'mammoth';
import * as XLSX from 'xlsx';

const anthropic = new Anthropic({ apiKey: process.env.ANTHROPIC_API_KEY });

/**
 * Extracción de texto de un archivo subido.
 *
 * Se rutea por EXTENSIÓN y no por mime type: los navegadores reportan mimes
 * inconsistentes —un .csv llega como text/csv, application/vnd.ms-excel o
 * vacío según el sistema— y el nombre del archivo es más confiable.
 *
 * No se usa lib/fileExtract.js porque no maneja PDF: cualquier cosa que no sea
 * DOCX o PPTX cae a XLSX.read, que con un PDF devuelve basura en vez de fallar.
 * Los informes de planta son mayormente PDF, así que era el formato que más
 * importaba.
 */

export const EXTENSIONES = ['.pdf', '.docx', '.doc', '.xlsx', '.xls', '.csv', '.txt', '.md'];

const MAX_TOKENS_PDF = 8000;

/**
 * Los PDF no traen texto plano recuperable de forma confiable, así que se los
 * manda a Haiku como bloque `document` — el modelo lee el PDF nativamente.
 * Mismo enfoque que usa Kai.
 *
 * Devuelve `{ texto, truncado }`. `truncado` es true cuando el modelo llegó al
 * tope de tokens y cortó la transcripción a mitad de camino. Importa avisarlo:
 * un informe guardado por la mitad se ve exactamente igual que uno completo, y
 * el resto del sistema lo trataría como si tuviera todo.
 */
async function extraerPdf(buffer) {
  const respuesta = await anthropic.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: MAX_TOKENS_PDF,
    messages: [{
      role: 'user',
      content: [
        {
          type: 'document',
          source: {
            type: 'base64',
            media_type: 'application/pdf',
            data: Buffer.from(buffer).toString('base64'),
          },
        },
        {
          type: 'text',
          text: 'Extraé todo el contenido textual de este documento, limpio y estructurado. '
            + 'Conservá títulos, secciones, listas y sobre todo las tablas con sus números y '
            + 'unidades. No agregues comentarios ni explicaciones: solo el contenido.',
        },
      ],
    }],
  });

  const texto = respuesta.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('')
    .trim();

  return { texto, truncado: respuesta.stop_reason === 'max_tokens' };
}

async function extraerDocx(buffer) {
  const resultado = await mammoth.extractRawText({ buffer: Buffer.from(buffer) });
  return { texto: resultado.value?.trim() ?? '', truncado: false };
}

/**
 * Planillas binarias (.xlsx / .xls).
 *
 * `raw: true` es obligatorio: sin él, XLSX interpreta las celdas de fecha y las
 * reescribe en formato local — "2026-08-19" sale como "8/18/26", reformateado y
 * corrido un día por zona horaria. En una planilla de mediciones eso corrompe
 * justamente la columna que ordena todo.
 */
function extraerPlanilla(buffer) {
  const workbook = XLSX.read(Buffer.from(buffer), { type: 'buffer', raw: true });

  const texto = workbook.SheetNames
    .map((nombre) => {
      const hoja = workbook.Sheets[nombre];
      return `## Hoja: ${nombre}\n${XLSX.utils.sheet_to_csv(hoja, { blankrows: false })}`;
    })
    .join('\n\n')
    .trim();

  return { texto, truncado: false };
}

/**
 * CSV: se lee como texto plano y NO se pasa por XLSX.
 *
 * Un CSV ya es texto, así que parsearlo y volver a serializarlo no agrega nada
 * y mete dos corrupciones: las fechas se reformatean mal (ver arriba) y los
 * acentos se rompen, porque XLSX asume un codepage que no es UTF-8 y "Mañana"
 * termina como "MaÃ±ana".
 */
function extraerCsv(buffer) {
  return {
    // El BOM que agrega Excel al exportar se saca a mano: si no, la primera
    // columna del encabezado queda con un carácter invisible adelante.
    texto: Buffer.from(buffer).toString('utf8').replace(/^﻿/, '').trim(),
    truncado: false,
  };
}

/**
 * Devuelve `{ texto, truncado }`.
 *
 * Solo el PDF puede venir truncado: es el único formato que pasa por el modelo.
 * DOCX, planillas y texto plano se leen enteros, sin tope.
 *
 * Lanza con un mensaje entendible si el formato no está soportado.
 */
export async function extraerTexto({ nombre, buffer }) {
  const bajo = String(nombre ?? '').toLowerCase();

  if (bajo.endsWith('.pdf')) return extraerPdf(buffer);
  if (bajo.endsWith('.docx') || bajo.endsWith('.doc')) return extraerDocx(buffer);
  if (bajo.endsWith('.csv')) return extraerCsv(buffer);
  if (bajo.endsWith('.xlsx') || bajo.endsWith('.xls')) return extraerPlanilla(buffer);
  if (bajo.endsWith('.txt') || bajo.endsWith('.md')) {
    return { texto: Buffer.from(buffer).toString('utf8').replace(/^﻿/, '').trim(), truncado: false };
  }

  throw new Error(`Formato no soportado. Usá: ${EXTENSIONES.join(', ')}`);
}
