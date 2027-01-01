// Async editor actions: captions (whisper.cpp), silence / filler cutting, translation, voiceover, chapters AI.
import type { Caption, EditState, VoiceClip } from '../../core/types';
import { parseWhisperJson, groupWords, fillerRanges, translationPrompt, parseTranslation, toSrt, toVtt } from '../../core/captions';
import { silenceRanges } from '../../core/audioAnalysis';
import { removeSrcRanges, srcToOut } from '../../core/timeline';
import { introMs } from '../../core/program';
import { newId } from '../../core/zoom';
import { chapterTimestamp, chaptersText, parseAiChapterResponse, type ChapterSuggestion } from '../../core/chapters';
import { gapsFromWords } from '../../core/tinyasr';
import { api, joinPath, onTask } from '../api';
import { writeWav16k, speechEnvelope, AudioSource } from '../export/audio';

/** Last tinyasr run (language used / detected by tinylid), for the captions panel and the self-test. */
export let lastAsr: { lang: string; detected: { lang: string; prob: number } | null; words: number; ms: number } | null = null;

/** Silence cut from tinyasr's VAD-segmented word timestamps (no captions needed). */
export async function cutSilencesVad(edit: EditState, projectDir: string, media: Media, lang: string, minMs: number, durationMs: number, progress: (label: string, p: number) => void) {
  const wav = joinPath(projectDir, 'vad-16k.wav');
  await writeWav16k(speechSources(media), wav, (p) => progress('Preparing audio', p));
  const off = onTask('tinyasr', progress);
  try { const r = await api.tinyasrTranscribe(wav, lang); const ranges = gapsFromWords(r.words, durationMs, minMs); return { segments: removeSrcRanges(edit.segments, ranges), removed: ranges, words: r.words }; }
  finally { off(); api.remove(wav).catch(() => {}); }
}

export interface Media { screen: string; webcam?: string; mic?: string; system?: string }

/** Audio used for speech features: the mic if recorded, otherwise system audio (or the screen file for imports). */
export const speechSources = (m: Media, includeSystem = false) => {
  const list = [m.mic, includeSystem || !m.mic ? m.system : undefined].filter(Boolean) as string[];
  return list.length ? list : [m.screen];
};

export async function generateCaptions(projectDir: string, media: Media, model: string, lang: string, includeSystem: boolean, progress: (label: string, pct: number) => void, engine: 'tinyasr' | 'whisper' = 'tinyasr'): Promise<Caption[]> {
  const wav = joinPath(projectDir, 'captions-16k.wav');
  progress('Preparing audio', 0);
  await writeWav16k(speechSources(media, includeSystem), wav, (p) => progress('Preparing audio', p));
  if (engine === 'tinyasr') {
    const off = onTask('tinyasr', progress);
    try { const r = await api.tinyasrTranscribe(wav, lang); lastAsr = { lang: r.lang, detected: r.detected, words: r.words.length, ms: r.ms }; return groupWords(r.words); }
    finally { off(); api.remove(wav).catch(() => {}); }
  }
  const off = onTask('whisper', progress);
  try {
    const json = await api.whisperTranscribe(wav, model, lang);
    const words = parseWhisperJson(json);
    return groupWords(words);
  } finally { off(); api.remove(wav).catch(() => {}); }
}

/** Remove silent stretches (on the source timeline) from the clip. */
export async function cutSilences(edit: EditState, media: Media, minMs: number, progress: (p: number) => void) {
  const env = await speechEnvelope(speechSources(media), progress);
  const ranges = silenceRanges(env, { minMs, padMs: 150 });
  return { segments: removeSrcRanges(edit.segments, ranges), removed: ranges };
}

export function cutFillers(edit: EditState) {
  const words = (edit.captions ?? []).flatMap((c) => c.words ?? []);
  const ranges = fillerRanges(words);
  // also drop the filler words from the caption text
  const captions = (edit.captions ?? []).map((c) => {
    const ws = (c.words ?? []).filter((w) => !ranges.some((r) => w.start >= r.start && w.end <= r.end));
    return { ...c, words: ws, text: ws.length ? ws.map((w) => w.text).join(' ') : c.text };
  }).filter((c) => (c.words?.length ?? 1) > 0);
  return { segments: removeSrcRanges(edit.segments, ranges), captions, removed: ranges.length };
}

export async function translateCaptions(caps: Caption[], target: string): Promise<Caption[]> {
  const out: Caption[] = [];
  const BATCH = 40;
  for (let i = 0; i < caps.length; i += BATCH) {
    const part = caps.slice(i, i + BATCH);
    const content = await api.aiChat(translationPrompt(part.map((c) => c.text), target));
    const lines = parseTranslation(content, part.length);
    if (!lines) throw new Error('The AI reply could not be matched to the caption lines. Try again.');
    // translated lines lose word timing (no per-word highlight)
    part.forEach((c, j) => out.push({ ...c, id: newId('cap'), text: lines[j], words: undefined }));
  }
  return out;
}

