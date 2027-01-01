import type { Caption, CaptionWord } from './types';
import { newId } from './zoom';

/** Parse whisper.cpp `-oj` output (ideally run with `-ml 1 -sow` for word-level entries). */
export function parseWhisperJson(json: any, offsetMs = 0): CaptionWord[] {
  const items: any[] = json?.transcription ?? [];
  const words: CaptionWord[] = [];
  for (const it of items) {
    const text = String(it.text ?? '').replace(/\s+/g, ' ');
    const clean = text.trim();
    if (!clean || /^\[.*\]$/.test(clean) || /^\(.*\)$/.test(clean)) continue; // [BLANK_AUDIO], (music)
    const from = Number(it.offsets?.from ?? 0), to = Number(it.offsets?.to ?? from);
    words.push({ start: from + offsetMs, end: Math.max(from, to) + offsetMs, text: clean });
  }
  return words;
}

export interface GroupOptions { maxChars: number; maxMs: number; gapMs: number }
export const DEFAULT_GROUP: GroupOptions = { maxChars: 42, maxMs: 3500, gapMs: 700 };

/** Group words into caption lines by length, duration and pauses. */
export function groupWords(words: CaptionWord[], o: Partial<GroupOptions> = {}): Caption[] {
  const g = { ...DEFAULT_GROUP, ...o };
  const caps: Caption[] = [];
  let cur: CaptionWord[] = [];
  const flush = () => {
    if (!cur.length) return;
    caps.push({ id: newId('cap'), start: cur[0].start, end: cur[cur.length - 1].end, text: joinWords(cur), words: cur });
    cur = [];
  };
  for (const w of words) {
    if (cur.length) {
      const last = cur[cur.length - 1];
      const len = joinWords([...cur, w]).length;
      if (w.start - last.end > g.gapMs || len > g.maxChars || w.end - cur[0].start > g.maxMs || /[.!?।]$/.test(last.text)) flush();
    }
    cur.push(w);
  }
  flush();
  return caps;
}

function joinWords(ws: CaptionWord[]) {
  return ws.map((w) => w.text).join(' ').replace(/\s+([,.!?;:।])/g, '$1').trim();
}

const pad = (n: number, l = 2) => String(Math.floor(n)).padStart(l, '0');
export function fmtSrtTime(ms: number, sep = ',') {
  const t = Math.max(0, Math.round(ms));
  return `${pad(t / 3600000)}:${pad((t / 60000) % 60)}:${pad((t / 1000) % 60)}${sep}${pad(t % 1000, 3)}`;
}

export interface TimedText { start: number; end: number; text: string }
export function toSrt(items: TimedText[]) {
  return items.map((c, i) => `${i + 1}\n${fmtSrtTime(c.start)} --> ${fmtSrtTime(c.end)}\n${c.text}\n`).join('\n');
}
export function toVtt(items: TimedText[]) {
  return 'WEBVTT\n\n' + items.map((c) => `${fmtSrtTime(c.start, '.')} --> ${fmtSrtTime(c.end, '.')}\n${c.text}\n`).join('\n');
}

/** Caption visible at source time t. */
export function captionAt(caps: Caption[] | undefined, t: number) {
  if (!caps) return null;
  for (const c of caps) if (t >= c.start && t <= c.end) return c;
  return null;
}

// Filler words (English + common Bangla hesitations, romanized and Bengali script).
export const FILLERS = ['um', 'umm', 'uh', 'uhh', 'erm', 'er', 'ah', 'hmm', 'mm', 'আম', 'আম্ম', 'উম', 'উম্ম', 'এ্যা', 'এহ', 'আঁ', 'হুম', 'অ্যা'];
export function isFiller(word: string) {
  const w = word.toLowerCase().replace(/[^\p{L}\p{M}]/gu, '');
  return !!w && FILLERS.includes(w);
}
export function fillerRanges(words: CaptionWord[], padMs = 40) {
  return words.filter((w) => isFiller(w.text)).map((w) => ({ start: Math.max(0, w.start - padMs), end: w.end + padMs }));
}

/** Build the OpenAI-compatible request body for translating caption lines (keeps line count). */
export function translationPrompt(lines: string[], targetLang: string) {
  return {
    messages: [
      { role: 'system', content: `You translate video subtitles into ${targetLang}. Reply with a JSON array of strings, one per input line, same order and count. No commentary.` },
      { role: 'user', content: JSON.stringify(lines) },
    ],
    temperature: 0.2,
  };
}
export function parseTranslation(content: string, expected: number): string[] | null {
  const m = content.match(/\[[\s\S]*\]/);
  if (!m) return null;
  try { const arr = JSON.parse(m[0]); if (Array.isArray(arr) && arr.length === expected) return arr.map(String); } catch { /* */ }
  return null;
}
