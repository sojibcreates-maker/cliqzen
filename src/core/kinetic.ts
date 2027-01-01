// Kinetic typography timing (pure): word-by-word animation state for captions.
import type { CaptionWord, KineticStyle } from './types';

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
/** Overshooting ease (back-out) used for pops. */
export const backOut = (k: number, s = 1.9) => { const x = clamp(k) - 1; return 1 + (s + 1) * x * x * x + s * x * x; };

export interface WordState { visible: boolean; alpha: number; scale: number; dy: number; fill: number; active: boolean }

export const POP_MS = 220, BOUNCE_MS = 320, LEAD_MS = 60;

/** Animation state of one word at time t (ms) for a style. dy is in font-size units (negative = up). */
export function kineticState(style: KineticStyle, w: CaptionWord, t: number): WordState {
  const active = t >= w.start && t <= w.end;
  switch (style) {
    case 'pop': {
      const k = (t - (w.start - LEAD_MS)) / POP_MS;
      if (k < 0) return { visible: false, alpha: 0, scale: 0.6, dy: 0, fill: 0, active };
      return { visible: true, alpha: clamp(k * 2), scale: 0.6 + 0.4 * backOut(k), dy: 0, fill: active ? 1 : 0, active };
    }
    case 'bounce': {
      const k = (t - (w.start - LEAD_MS)) / BOUNCE_MS;
      if (k < 0) return { visible: false, alpha: 0, scale: 1, dy: 0.4, fill: 0, active };
      const dy = k < 1 ? -Math.sin(Math.PI * k) * 0.32 * (1 - k * 0.4) + (1 - clamp(k * 3)) * 0.4 : 0;
      return { visible: true, alpha: clamp(k * 3), scale: 1, dy, fill: active ? 1 : 0, active };
    }
    case 'karaoke': {
      const fill = clamp((t - w.start) / Math.max(1, w.end - w.start));
      return { visible: true, alpha: 1, scale: 1, dy: 0, fill, active };
    }
    case 'tiktok': {
      const k = (t - (w.start - LEAD_MS)) / POP_MS;
      return { visible: true, alpha: 1, scale: active ? 1 + 0.18 * (k < 1 ? backOut(clamp(k)) : 1) : 1, dy: 0, fill: t >= w.start ? 1 : 0, active };
    }
    default:
      return { visible: true, alpha: 1, scale: 1, dy: 0, fill: active ? 1 : 0, active };
  }
}

/**
 * TikTok-style chunks: at most `maxWords` words (and maxChars characters) shown at a time, broken at pauses.
 * Returns the chunk visible at t (words keep their own timing), or null between chunks.
 */
export function chunkWords(words: CaptionWord[], maxWords = 3, maxChars = 18, gapMs = 450): CaptionWord[][] {
  const chunks: CaptionWord[][] = [];
  let cur: CaptionWord[] = [];
  for (const w of words) {
    const len = [...cur, w].map((x) => x.text).join(' ').length;
    if (cur.length && (cur.length >= maxWords || len > maxChars || w.start - cur[cur.length - 1].end > gapMs || /[.!?।,]$/.test(cur[cur.length - 1].text))) { chunks.push(cur); cur = []; }
    cur.push(w);
  }
  if (cur.length) chunks.push(cur);
  return chunks;
}
export function chunkAt(chunks: CaptionWord[][], t: number, holdMs = 250): CaptionWord[] | null {
  for (let i = 0; i < chunks.length; i++) {
    const c = chunks[i];
    const end = Math.min(c[c.length - 1].end + holdMs, chunks[i + 1]?.[0].start ?? Infinity);
    if (t >= c[0].start - LEAD_MS && t < end) return c;
  }
  return null;
}

/** Uppercase only scripts that have case (Bangla, Devanagari, Arabic stay as they are). */
export const bigText = (s: string) => (/[a-z]/.test(s) ? s.toUpperCase() : s);
