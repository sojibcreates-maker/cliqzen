import type { Segment } from './types';
import { newId } from './zoom';

export const MIN_SPEED = 0.25;
export const MAX_SPEED = 4;
export const MIN_SEGMENT_MS = 50;

export const segOutLen = (s: Segment) => (s.freeze ? Math.max(0, s.holdMs ?? 0) : (s.srcEnd - s.srcStart) / s.speed);

export function initialSegments(durationMs: number): Segment[] {
  return [{ id: newId('seg'), srcStart: 0, srcEnd: Math.max(0, Math.round(durationMs)), speed: 1 }];
}

export function outputDuration(segs: Segment[]): number {
  return segs.reduce((s, g) => s + segOutLen(g), 0);
}

/** Start time of each segment on the output timeline. */
export function segmentOutStarts(segs: Segment[]): number[] {
  const out: number[] = [];
  let acc = 0;
  for (const s of segs) { out.push(acc); acc += segOutLen(s); }
  return out;
}

export interface SrcPos { src: number; index: number; speed: number; freeze?: boolean; clip?: string }

/** Map output time -> source time. Clamps to the ends. */
export function outToSrc(segs: Segment[], tOut: number): SrcPos {
  if (!segs.length) return { src: 0, index: -1, speed: 1 };
  let acc = 0;
  for (let i = 0; i < segs.length; i++) {
    const s = segs[i];
    const len = segOutLen(s);
    if (tOut < acc + len || i === segs.length - 1) {
      const local = Math.max(0, Math.min(len, tOut - acc));
      if (s.freeze) return { src: s.srcStart, index: i, speed: 0, freeze: true, clip: s.clip };
      return { src: s.srcStart + local * s.speed, index: i, speed: s.speed, clip: s.clip };
    }
    acc += len;
  }
  return { src: segs[0].srcStart, index: 0, speed: segs[0].speed };
}

/** Map source time -> output time, or null when that source time was cut. */
export function srcToOut(segs: Segment[], tSrc: number, clip?: string): number | null {
  let acc = 0;
  for (const s of segs) {
    if ((s.clip ?? undefined) === clip && !s.freeze && tSrc >= s.srcStart && tSrc <= s.srcEnd) return acc + (tSrc - s.srcStart) / s.speed;
    acc += segOutLen(s);
  }
  return null;
}

/** Output-timeline ranges covered by a source range (a range may be split by cuts). */
export function srcRangeToOut(segs: Segment[], a: number, b: number, includeFreeze = true, clip?: string): Array<[number, number]> {
  const res: Array<[number, number]> = [];
  let acc = 0;
  for (const s of segs) {
    if ((s.clip ?? undefined) !== clip) { acc += segOutLen(s); continue; }
    if (s.freeze) { if (includeFreeze && s.srcStart >= a && s.srcStart <= b) res.push([acc, acc + segOutLen(s)]); acc += segOutLen(s); continue; }
    const lo = Math.max(a, s.srcStart), hi = Math.min(b, s.srcEnd);
    if (hi > lo) res.push([acc + (lo - s.srcStart) / s.speed, acc + (hi - s.srcStart) / s.speed]);
    acc += segOutLen(s);
  }
  return res;
}

/** Split the segment under output time t. */
export function splitAt(segs: Segment[], tOut: number): Segment[] {
  const p = outToSrc(segs, tOut);
  if (p.index < 0) return segs;
  const s = segs[p.index];
  if (s.freeze) return segs;
  if (p.src - s.srcStart < MIN_SEGMENT_MS || s.srcEnd - p.src < MIN_SEGMENT_MS) return segs;
  const a: Segment = { ...s, srcEnd: p.src };
  const b: Segment = { ...s, id: newId('seg'), srcStart: p.src };
  return [...segs.slice(0, p.index), a, b, ...segs.slice(p.index + 1)];
}

/** Remove the output range [aOut, bOut]. */
export function deleteRange(segs: Segment[], aOut: number, bOut: number): Segment[] {
  if (bOut < aOut) [aOut, bOut] = [bOut, aOut];
  const res: Segment[] = [];
  let acc = 0;
  for (const s of segs) {
    const len = segOutLen(s);
    const sOut = acc, eOut = acc + len;
    acc = eOut;
    if (bOut <= sOut || aOut >= eOut) { res.push(s); continue; }
    if (s.freeze) {
      const keep = len - (Math.min(bOut, eOut) - Math.max(aOut, sOut));
      if (keep >= MIN_SEGMENT_MS) res.push({ ...s, holdMs: keep });
      continue;
    }
    if (aOut > sOut) res.push({ ...s, srcEnd: s.srcStart + (aOut - sOut) * s.speed });
    if (bOut < eOut) res.push({ ...s, id: newId('seg'), srcStart: s.srcStart + (bOut - sOut) * s.speed });
  }
  const kept = res.filter((s) => s.freeze || s.srcEnd - s.srcStart >= MIN_SEGMENT_MS);
  return kept.some((s) => !s.freeze) ? kept : segs; // never delete everything
}

