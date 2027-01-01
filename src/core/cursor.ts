import type { ClickEvent, CursorSample } from './types';
import { springFollow, lerp } from './spring';

export interface Point { x: number; y: number }

/** Linear interpolation of raw samples at time t (samples sorted by t). */
export function sampleAt(samples: CursorSample[], t: number): Point | null {
  const n = samples.length;
  if (!n) return null;
  if (t <= samples[0].t) return { x: samples[0].x, y: samples[0].y };
  if (t >= samples[n - 1].t) return { x: samples[n - 1].x, y: samples[n - 1].y };
  let lo = 0, hi = n - 1;
  while (hi - lo > 1) {
    const mid = (lo + hi) >> 1;
    if (samples[mid].t <= t) lo = mid; else hi = mid;
  }
  const a = samples[lo], b = samples[hi];
  const k = b.t === a.t ? 0 : (t - a.t) / (b.t - a.t);
  return { x: lerp(a.x, b.x, k), y: lerp(a.y, b.y, k) };
}

/** A pre-computed smoothed cursor track sampled at a fixed step. */
export interface SmoothTrack { step: number; t0: number; xs: Float32Array; ys: Float32Array }

/**
 * Smooth the raw track with a critically damped follower.
 * smoothing 0 => raw track, 1 => very floaty (~450 ms settle).
 */
export function buildSmoothTrack(samples: CursorSample[], smoothing: number, step = 1000 / 120): SmoothTrack {
  if (!samples.length) return { step, t0: 0, xs: new Float32Array(0), ys: new Float32Array(0) };
  const t0 = samples[0].t;
  const t1 = samples[samples.length - 1].t;
  const count = Math.max(1, Math.ceil((t1 - t0) / step) + 1);
  const xs = new Float32Array(count), ys = new Float32Array(count);
  const s = Math.max(0, Math.min(1, smoothing));
  if (s < 0.01) {
    for (let i = 0; i < count; i++) { const p = sampleAt(samples, t0 + i * step)!; xs[i] = p.x; ys[i] = p.y; }
    return { step, t0, xs, ys };
  }
  const settle = 40 + s * 410;
  const omega = 9.2335 / settle;
  let x = samples[0].x, y = samples[0].y, vx = 0, vy = 0;
  for (let i = 0; i < count; i++) {
    const p = sampleAt(samples, t0 + i * step)!;
    [x, vx] = springFollow(x, vx, p.x, omega, step);
    [y, vy] = springFollow(y, vy, p.y, omega, step);
    xs[i] = x; ys[i] = y;
  }
  return { step, t0, xs, ys };
}

export function trackAt(track: SmoothTrack, t: number): Point | null {
  const n = track.xs.length;
  if (!n) return null;
  const f = (t - track.t0) / track.step;
  if (f <= 0) return { x: track.xs[0], y: track.ys[0] };
  if (f >= n - 1) return { x: track.xs[n - 1], y: track.ys[n - 1] };
  const i = Math.floor(f), k = f - i;
  return { x: lerp(track.xs[i], track.xs[i + 1], k), y: lerp(track.ys[i], track.ys[i + 1], k) };
}

/** Velocity in normalized units per second at t. */
export function trackVelocity(track: SmoothTrack, t: number): Point {
  const a = trackAt(track, t - track.step), b = trackAt(track, t);
  if (!a || !b) return { x: 0, y: 0 };
  const s = 1000 / track.step;
  return { x: (b.x - a.x) * s, y: (b.y - a.y) * s };
}

export interface ActiveClick { click: ClickEvent; progress: number }

/** Clicks whose effect is visible at time t (effect lasts durationMs after the click). */
export function activeClicks(clicks: ClickEvent[], t: number, durationMs = 550): ActiveClick[] {
  const out: ActiveClick[] = [];
  for (const c of clicks) {
    const dt = t - c.t;
    if (dt >= 0 && dt < durationMs) out.push({ click: c, progress: dt / durationMs });
  }
  return out;
}

/** Cursor "press" squash amount 0..1 around a click (for a subtle scale-down). */
export function pressAmount(clicks: ClickEvent[], t: number): number {
  let best = 0;
  for (const c of clicks) {
    const dt = t - c.t;
    if (dt > -60 && dt < 180) {
      const v = dt < 0 ? 1 + dt / 60 : 1 - dt / 180;
      if (v > best) best = v;
    }
  }
  return best;
}
