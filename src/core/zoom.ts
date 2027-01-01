import type { ClickEvent, ZoomRegion } from './types';
import { springStep, clamp, lerp } from './spring';
import type { Point } from './cursor';

export const ZOOM_SETTLE_MS = 850;
export const MIN_DEPTH = 1.25;
export const MAX_DEPTH = 4;

export interface AutoZoomOptions {
  /** Clicks closer than this in time (ms) can share a zoom. */
  clusterGapMs: number;
  /** ...and closer than this in normalized distance. */
  clusterDistance: number;
  /** Zoom starts this long before the first click. */
  leadMs: number;
  /** Zoom holds this long after the last click. */
  holdMs: number;
  /** Regions closer than this are merged (avoids a zoom-out/in dip). */
  mergeGapMs: number;
  minDepth: number;
  maxDepth: number;
  durationMs: number;
}

export const DEFAULT_AUTOZOOM: AutoZoomOptions = {
  clusterGapMs: 2200,
  clusterDistance: 0.28,
  leadMs: 650,
  holdMs: 1600,
  mergeGapMs: 900,
  minDepth: 1.5,
  maxDepth: 2.5,
  durationMs: Infinity,
};

let idCounter = 0;
export const newId = (p = 'id') => `${p}_${Date.now().toString(36)}_${(idCounter++).toString(36)}`;

/** Depth from how spread out the clicks of a cluster are: tight => deep, wide => shallow. */
export function depthForSpread(spread: number, minDepth: number, maxDepth: number): number {
  // spread is the max distance from centroid (normalized). 0 => maxDepth, >=0.3 => minDepth.
  const k = clamp(spread / 0.3, 0, 1);
  return Math.round(lerp(maxDepth, minDepth, k) * 100) / 100;
}

/** Group clicks into clusters (sorted by time). */
export function clusterClicks(clicks: ClickEvent[], gapMs: number, dist: number): ClickEvent[][] {
  const sorted = [...clicks].sort((a, b) => a.t - b.t);
  const clusters: ClickEvent[][] = [];
  for (const c of sorted) {
    const cur = clusters[clusters.length - 1];
    if (cur) {
      const last = cur[cur.length - 1];
      const cx = cur.reduce((s, p) => s + p.x, 0) / cur.length;
      const cy = cur.reduce((s, p) => s + p.y, 0) / cur.length;
      if (c.t - last.t <= gapMs && Math.hypot(c.x - cx, c.y - cy) <= dist) { cur.push(c); continue; }
    }
    clusters.push([c]);
  }
  return clusters;
}

/** Generate zoom regions from clicks (and optional manual markers treated as clicks at the cursor). */
export function autoZoom(clicks: ClickEvent[], opts: Partial<AutoZoomOptions> = {}): ZoomRegion[] {
  const o = { ...DEFAULT_AUTOZOOM, ...opts };
  const clusters = clusterClicks(clicks, o.clusterGapMs, o.clusterDistance);
  const raw = clusters.map((cl) => {
    const cx = cl.reduce((s, p) => s + p.x, 0) / cl.length;
    const cy = cl.reduce((s, p) => s + p.y, 0) / cl.length;
    const spread = Math.max(...cl.map((p) => Math.hypot(p.x - cx, p.y - cy)));
    return {
      start: Math.max(0, cl[0].t - o.leadMs),
      end: cl[cl.length - 1].t + o.holdMs,
      depth: depthForSpread(spread, o.minDepth, o.maxDepth),
      x: cx, y: cy, n: cl.length,
    };
  });
  // merge regions that would overlap or nearly touch
  const merged: typeof raw = [];
  for (const r of raw) {
    const prev = merged[merged.length - 1];
    if (prev && r.start - prev.end <= o.mergeGapMs) {
      const n = prev.n + r.n;
      const nx = (prev.x * prev.n + r.x * r.n) / n, ny = (prev.y * prev.n + r.y * r.n) / n;
      // if the two centers are far apart keep the zoom shallower so both stay visible
      const span = Math.hypot(prev.x - r.x, prev.y - r.y);
      prev.depth = Math.min(prev.depth, r.depth, depthForSpread(span / 2 + 0.05, o.minDepth, o.maxDepth));
      prev.end = Math.max(prev.end, r.end); prev.x = nx; prev.y = ny; prev.n = n;
    } else merged.push({ ...r });
  }
  return merged
    .map((r) => ({
      id: newId('zoom'),
      start: Math.round(r.start),
      end: Math.round(Number.isFinite(o.durationMs) ? Math.min(r.end, o.durationMs) : r.end),
      depth: r.depth,
      focus: { x: clamp(r.x, 0, 1), y: clamp(r.y, 0, 1) },
      followCursor: false,
      auto: true,
    }))
    .filter((r) => r.end - r.start >= 300);
}

/** Weight 0..1 of a region at source time t (spring in at start, spring out at end). */
export function regionWeight(r: ZoomRegion, t: number, settleMs = ZOOM_SETTLE_MS): number {
  if (t < r.start) return 0;
  const inW = springStep(t - r.start, settleMs);
  const outW = t > r.end ? springStep(t - r.end, settleMs) : 0;
  return clamp(inW * (1 - outW), 0, 1);
}

export interface ZoomState {
  scale: number;
  /** Viewport center, normalized (already clamped to keep the viewport inside the frame). */
  cx: number;
  cy: number;
  /** 0..1 how "zoomed" we are (for webcam shrink etc). */
  amount: number;
}

