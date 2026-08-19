import OpenAI from 'openai';
import { requireSession } from '@/lib/sesuveca/auth/guards';

const openai = new OpenAI({ apiKey: process.env.OPENAI_API_KEY });

// Transcripción de voz para la captura. En planta se registra con guantes y con
// ruido: dictar es más rápido y más probable que escribir en el teclado.

// Whisper alucina sobre silencio o ruido puro y devuelve muletillas de
// subtítulos de YouTube. Sin este filtro, esas frases terminan guardadas como
// si fueran observaciones del operador.
const ALUCINACIONES = [
  'amara.org', 'suscríbete', 'suscribete', 'like y suscr',
  'gracias por ver', 'thank you for watch', 'subtítulos', 'subtitulos',
];

export async function POST(req) {
  const gate = await requireSession();
  if (gate.response) return gate.response;

  const formData = await req.formData();
  const audio = formData.get('audio');

  if (!audio) {
    return Response.json({ error: 'Audio requerido.' }, { status: 400 });
  }

  const file = new File([audio], 'audio.webm', { type: audio.type || 'audio/webm' });

  let transcription;
  try {
    transcription = await openai.audio.transcriptions.create({
      file,
      model: 'whisper-1',
      language: 'es',
      // El contexto mejora bastante los términos del dominio: sin esto,
      // "antracita" y "aglomerante" salen mal transcriptos.
      prompt: 'Registro de planta: mediciones de un experimento de carbón, antracita, '
        + 'briquetas, aglomerante, humedad, granulometría, temperatura, rendimiento.',
    });
  } catch (err) {
    console.error('[sesuveca/transcribe] OpenAI:', err?.message || err);
    return Response.json({ error: 'No se pudo transcribir el audio.' }, { status: 500 });
  }

  const text = transcription.text?.trim() ?? '';
  const esAlucinacion = ALUCINACIONES.some((h) => text.toLowerCase().includes(h));

  return Response.json({ text: esAlucinacion ? '' : text });
}
