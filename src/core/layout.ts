import type { Aspect } from './types';

export const ASPECTS: Record<Aspect, number> = { '16:9': 16 / 9, '9:16': 9 / 16, '1:1': 1, '4:3': 4 / 3, '4:5': 4 / 5 };
export type Resolution = '720p' | '1080p' | '1440p' | '4k';
const SHORT: Record<Resolution, number> = { '720p': 720, '1080p': 1080, '1440p': 1440, '4k': 2160 };

/** Output size in even pixels. The resolution names the shorter side. */
export function outputSize(aspect: Aspect, res: Resolution): { width: number; height: number } {
  const a = ASPECTS[aspect];
  const s = SHORT[res];
  let w: number, h: number;
  if (a >= 1) { h = s; w = s * a; } else { w = s; h = s / a; }
  const even = (v: number) => Math.round(v / 2) * 2;
  return { width: even(w), height: even(h) };
}

export interface Rect { x: number; y: number; w: number; h: number }

/** Where the recorded frame sits inside the output canvas (contain + padding). */
export function contentRect(outW: number, outH: number, videoW: number, videoH: number, padding: number): Rect {
  const pad = Math.min(outW, outH) * Math.max(0, Math.min(0.3, padding));
  const availW = Math.max(1, outW - pad * 2), availH = Math.max(1, outH - pad * 2);
  const va = videoW / Math.max(1, videoH);
  let w = availW, h = availW / va;
  if (h > availH) { h = availH; w = availH * va; }
  return { x: (outW - w) / 2, y: (outH - h) / 2, w, h };
}

/** Scale factor relative to a 1080p-short-side reference, for sizes given "at 1080p". */
export const refScale = (outW: number, outH: number) => Math.min(outW, outH) / 1080;
