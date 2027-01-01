import { net } from 'electron';
import fs from 'node:fs';
import { getSettings } from './settings';
import { getSecret } from './secrets';

/** OpenAI-compatible chat completion (OpenAI, Gemini's OpenAI endpoint, OpenRouter, local LLMs…). */
export async function chat(body: { messages: Array<{ role: string; content: string }>; temperature?: number }) {
  const key = getSecret('openai');
  if (!key) throw new Error('Add your AI API key in Settings first.');
  const { baseUrl, model } = getSettings().ai;
  const res = await net.fetch(baseUrl.replace(/\/+$/, '') + '/chat/completions', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${key}` },
    body: JSON.stringify({ model, ...body }),
  });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.error?.message || `AI request failed (${res.status})`);
  return String(json.choices?.[0]?.message?.content ?? '');
}

// headless self-test only: point Cartesia at the local mock server
const CARTESIA = (process.env.CLIQZEN_SELFTEST && process.env.CLIQZEN_CARTESIA_URL) || 'https://api.cartesia.ai';
function cartesiaHeaders() {
  const key = getSecret('cartesia');
  if (!key) throw new Error('Add your Cartesia API key in Settings first.');
  return { Authorization: `Bearer ${key}`, 'Cartesia-Version': getSettings().cartesia.version, 'Content-Type': 'application/json' };
}

export async function cartesiaVoices(): Promise<Array<{ id: string; name: string; language?: string; description?: string }>> {
  const res = await net.fetch(`${CARTESIA}/voices?limit=100`, { headers: cartesiaHeaders() });
  const json: any = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(json?.message || json?.error || `Cartesia voices failed (${res.status})`);
  const list = Array.isArray(json) ? json : json.data ?? [];
  return list.map((v: any) => ({ id: v.id, name: v.name, language: v.language, description: v.description }));
}

/** Text -> WAV via Cartesia /tts/bytes. Writes the file and returns its path. */
export async function cartesiaTts(text: string, voiceId: string, language: string, outPath: string) {
  const c = getSettings().cartesia;
  const res = await net.fetch(`${CARTESIA}/tts/bytes`, {
    method: 'POST', headers: cartesiaHeaders(),
    body: JSON.stringify({
      model_id: c.model, transcript: text, voice: voiceId || c.voiceId,
      output_format: { container: 'wav', encoding: 'pcm_s16le', sample_rate: 44100 },
      language: language || c.language,
    }),
  });
  if (!res.ok) { const t = await res.text(); throw new Error(`Cartesia TTS failed (${res.status}): ${t.slice(0, 300)}`); }
  await fs.promises.writeFile(outPath, Buffer.from(await res.arrayBuffer()));
  return outPath;
}
