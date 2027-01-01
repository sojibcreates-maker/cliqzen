// Clip-based recording with retakes (pure parts): segment bookkeeping and telemetry stitching.
import type { Telemetry } from './types';

export interface TakeInfo { id: string; folder: string; durationMs: number; createdAt: string; files: string[] }

/** Replace the take at `index` (a retake) or append. Returns a new list. */
export function putTake(takes: TakeInfo[], take: TakeInfo, index: number | null): TakeInfo[] {
  if (index == null || index < 0 || index >= takes.length) return [...takes, take];
  return takes.map((t, i) => (i === index ? take : t));
}
export function moveTake(takes: TakeInfo[], from: number, to: number): TakeInfo[] {
  const out = [...takes]; const [x] = out.splice(from, 1); out.splice(Math.max(0, Math.min(out.length, to)), 0, x); return out;
}
/** Start offset (ms) of each take in the stitched recording. */
export function takeOffsets(takes: Array<{ durationMs: number }>) {
  const out: number[] = []; let acc = 0;
  for (const t of takes) { out.push(acc); acc += Math.max(0, t.durationMs); }
  return { offsets: out, total: acc };
}
/** Stitch per-take telemetry into one, shifting times by each take's offset. */
export function concatTelemetry(parts: Array<{ tel: Telemetry | null; durationMs: number }>): Telemetry | null {
  const withTel = parts.filter((p) => p.tel);
  if (!withTel.length) return null;
  const { offsets, total } = takeOffsets(parts);
  const first = withTel[0].tel!;
  const out: Telemetry = { version: 1, bounds: first.bounds, samples: [], clicks: [], markers: [], keys: [], keyEvents: [], cursorHidden: parts.every((p) => !p.tel || p.tel.cursorHidden), cursorMapped: parts.every((p) => !p.tel || p.tel.cursorMapped), durationMs: total, windowRects: [] };
  parts.forEach((p, i) => {
    const o = offsets[i], tel = p.tel; if (!tel) return;
    const inTake = (t: number) => t >= 0 && t <= p.durationMs;
    out.samples.push(...tel.samples.filter((s) => inTake(s.t)).map((s) => ({ ...s, t: s.t + o })));
    out.clicks.push(...tel.clicks.filter((s) => inTake(s.t)).map((s) => ({ ...s, t: s.t + o })));
    out.markers.push(...tel.markers.filter(inTake).map((t) => t + o));
    out.keys!.push(...(tel.keys ?? []).filter(inTake).map((t) => t + o));
    out.keyEvents!.push(...(tel.keyEvents ?? []).filter((k) => inTake(k.t)).map((k) => ({ ...k, t: k.t + o })));
    out.windowRects!.push(...(tel.windowRects ?? []).map((r) => ({ ...r, t: r.t + o })));
  });
  return out;
}
