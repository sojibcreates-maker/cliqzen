// v1.6 mistake / retake markers: pressed during recording (Ctrl+Shift+M) when a take goes
// wrong. In the editor each mark becomes a cut range — from the start of the flubbed
// utterance (the first caption word after the previous pause) to just after the mark —
// so "Cut marked mistakes" removes the bad take and keeps the retake that follows.
import type { Caption } from './types';

export interface MistakeCutOptions {
  /** No usable pause / no captions: cut this far back from the mark. */
  fallbackMs?: number;
  /** Cut ends this far after the mark (the speaker usually stops right after pressing). */
  tailMs?: number;
  /** A gap between caption words at least this long counts as an utterance pause. */
  minPauseMs?: number;
  /** Never reach back further than this looking for a pause (then use the fallback). */
  maxLookbackMs?: number;
}

export const MISTAKE_DEFAULTS = { fallbackMs: 5000, tailMs: 300, minPauseMs: 350, maxLookbackMs: 20000 } as const;

/** Clean a stored mistake list: finite, non-negative, rounded, sorted, near-duplicates merged. */
export function normalizeMistakes(list: unknown): number[] {
  if (!Array.isArray(list)) return [];
  const sorted = list
    .filter((v): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0)
    .map((v) => Math.round(v))
    .sort((a, b) => a - b);
  const out: number[] = [];
  for (const t of sorted) if (!out.length || t - out[out.length - 1] > 250) out.push(t);
  return out;
}

interface Unit { start: number; end: number }

/** Caption words when available, else whole captions as the timing units. */
function units(captions: Caption[] | undefined): Unit[] {
  if (!captions?.length) return [];
  const words: Unit[] = [];
  for (const c of captions) for (const w of c.words ?? []) {
    if (Number.isFinite(w.start) && Number.isFinite(w.end) && w.end >= w.start) words.push({ start: w.start, end: w.end });
  }
  const src = words.length ? words : captions.filter((c) => Number.isFinite(c.start) && c.end >= c.start).map((c) => ({ start: c.start, end: c.end }));
  return src.sort((a, b) => a.start - b.start);
}

/**
 * Start of the flubbed utterance: the first word after the last real pause before the mark.
 * The pause itself is kept, so the retake still has a natural breath before it.
 * Returns null when there is no pause within reach (caller uses the fixed fallback).
 */
function utteranceStart(us: Unit[], mark: number, minPauseMs: number, maxLookbackMs: number): number | null {
  for (let i = us.length - 1; i > 0; i--) {
    const start = us[i].start;
    if (start >= mark) continue; // the flub started before the press
    if (mark - start > maxLookbackMs) return null;
    if (start - us[i - 1].end >= minPauseMs) return start;
  }
  // speech starts at the very first word and the mark is soon after: cut from there
  if (us.length && us[0].start < mark && mark - us[0].start <= maxLookbackMs) return us[0].start;
  return null;
}

/**
 * Source ranges to remove for the given mistake marks: merged, clamped to
 * [0, durationMs], empty ranges dropped. Feed straight into removeSrcRanges().
 */
export function mistakeCutRanges(
  mistakes: number[] | undefined,
  captions: Caption[] | undefined,
  durationMs: number,
  opts: MistakeCutOptions = {},
): Array<{ start: number; end: number }> {
  const { fallbackMs, tailMs, minPauseMs, maxLookbackMs } = { ...MISTAKE_DEFAULTS, ...opts };
  const dur = Math.max(0, durationMs || 0);
  const us = units(captions);
  const ranges: Array<{ start: number; end: number }> = [];
  for (const mark of normalizeMistakes(mistakes)) {
    const fromPause = us.length ? utteranceStart(us, mark, minPauseMs, maxLookbackMs) : null;
    const start = Math.max(0, Math.min(dur, fromPause ?? mark - fallbackMs));
    const end = Math.max(0, Math.min(dur, mark + tailMs));
    if (end > start) ranges.push({ start: Math.round(start), end: Math.round(end) });
  }
  ranges.sort((a, b) => a.start - b.start);
  const merged: Array<{ start: number; end: number }> = [];
  for (const r of ranges) {
    const last = merged[merged.length - 1];
    if (last && r.start <= last.end) last.end = Math.max(last.end, r.end);
    else merged.push({ ...r });
  }
  return merged;
}
