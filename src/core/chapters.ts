import type { Caption, Chapter } from './types';
import { isFiller } from './captions';

const ts = (ms: number) => {
  const t = Math.floor(ms / 1000), h = Math.floor(t / 3600), m = Math.floor((t % 3600) / 60), s = t % 60;
  return (h ? `${h}:${String(m).padStart(2, '0')}` : `${String(m).padStart(2, '0')}`) + `:${String(s).padStart(2, '0')}`;
};

/** YouTube-style chapter list. YouTube needs the first at 00:00 and >= 3 chapters of >= 10 s. */
export function chaptersText(chapters: Array<{ at: number; title: string }>) {
  const list = [...chapters].sort((a, b) => a.at - b.at);
  if (!list.length) return '';
  if (list[0].at > 0) list.unshift({ at: 0, title: 'Intro' });
  return list.map((c) => `${ts(c.at)} ${c.title}`).join('\n');
}

export function chaptersValidForYouTube(chapters: Array<{ at: number }>, totalMs: number) {
  const list = [...chapters].sort((a, b) => a.at - b.at);
  if (list.length < 3 || list[0].at !== 0) return false;
  for (let i = 0; i < list.length; i++) {
    const end = i + 1 < list.length ? list[i + 1].at : totalMs;
    if (end - list[i].at < 10000) return false;
  }
  return true;
}

export function descriptionTemplate(title: string, chapters: Chapter[] | Array<{ at: number; title: string }>, summary = '') {
  return [title, '', summary || 'In this video:', '', chaptersText(chapters), '', 'Made with Cliqzen'].join('\n').replace(/\n{3,}/g, '\n\n').trim();
}
export { ts as chapterTimestamp };

// ---------------- v1.6: local chapters + title/summary, AI reply parsing ----------------

/** A generated chapter. `at` is source ms (same basis as edit.captions / edit.chapters). */
export interface GeneratedChapter { at: number; title: string }
export interface ChapterSuggestion { title: string; summary: string; chapters: GeneratedChapter[]; tags: string[] }

