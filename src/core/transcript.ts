// Text-based editing: the transcript (whisper word timestamps) drives cuts on the source timeline.
import type { Caption, CaptionWord, Segment } from './types';
import { removeSrcRanges, srcToOut, MIN_SEGMENT_MS } from './timeline';
import { newId } from './zoom';

export interface TWord extends CaptionWord {
  i: number; capId: string; sentenceEnd: boolean;
  /** Index of this word within its own caption's word list (for editCaptionWord). */
  wi: number;
}

/** Flatten captions into an indexed word list (captions without word timing get synthesized timing). */
export function transcriptWords(caps: Caption[] | undefined): TWord[] {
  const out: TWord[] = [];
  for (const c of caps ?? []) {
    const ws = c.words?.length ? c.words : synthWords(c);
    ws.forEach((w, j) => out.push({ ...w, i: out.length, capId: c.id, wi: j, sentenceEnd: /[.!?।]$/.test(w.text) || j === ws.length - 1 }));
  }
  return out;
}

/** Join word texts back into a caption line (same rule as groupWords in captions.ts). */
export function joinCaptionWords(ws: CaptionWord[]) {
  return ws.map((w) => w.text).join(' ').replace(/\s+([,.!?;:।])/g, '$1').trim();
}

/**
 * Replace one word's text inside a caption, keeping every timing untouched.
 * - `newText` is trimmed and internal whitespace collapsed (so "going to" can replace "gonna").
 * - Empty `newText` deletes the word but keeps the caption (undo restores it).
 * - Sentence punctuation stored on the old word (e.g. "world.") is carried over when the
 *   replacement has none, so fixing a typo never drops the full stop / দাঁড়ি.
 * - Captions without word timing get their synthesized words materialised first, so the
 *   edited word keeps the timing the transcript showed.
 * - caption.text is rebuilt from the words; other captions keep their identity.
 * - Unknown caption id / out-of-range index / unchanged text: returns `captions` as-is.
 */
export function editCaptionWord(captions: Caption[], captionId: string, wordIndex: number, newText: string): Caption[] {
  const ci = captions.findIndex((c) => c.id === captionId);
  if (ci < 0) return captions;
  const cap = captions[ci];
  const base = cap.words?.length ? cap.words : synthWords(cap);
  if (wordIndex < 0 || wordIndex >= base.length) return captions;
  const old = base[wordIndex];
  let text = newText.replace(/\s+/g, ' ').trim();
  if (text) {
    const punct = old.text.match(/[,.!?;:।]+$/)?.[0];
    if (punct && !/[,.!?;:।]$/.test(text)) text += punct;
  }
  if (text === old.text) return captions;
  const words = text
    ? base.map((w, j) => (j === wordIndex ? { ...w, text } : w))
    : base.filter((_, j) => j !== wordIndex);
  const next = captions.slice();
  next[ci] = { ...cap, words, text: joinCaptionWords(words) };
  return next;
}

/** Distribute a caption's duration over its words by character count (translated / hand-typed captions). */
export function synthWords(c: { start: number; end: number; text: string }): CaptionWord[] {
  const parts = c.text.split(/\s+/).filter(Boolean);
  if (!parts.length) return [];
  const weights = parts.map((p) => Math.max(1, [...p].length) + 1);
  const total = weights.reduce((a, b) => a + b, 0);
  const span = Math.max(1, c.end - c.start);
  let acc = c.start;
  return parts.map((p, i) => {
    const d = (weights[i] / total) * span;
    const w = { start: Math.round(acc), end: Math.round(acc + d), text: p };
    acc += d;
    return w;
  });
}

/** A word is "cut" when its middle no longer maps to the output timeline. */
export function isWordCut(segs: Segment[], w: CaptionWord) {
  return srcToOut(segs, (w.start + w.end) / 2) == null;
}

/**
 * Source ranges to remove for the selected word indices. Contiguous selections become one range;
 * a range swallows half of the pause on each side (capped at padMs) so cuts don't leave gaps or clip words.
 */
export function wordCutRanges(words: CaptionWord[], selected: Iterable<number>, padMs = 120): Array<{ start: number; end: number }> {
  const idx = [...new Set(selected)].filter((i) => i >= 0 && i < words.length).sort((a, b) => a - b);
  const runs: Array<[number, number]> = [];
  for (const i of idx) {
    const last = runs[runs.length - 1];
    if (last && i === last[1] + 1) last[1] = i; else runs.push([i, i]);
  }
  return runs.map(([a, b]) => {
    const prev = words[a - 1], next = words[b + 1];
    const lead = prev ? Math.min(padMs, Math.max(0, (words[a].start - prev.end) / 2)) : padMs;
    const tail = next ? Math.min(padMs, Math.max(0, (next.start - words[b].end) / 2)) : padMs;
    return { start: Math.max(0, Math.round(words[a].start - lead)), end: Math.round(words[b].end + tail) };
  });
}

/** Cut the selected words out of the clip. */
export function cutWords(segs: Segment[], words: CaptionWord[], selected: Iterable<number>, padMs = 120): Segment[] {
  return removeSrcRanges(segs, wordCutRanges(words, selected, padMs));
}

/**
 * Put a source range back into the clip (restore struck-through words). The new piece is clipped
 * against what is already kept, inserted in source order and merged with touching 1× neighbours.
 */
export function restoreSrcRange(segs: Segment[], start: number, end: number, durationMs = Infinity): Segment[] {
  const a = Math.max(0, start), b = Math.min(durationMs, end);
  if (b - a < MIN_SEGMENT_MS / 2) return segs;
  // pieces of [a,b] not covered by existing (non-freeze) segments
  let free: Array<[number, number]> = [[a, b]];
  for (const s of segs) {
    if (s.freeze) continue;
    const next: Array<[number, number]> = [];
    for (const [x, y] of free) {
      if (s.srcEnd <= x || s.srcStart >= y) { next.push([x, y]); continue; }
      if (s.srcStart > x) next.push([x, s.srcStart]);
      if (s.srcEnd < y) next.push([s.srcEnd, y]);
    }
    free = next;
  }
  let out = [...segs];
  for (const [x, y] of free) {
    if (y - x < 1) continue;
    const seg: Segment = { id: newId('seg'), srcStart: x, srcEnd: y, speed: 1 };
    // insert before the first non-freeze segment that starts after it
    let at = out.findIndex((s) => !s.freeze && s.srcStart >= y);
    if (at < 0) at = out.length;
    out.splice(at, 0, seg);
  }
  return mergeTouching(out);
}

/** Merge neighbouring segments that continue each other at the same speed. */
export function mergeTouching(segs: Segment[]): Segment[] {
  const out: Segment[] = [];
  for (const s of segs) {
    const p = out[out.length - 1];
    if (p && !p.freeze && !s.freeze && p.speed === s.speed && Math.abs(p.srcEnd - s.srcStart) < 1) out[out.length - 1] = { ...p, srcEnd: s.srcEnd };
    else out.push(s);
  }
  return out;
}

/** Index ranges of whole sentences containing the given word. */
export function sentenceOf(words: TWord[], i: number): [number, number] {
  let a = i, b = i;
  while (a > 0 && !words[a - 1].sentenceEnd) a--;
  while (b < words.length - 1 && !words[b].sentenceEnd) b++;
  return [a, b];
}