/** Captions mapped to the exported program timeline (cuts, speed, intro). */
export function programCaptions(edit: EditState) {
  const intro = introMs(edit);
  return (edit.captions ?? []).map((c) => {
    const a = srcToOut(edit.segments, c.start), b = srcToOut(edit.segments, c.end);
    if (a == null && b == null) return null;
    const s = a ?? b!, e = b ?? a!;
    return { start: intro + s, end: intro + Math.max(e, s + 300), text: c.text };
  }).filter(Boolean) as Array<{ start: number; end: number; text: string }>;
}
export const captionsSrt = (e: EditState) => toSrt(programCaptions(e));
export const captionsVtt = (e: EditState) => toVtt(programCaptions(e));

export async function makeVoiceover(projectDir: string, text: string, voiceId: string, lang: string, atMainOut: number): Promise<VoiceClip> {
  const id = newId('vo');
  const path = joinPath(projectDir, `voiceover-${id}.wav`);
  await api.ttsSpeak(text, voiceId, lang, path);
  const src = await new AudioSource(path).open();
  const durationMs = Math.round(src.durationSec * 1000);
  src.close();
  return { id, path, at: Math.max(0, Math.round(atMainOut)), durationMs, volume: 1, text };
}

/** Chapter timestamps on the program timeline. */
export function programChapters(edit: EditState) {
  const intro = introMs(edit);
  // a chapter at the very start of the clip begins with the intro card (00:00)
  return (edit.chapters ?? []).map((c) => { const o = srcToOut(edit.segments, c.at) ?? 0; return { at: o <= 1 ? 0 : intro + o, title: c.title }; }).sort((a, b) => a.at - b.at);
}

export async function aiDescription(edit: EditState, projectName: string) {
  const transcript = (edit.captions ?? []).map((c) => c.text).join(' ').slice(0, 12000);
  const chapters = chaptersText(programChapters(edit));
  const content = await api.aiChat({
    messages: [
      { role: 'system', content: 'You write YouTube metadata for screen-recorded demo videos. Reply as JSON: {"title": string (<=90 chars), "description": string (2-4 short paragraphs), "tags": string[] (<=12), "chapters": [{"time":"mm:ss","title":string}] }. Keep the language of the transcript (Bangla stays Bangla).' },
      { role: 'user', content: `Project: ${projectName}\nExisting chapter markers:\n${chapters || '(none)'}\nTranscript:\n${transcript || '(no captions)'}` },
    ],
    temperature: 0.5,
  });
  const m = content.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('AI reply was not JSON');
  return JSON.parse(m[0]) as { title: string; description: string; tags: string[]; chapters?: Array<{ time: string; title: string }> };
}

/**
 * AI title/summary/chapters/tags from the caption transcript. Chapter times in
 * the reply are source seconds (the transcript carries source timestamps), so
 * the parsed chapters are source ms like edit.chapters. Throws on a reply with
 * no usable title or chapters so the caller can fall back to local generation.
 */
export async function aiChaptersTitle(edit: EditState, projectName: string, durationMs: number): Promise<ChapterSuggestion> {
  const lines = (edit.captions ?? []).filter((c) => c.text.trim())
    .map((c) => `[${chapterTimestamp(c.start)}] ${c.text.trim()}`);
  // Keep the whole span for long videos: sample lines evenly past the budget.
  const budget = 12000;
  let transcript = lines.join('\n');
  if (transcript.length > budget && lines.length > 1) {
    const keep = Math.max(2, Math.floor(lines.length * budget / transcript.length));
    const picked: string[] = [];
    for (let i = 0; i < keep; i++) picked.push(lines[Math.round(i * (lines.length - 1) / (keep - 1))]);
    transcript = [...new Set(picked)].join('\n').slice(0, budget);
  }
  const content = await api.aiChat({
    messages: [
      { role: 'system', content: 'You write YouTube metadata for screen-recorded demo videos. Reply with JSON only: {"title": string (<=70 chars), "summary": string (2-3 sentences), "chapters": [{"at": number (seconds from the start, using the transcript timestamps), "title": string (<=48 chars)}], "tags": string[] (<=12, no #)}. The first chapter is at 0, chapters are at least 10 seconds apart, at most 20 chapters, and they cover the whole video. Keep the language of the transcript (Bangla stays Bangla).' },
      { role: 'user', content: `Project: ${projectName}\nDuration: ${Math.round(durationMs / 1000)} seconds\nTranscript (source timestamps):\n${transcript || '(no captions)'}` },
    ],
    temperature: 0.5,
  });
  const parsed = parseAiChapterResponse(content, durationMs);
  if (!parsed || (!parsed.title && !parsed.chapters.length)) throw new Error('AI reply had no usable title or chapters');
  return parsed;
}