export function deleteSegment(segs: Segment[], id: string): Segment[] {
  const next = segs.filter((s) => s.id !== id);
  return next.some((s) => !s.freeze) ? next : segs;
}

/** Insert a freeze-frame of `holdMs` at output time t (the frame shown is the one at t). */
export function addFreeze(segs: Segment[], tOut: number, holdMs: number): Segment[] {
  const p = outToSrc(segs, tOut);
  if (p.index < 0 || p.freeze) return segs;
  const split = splitAt(segs, tOut);
  const starts = segmentOutStarts(split);
  // index of the segment that now starts at tOut (or the one containing it)
  let at = split.findIndex((s, i) => !s.freeze && Math.abs(starts[i] - tOut) < 1 && s.srcStart === p.src);
  if (at < 0) at = p.index + 1;
  const f: Segment = { id: newId('frz'), srcStart: p.src, srcEnd: p.src, speed: 1, freeze: true, holdMs: Math.max(100, holdMs) };
  return [...split.slice(0, at), f, ...split.slice(at)];
}

/** Remove the given SOURCE ranges from the clip (used by silence / filler cutting). */
export function removeSrcRanges(segs: Segment[], ranges: Array<{ start: number; end: number }>): Segment[] {
  let out = segs;
  const sorted = [...ranges].sort((a, b) => b.start - a.start); // back to front keeps earlier output times valid
  for (const r of sorted) {
    const parts = srcRangeToOut(out, r.start, r.end, false);
    for (let i = parts.length - 1; i >= 0; i--) out = deleteRange(out, parts[i][0], parts[i][1]);
  }
  return out;
}

export function setSpeed(segs: Segment[], id: string, speed: number): Segment[] {
  const sp = Math.max(MIN_SPEED, Math.min(MAX_SPEED, speed));
  return segs.map((s) => (s.id === id ? { ...s, speed: sp } : s));
}

/** Trim the whole clip: move the first segment's start / last segment's end (in source ms). */
export function trimEdges(segs: Segment[], srcStart: number | null, srcEnd: number | null, durationMs: number): Segment[] {
  if (!segs.length) return segs;
  const out = segs.map((s) => ({ ...s }));
  if (srcStart != null && !out[0].freeze) {
    const first = out[0];
    first.srcStart = Math.max(0, Math.min(srcStart, first.srcEnd - MIN_SEGMENT_MS));
  }
  if (srcEnd != null && !out[out.length - 1].freeze) {
    const last = out[out.length - 1];
    last.srcEnd = Math.min(durationMs, Math.max(srcEnd, last.srcStart + MIN_SEGMENT_MS));
  }
  return out;
}

/** Resize one segment's edge (in source ms), bounded by its neighbours. */
export function resizeSegment(segs: Segment[], id: string, edge: 'start' | 'end', src: number, durationMs: number): Segment[] {
  const i = segs.findIndex((s) => s.id === id);
  if (i < 0) return segs;
  const out = segs.map((s) => ({ ...s }));
  const s = out[i];
  if (s.freeze) {
    // dragging a freeze edge changes its hold length
    const delta = edge === 'end' ? src - s.srcEnd : s.srcStart - src;
    s.holdMs = Math.max(100, (s.holdMs ?? 1000) + delta);
    return out;
  }
  if (edge === 'start') {
    const lo = i > 0 && !out[i - 1].freeze && (out[i - 1].clip ?? undefined) === (s.clip ?? undefined) ? out[i - 1].srcEnd : 0;
    s.srcStart = Math.max(lo, Math.min(src, s.srcEnd - MIN_SEGMENT_MS));
  } else {
    const hi = i < out.length - 1 && !out[i + 1].freeze && (out[i + 1].clip ?? undefined) === (s.clip ?? undefined) ? out[i + 1].srcStart : durationMs;
    s.srcEnd = Math.min(hi, Math.max(src, s.srcStart + MIN_SEGMENT_MS));
  }
  return out;
}

/** Iterate output frame times and their mapped source times. */
export function* frameTimes(segs: Segment[], fps: number): Generator<{ i: number; out: number; src: number }> {
  const total = outputDuration(segs);
  const n = Math.max(1, Math.floor((total / 1000) * fps));
  for (let i = 0; i < n; i++) {
    const out = (i * 1000) / fps;
    yield { i, out, src: outToSrc(segs, out).src };
  }
}