const MAX_CHAPTERS = 20;
const MIN_CHAPTER_MS = 10000;
const BANGLA = /[ঀ-৿]/;
const SENTENCE_END = /[.!?।…]["'”’)]?\s*$/;

/** Code-point length (Bangla combining marks count too, so caps stay conservative). */
const cpLen = (s: string) => Array.from(s).length;

/** Truncate at a word boundary to at most `cap` code points; never end on a combining mark / virama. */
function capText(s: string, cap: number): string {
  const clean = s.replace(/\s+/g, ' ').trim();
  if (cpLen(clean) <= cap) return clean;
  let out = '';
  for (const w of clean.split(' ')) {
    const next = out ? `${out} ${w}` : w;
    if (cpLen(next) > cap) break;
    out = next;
  }
  if (!out) out = Array.from(clean).slice(0, cap).join('');
  return out.replace(/[\u09CD\u200C\u200D]+$/u, '').replace(/[,;:।.!?…-]+$/u, '').trim();
}

const wordKey = (w: string) => w.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');

// Discourse openers that make poor chapter/title starts (fillers come from captions.isFiller).
const OPENERS = new Set(['so', 'now', 'okay', 'ok', 'well', 'alright', 'right', 'and', 'then', 'আচ্ছা', 'তো', 'এখন', 'তাহলে', 'মানে']);
const GREETINGS = [
  /^(hello|hi|hey)\s+(everyone|everybody|guys|friends|all)\b[\s,!.]*/i,
  /^welcome back\b[\s,!.]*/i,
  /^welcome\s+(everyone|everybody|guys|friends)\b[\s,!.]*/i,
  /^welcome\b[^.!?।]{0,40}?(?=\b(today|in this video|let'?s)\b)/i,
  /^আসসালামু আলাইকুম[\s,!.।]*/,
  /^(হ্যালো|হাই)\s*(সবাইকে|বন্ধুরা|সবাই)?[\s,!.।]*/,
  /^সবাইকে\s+(স্বাগতম|শুভেচ্ছা)[\s,!.।]*/,
];

/** Strip greetings, fillers and discourse openers from the start of a phrase. */
function stripLeading(text: string, openers = true): string {
  let s = text.replace(/\s+/g, ' ').trim();
  for (let i = 0; i < 3; i++) {
    const g = GREETINGS.find((re) => re.test(s));
    if (!g) break;
    const next = s.replace(g, '').trim();
    if (!next) return '';
    s = next;
  }
  const words = s.split(' ');
  while (words.length > 1 && (isFiller(words[0]) || (openers && OPENERS.has(wordKey(words[0]))))) words.shift();
  return words.join(' ');
}

const meaningfulWords = (text: string) =>
  stripLeading(text).split(' ').filter((w) => { const k = wordKey(w); return k && !isFiller(w); });

function sentencesOf(captions: Caption[]): string[] {
  const joined = [...captions].sort((a, b) => a.start - b.start).map((c) => c.text.trim()).filter(Boolean).join(' ');
  return joined.split(/(?<=[.!?।])\s+|\n+/).map((s) => s.trim()).filter(Boolean);
}

/** First meaningful sentence, capped for a YouTube title; falls back to the project name. */
export function suggestTitle(captions: Caption[] | undefined, projectName: string): string {
  for (const raw of sentencesOf(captions ?? [])) {
    const s = stripLeading(raw);
    if (meaningfulWords(s).length >= 3) {
      const title = capText(s.replace(/[.।!?…]+$/u, ''), 70);
      if (title) return title.charAt(0).toUpperCase() + title.slice(1);
    }
  }
  return capText(projectName ?? '', 70) || 'Untitled video';
}

/** First couple of meaningful sentences as a plain summary ('' when there are no captions). */
export function suggestSummary(captions: Caption[] | undefined): string {
  const picked: string[] = [];
  for (const raw of sentencesOf(captions ?? [])) {
    const s = stripLeading(raw, false);
    if (meaningfulWords(s).length < 3) continue;
    const sentence = s.charAt(0).toUpperCase() + s.slice(1);
    picked.push(/[.!?।]$/.test(sentence) ? sentence : `${sentence}.`);
    if (picked.length >= 2 || cpLen(picked.join(' ')) >= 240) break;
  }
  return capText(picked.join(' '), 280);
}

interface Unit { start: number; end: number; text: string }

/** Caption units, split further where a long pause falls between words inside one caption. */
function unitsOf(captions: Caption[]): Unit[] {
  const units: Unit[] = [];
  for (const c of [...captions].sort((a, b) => a.start - b.start)) {
    if (!c.text?.trim() || !Number.isFinite(c.start)) continue;
    const words = (c.words ?? []).filter((w) => w.text?.trim() && Number.isFinite(w.start)).sort((a, b) => a.start - b.start);
    if (!words.length) { units.push({ start: c.start, end: Math.max(c.end, c.start), text: c.text.trim() }); continue; }
    let group = [words[0]];
    const flush = () => units.push({ start: group[0].start, end: Math.max(group[group.length - 1].end, group[0].start), text: group.map((w) => w.text).join(' ').replace(/\s+([,.!?;:।])/g, '$1') });
    for (const w of words.slice(1)) {
      if (w.start - group[group.length - 1].end >= 2500) { flush(); group = [w]; } else group.push(w);
    }
    flush();
  }
  return units;
}

function sectionTitle(units: Unit[], index: number): string {
  const joined = units.map((u) => u.text).join(' ');
  const firstSentence = joined.split(/(?<=[.!?।])\s+/)[0] ?? joined;
  const source = meaningfulWords(firstSentence).length >= 2 ? firstSentence : joined;
  const words = meaningfulWords(source).slice(0, 6);
  const title = capText(words.join(' ').replace(/[,;:।.!?…]+$/u, ''), 48);
  if (title) return title.charAt(0).toUpperCase() + title.slice(1);
  if (BANGLA.test(joined)) return index === 0 ? 'ভূমিকা' : `অংশ ${index + 1}`;
  return index === 0 ? 'Intro' : `Part ${index + 1}`;
}

/** Sort/clamp, force a 00:00 start, merge sections under 10 s and cap the count. */
function normalizeChapters(list: GeneratedChapter[], durationMs: number): GeneratedChapter[] {
  const dur = durationMs > 0 ? durationMs : Infinity;
  let out = list
    .filter((c) => Number.isFinite(c.at))
    .map((c) => ({ at: Math.round(Math.min(Math.max(0, c.at), dur)), title: capText(c.title ?? '', 48) || 'Intro' }))
    .sort((a, b) => a.at - b.at);
  if (!out.length) return [];
  if (out[0].at > 0) {
    if (out[0].at <= 15000) out[0] = { ...out[0], at: 0 };
    else out.unshift({ at: 0, title: BANGLA.test(out[0].title) ? 'ভূমিকা' : 'Intro' });
  }
  const merged: GeneratedChapter[] = [out[0]];
  for (const c of out.slice(1)) if (c.at - merged[merged.length - 1].at >= MIN_CHAPTER_MS) merged.push(c);
  out = merged;
  while (out.length > 1 && durationMs > 0 && durationMs - out[out.length - 1].at < MIN_CHAPTER_MS) out.pop();
  while (out.length > MAX_CHAPTERS) {
    // Drop the boundary whose shorter neighbouring section is smallest (never the first).
    let drop = 1, best = Infinity;
    for (let i = 1; i < out.length; i++) {
      const span = Math.min(out[i].at - out[i - 1].at, (i + 1 < out.length ? out[i + 1].at : durationMs || out[i].at + MIN_CHAPTER_MS) - out[i].at);
      if (span < best) { best = span; drop = i; }
    }
    out.splice(drop, 1);
  }
  return out;
}

const TRANSITIONS = [
  "now let's", 'now lets', 'next', 'moving on', 'after that', 'step two', 'step three', 'step four', 'step five',
  'এরপর', 'এবার', 'পরের ধাপ', 'তারপর', 'দ্বিতীয় ধাপ', 'তৃতীয় ধাপ',
];

/**
 * Chapters from captions alone (no AI key): split at long pauses and transition
 * phrases, otherwise every ~45–90 s at a sentence boundary. Times are source ms,
 * the first chapter is at 0, sections under 10 s are merged. [] with no captions.
 */
export function generateLocalChapters(captions: Caption[] | undefined, durationMs: number): GeneratedChapter[] {
  const units = unitsOf(captions ?? []);
  if (!units.length) return [];
  const dur = durationMs > 0 ? durationMs : units[units.length - 1].end;
  const target = Math.min(90000, Math.max(45000, dur / 20));
  const sections: Unit[][] = [[units[0]]];
  for (let i = 1; i < units.length; i++) {
    const prev = units[i - 1], unit = units[i];
    const section = sections[sections.length - 1];
    const elapsed = unit.start - section[0].start;
    const gap = unit.start - prev.end;
    const sentenceEnd = SENTENCE_END.test(prev.text);
    const head = unit.text.toLowerCase().replace(/^[^\p{L}]+/u, '');
    const split =
      elapsed >= MIN_CHAPTER_MS && dur - unit.start >= MIN_CHAPTER_MS && (
        gap >= 3000 ||
        (gap >= 2000 && elapsed >= target * 0.66 && sentenceEnd) ||
        (elapsed >= 30000 && TRANSITIONS.some((p) => head.startsWith(p))) ||
        (elapsed >= target && sentenceEnd) ||
        elapsed >= 90000
      );
    if (split) sections.push([unit]); else section.push(unit);
  }
  const chapters = sections.map((section, i) => ({ at: i === 0 ? 0 : section[0].start, title: sectionTitle(section, i) }));
  return normalizeChapters(chapters, dur);
}

export interface DescriptionInput {
  title: string;
  summary?: string;
  /** Chapters in program (exported-video) time — map source chapters before passing them in. */
  chapters?: Array<{ at: number; title: string }>;
  tags?: string[];
}

const cleanTags = (tags: unknown): string[] => {
  const raw = Array.isArray(tags) ? tags : typeof tags === 'string' ? tags.split(/[,\n]/) : [];
  const seen = new Set<string>(), out: string[] = [];
  for (const t of raw) {
    const tag = String(t).trim().replace(/^#+/, '').replace(/[^\p{L}\p{M}\p{N}_]+/gu, '');
    if (!tag || seen.has(tag.toLowerCase())) continue;
    seen.add(tag.toLowerCase());
    out.push(tag);
    if (out.length >= 12) break;
  }
  return out;
};

/** YouTube-ready description: summary (title as fallback), chapter list, hashtags. */
export function buildDescription({ title, summary, chapters, tags }: DescriptionInput): string {
  const head = (summary ?? '').trim() || (title ?? '').trim();
  const list = chapters?.length ? chaptersText(chapters) : '';
  const hashtags = cleanTags(tags).map((t) => `#${t}`).join(' ');
  return [head, list, hashtags, 'Made with Cliqzen'].filter(Boolean).join('\n\n').trim();
}

/** Parse an AI chapter time: "mm:ss" / "h:mm:ss" / "1m30s" string, or a number
 *  (seconds, unless it is clearly milliseconds for the given duration). Returns ms. */
function parseAiTime(v: unknown, durationMs: number): number | null {
  if (typeof v === 'string') {
    const s = v.trim();
    const clock = s.match(/^(?:(\d+):)?([0-5]?\d):([0-5]?\d(?:\.\d+)?)$/);
    if (clock) return Math.round(((Number(clock[1] ?? 0) * 60 + Number(clock[2])) * 60 + Number(clock[3])) * 1000);
    const units = s.match(/^(?:(\d+(?:\.\d+)?)\s*h)?\s*(?:(\d+(?:\.\d+)?)\s*m(?:in)?)?\s*(?:(\d+(?:\.\d+)?)\s*s)?$/i);
    if (units && (units[1] || units[2] || units[3])) return Math.round((Number(units[1] ?? 0) * 3600 + Number(units[2] ?? 0) * 60 + Number(units[3] ?? 0)) * 1000);
    if (!/^\d+(?:\.\d+)?$/.test(s)) return null;
    v = Number(s);
  }
  if (typeof v !== 'number' || !Number.isFinite(v)) return null;
  const clearlyMs = durationMs > 0 ? v > (durationMs / 1000) * 4 : v > 6 * 3600;
  return Math.round(clearlyMs ? v : v * 1000);
}

/** First balanced {...} object in the text that parses as JSON (tolerates fences/prose). */
function extractJsonObject(content: string): Record<string, unknown> | null {
  for (let i = content.indexOf('{'); i >= 0; i = content.indexOf('{', i + 1)) {
    let depth = 0, inString = false, escaped = false;
    for (let j = i; j < content.length; j++) {
      const ch = content[j];
      if (inString) {
        if (escaped) escaped = false;
        else if (ch === '\\') escaped = true;
        else if (ch === '"') inString = false;
        continue;
      }
      if (ch === '"') inString = true;
      else if (ch === '{') depth++;
      else if (ch === '}' && --depth === 0) {
        try {
          const parsed = JSON.parse(content.slice(i, j + 1));
          if (parsed && typeof parsed === 'object' && !Array.isArray(parsed)) return parsed;
        } catch { /* keep scanning */ }
        break;
      }
    }
  }
  return null;
}

/**
 * Parse the AI reply {title, summary, chapters:[{at,title}], tags} tolerantly:
 * code fences and surrounding prose are fine, `description` counts as summary,
 * chapter times are clamped to [0, durationMs], sorted, merged under 10 s and
 * forced to start at 0. Returns null when no JSON object can be found; an
 * object with no usable fields returns empty fields so callers can fall back.
 */
export function parseAiChapterResponse(content: unknown, durationMs = 0): ChapterSuggestion | null {
  const obj = typeof content === 'string' ? extractJsonObject(content)
    : content && typeof content === 'object' && !Array.isArray(content) ? content as Record<string, unknown> : null;
  if (!obj) return null;
  const rawChapters = Array.isArray(obj.chapters) ? obj.chapters : [];
  const chapters: GeneratedChapter[] = [];
  rawChapters.forEach((entry, i) => {
    if (!entry || typeof entry !== 'object') return;
    const e = entry as Record<string, unknown>;
    const at = parseAiTime(e.at ?? e.time ?? e.start ?? e.timestamp, durationMs);
    if (at == null) return;
    const title = capText(String(e.title ?? e.name ?? e.label ?? ''), 48) || `Part ${i + 1}`;
    chapters.push({ at, title });
  });
  return {
    title: capText(String(obj.title ?? ''), 70),
    summary: capText(String(obj.summary ?? obj.description ?? ''), 2000),
    chapters: normalizeChapters(chapters, durationMs),
    tags: cleanTags(obj.tags),
  };
}
