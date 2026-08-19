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

/**
 * Los PDF no traen texto plano recuperable de forma confiable, así que se los
 * manda a Haiku como bloque `document` — el modelo lee el PDF nativamente.
 * Mismo enfoque que usa Kai.
 */
async function extraerPdf(buffer) {
  const respuesta = await anthropic.messages.create({
    model: 'claude-haiku-4-5-20251001',
    max_tokens: 8000,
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

  return respuesta.content
    .filter((b) => b.type === 'text')
    .map((b) => b.text)
    .join('')
    .trim();
}

async function extraerDocx(buffer) {
  const resultado = await mammoth.extractRawText({ buffer: Buffer.from(buffer) });
  return resultado.value?.trim() ?? '';
}

function extraerPlanilla(buffer) {
  const workbook = XLSX.read(Buffer.from(buffer), { type: 'buffer' });
  return workbook.SheetNames
    .map((nombre) => {
      const hoja = workbook.Sheets[nombre];
      return `## Hoja: ${nombre}\n${XLSX.utils.sheet_to_csv(hoja, { blankrows: false })}`;
    })
    .join('\n\n')
    .trim();
}

/**
 * Devuelve el texto del archivo.
 * Lanza con un mensaje entendible si el formato no está soportado.
 */
export async function extraerTexto({ nombre, buffer }) {
  const bajo = String(nombre ?? '').toLowerCase();

  if (bajo.endsWith('.pdf')) return extraerPdf(buffer);
  if (bajo.endsWith('.docx') || bajo.endsWith('.doc')) return extraerDocx(buffer);
  if (bajo.endsWith('.xlsx') || bajo.endsWith('.xls') || bajo.endsWith('.csv')) {
    return extraerPlanilla(buffer);
  }
  if (bajo.endsWith('.txt') || bajo.endsWith('.md')) {
    return Buffer.from(buffer).toString('utf8').trim();
  }

  throw new Error(`Formato no soportado. Usá: ${EXTENSIONES.join(', ')}`);
}