/** Evaluate the camera at source time t. `cursorAt` supplies the (smoothed) cursor for follow mode. */
export function evaluateZoom(
  regions: ZoomRegion[],
  t: number,
  cursorAt?: (t: number) => Point | null,
  settleMs = ZOOM_SETTLE_MS,
): ZoomState {
  let total = 0, depthAcc = 0, fx = 0, fy = 0;
  for (const r of regions) {
    const w = regionWeight(r, t, settleMs);
    if (w <= 0) continue;
    let f = r.focus;
    if (r.followCursor && cursorAt) { const c = cursorAt(t); if (c) f = c; }
    total += w; depthAcc += w * (r.depth - 1); fx += w * f.x; fy += w * f.y;
  }
  if (total <= 0) return { scale: 1, cx: 0.5, cy: 0.5, amount: 0 };
  const norm = Math.max(1, total);
  const amount = Math.min(1, total);
  const scale = 1 + depthAcc / norm;
  const focusX = fx / total, focusY = fy / total;
  // blend from center toward the focus as we zoom in
  let cx = lerp(0.5, focusX, amount), cy = lerp(0.5, focusY, amount);
  const half = 0.5 / scale;
  cx = clamp(cx, half, 1 - half);
  cy = clamp(cy, half, 1 - half);
  return { scale, cx, cy, amount };
}

/** The visible source viewport (normalized rect) for a zoom state. */
export function viewport(z: ZoomState) {
  const w = 1 / z.scale, h = 1 / z.scale;
  return { x: z.cx - w / 2, y: z.cy - h / 2, w, h };
}

/** Sanitize a region after user edits. */
export function normalizeRegion(r: ZoomRegion, durationMs: number): ZoomRegion {
  const start = clamp(Math.round(r.start), 0, Math.max(0, durationMs - 200));
  const end = clamp(Math.round(r.end), start + 200, durationMs);
  return {
    ...r, start, end,
    depth: clamp(r.depth, MIN_DEPTH, MAX_DEPTH),
    focus: { x: clamp(r.focus.x, 0, 1), y: clamp(r.focus.y, 0, 1) },
  };
}

// ---------------- presets ----------------
export type ZoomPreset = 'subtle' | 'normal' | 'strong';
export const ZOOM_PRESETS: Record<ZoomPreset, { minDepth: number; maxDepth: number; depth: number }> = {
  subtle: { minDepth: 1.25, maxDepth: 1.6, depth: 1.4 },
  normal: { minDepth: 1.5, maxDepth: 2.5, depth: 2 },
  strong: { minDepth: 2.2, maxDepth: 3.2, depth: 2.8 },
};
/** Re-scale existing depths into a preset's range (keeps relative tight/wide differences). */
export function applyPreset(regions: ZoomRegion[], preset: ZoomPreset, onlyIds?: Set<string>): ZoomRegion[] {
  const p = ZOOM_PRESETS[preset];
  return regions.map((r) => {
    if (onlyIds && !onlyIds.has(r.id)) return r;
    const k = clamp((r.depth - DEFAULT_AUTOZOOM.minDepth) / (DEFAULT_AUTOZOOM.maxDepth - DEFAULT_AUTOZOOM.minDepth), 0, 1);
    return { ...r, depth: Math.round(lerp(p.minDepth, p.maxDepth, k) * 100) / 100 };
  });
}

// ---------------- typing zoom ----------------
export interface Burst { start: number; end: number; count: number }
/** Group keydown times into typing bursts. */
export function typingBursts(keys: number[], gapMs = 1200, minKeys = 5): Burst[] {
  const sorted = [...keys].sort((a, b) => a - b);
  const out: Burst[] = [];
  let cur: number[] = [];
  const flush = () => { if (cur.length >= minKeys) out.push({ start: cur[0], end: cur[cur.length - 1], count: cur.length }); cur = []; };
  for (const k of sorted) { if (cur.length && k - cur[cur.length - 1] > gapMs) flush(); cur.push(k); }
  flush();
  return out;
}

/**
 * Zoom toward where the user is typing. The caret is usually where they last clicked,
 * so use the last click within `clickWindowMs` before the burst, else the cursor position.
 */
export function typingZooms(keys: number[], clicks: ClickEvent[], cursorAt: (t: number) => Point | null, opts: { depth?: number; durationMs?: number; clickWindowMs?: number } = {}): ZoomRegion[] {
  const depth = opts.depth ?? 1.8, win = opts.clickWindowMs ?? 20000;
  return typingBursts(keys).map((b) => {
    const prior = clicks.filter((c) => c.t <= b.start && b.start - c.t <= win).pop();
    const f = prior ? { x: prior.x, y: prior.y } : cursorAt(b.start) ?? { x: 0.5, y: 0.5 };
    const end = Math.min(opts.durationMs ?? Infinity, b.end + 1200);
    return { id: newId('zoom'), start: Math.max(0, b.start - 400), end: Math.round(end), depth, focus: { x: clamp(f.x, 0, 1), y: clamp(f.y, 0, 1) }, followCursor: false, auto: true };
  });
}

/** Merge overlapping/touching regions (earlier region wins focus; depth = min). */
export function mergeRegions(regions: ZoomRegion[], gapMs = 300): ZoomRegion[] {
  const sorted = [...regions].sort((a, b) => a.start - b.start);
  const out: ZoomRegion[] = [];
  for (const r of sorted) {
    const prev = out[out.length - 1];
    if (prev && r.start - prev.end < gapMs) { prev.end = Math.max(prev.end, r.end); prev.depth = Math.min(prev.depth, r.depth); }
    else out.push({ ...r, focus: { ...r.focus } });
  }
  return out;
}
