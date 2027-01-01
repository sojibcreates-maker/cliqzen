// Camera layouts (full camera, side-by-side, PiP bubble, hidden) with animated transitions, and the
// "move the bubble away from the cursor" rule. Pure: geometry is normalized to the output canvas (0..1).
import type { CamLayout, CamLayoutBlock, WebcamSettings } from './types';

export const LAYOUT_TRANSITION_MS = 450;

export interface NRect { x: number; y: number; w: number; h: number }
export interface CamGeom {
  /** Area the screen recording (with its padding) is laid out in. */
  screen: NRect;
  screenAlpha: number;
  /** Webcam box. r = corner radius as a fraction of min(w,h) (0.5 = circle/pill). */
  cam: NRect & { r: number; alpha: number };
}

const ease = (k: number) => { const x = Math.max(0, Math.min(1, k)); return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2; };
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

/** Bubble (PiP) box from the webcam settings, for an output of aspect `aspect` (w/h). */
export function bubbleRect(wc: Pick<WebcamSettings, 'x' | 'y' | 'size' | 'shape'>, aspect: number, center?: { x: number; y: number }): NRect & { r: number } {
  const h = wc.size;
  const w = (wc.shape === 'circle' ? h : h * 1.333) / aspect;
  const cx = Math.max(w / 2, Math.min(1 - w / 2, (center ?? wc).x));
  const cy = Math.max(h / 2, Math.min(1 - h / 2, (center ?? wc).y));
  return { x: cx - w / 2, y: cy - h / 2, w, h, r: wc.shape === 'circle' ? 0.5 : 0.18 };
}

/** Geometry of one layout (no animation). */
export function layoutGeom(layout: CamLayout, wc: WebcamSettings, aspect: number, side: 'left' | 'right' = 'right', bubbleCenter?: { x: number; y: number }, keepScreen = false): CamGeom {
  const full: NRect = { x: 0, y: 0, w: 1, h: 1 };
  const b = bubbleRect(wc, aspect, bubbleCenter);
  switch (layout) {
    case 'full':
      // keepScreen: a keyed (green-screen) camera floats over the recording instead of hiding it
      return { screen: keepScreen ? full : { x: 0.25, y: 0.25, w: 0.5, h: 0.5 }, screenAlpha: keepScreen ? 1 : 0, cam: { x: 0, y: 0, w: 1, h: 1, r: 0, alpha: 1 } };
    case 'side': {
      const sw = aspect >= 1 ? 0.66 : 1, camW = aspect >= 1 ? 0.3 : 0.84;
      if (aspect >= 1) {
        const camH = Math.min(0.84, (camW * aspect) / 0.75); // 3:4 portrait-ish panel
        const screen = side === 'right' ? { x: 0, y: 0, w: sw, h: 1 } : { x: 1 - sw, y: 0, w: sw, h: 1 };
        const cx = side === 'right' ? sw + (1 - sw - camW) / 2 - 0.01 : (1 - sw - camW) / 2 + 0.01;
        return { screen, screenAlpha: 1, cam: { x: cx, y: (1 - camH) / 2, w: camW, h: camH, r: 0.08, alpha: 1 } };
      }
      // vertical output: screen on top, camera below
      return { screen: { x: 0, y: 0, w: 1, h: 0.56 }, screenAlpha: 1, cam: { x: 0.08, y: 0.6, w: 0.84, h: 0.36, r: 0.08, alpha: 1 } };
    }
    case 'hidden':
      return { screen: full, screenAlpha: 1, cam: { ...b, x: b.x + b.w * 0.35, y: b.y + b.h * 0.35, w: b.w * 0.3, h: b.h * 0.3, alpha: 0 } };
    case 'pip':
    default:
      return { screen: full, screenAlpha: 1, cam: { ...b, alpha: wc.show ? 1 : 0 } };
  }
}

export function lerpGeom(a: CamGeom, b: CamGeom, k: number): CamGeom {
  const L = (p: NRect, q: NRect): NRect => ({ x: lerp(p.x, q.x, k), y: lerp(p.y, q.y, k), w: lerp(p.w, q.w, k), h: lerp(p.h, q.h, k) });
  return {
    screen: L(a.screen, b.screen), screenAlpha: lerp(a.screenAlpha, b.screenAlpha, k),
    cam: { ...L(a.cam, b.cam), r: lerp(a.cam.r, b.cam.r, k), alpha: lerp(a.cam.alpha, b.cam.alpha, k) },
  };
}

/** Which layouts are blending at source time t: from -> to with progress k (eased). */
export function layoutAt(blocks: CamLayoutBlock[] | undefined, t: number, base: CamLayout = 'pip'): { from: CamLayout; to: CamLayout; k: number; fromSide?: 'left' | 'right'; toSide?: 'left' | 'right' } {
  const T = LAYOUT_TRANSITION_MS;
  const bs = [...(blocks ?? [])].sort((a, b) => a.start - b.start);
  for (let i = 0; i < bs.length; i++) {
    const b = bs[i];
    const prev = bs[i - 1];
    const prevTouch = prev && b.start - prev.end < T; // back-to-back blocks morph directly
    if (t >= b.start && t < b.end) {
      const k = Math.min(1, (t - b.start) / T);
      if (k < 1) return { from: prevTouch ? prev.layout : base, to: b.layout, k: ease(k), fromSide: prevTouch ? prev.side : undefined, toSide: b.side };
      return { from: b.layout, to: b.layout, k: 1, fromSide: b.side, toSide: b.side };
    }
    const next = bs[i + 1];
    const nextTouch = next && next.start - b.end < T;
    if (t >= b.end && t < b.end + T && !nextTouch) {
      return { from: b.layout, to: base, k: ease((t - b.end) / T), fromSide: b.side };
    }
  }
  return { from: base, to: base, k: 1 };
}

/** Full camera geometry at time t. */
export function camGeomAt(blocks: CamLayoutBlock[] | undefined, wc: WebcamSettings, aspect: number, t: number, bubbleCenter?: { x: number; y: number }, keepScreen = false): CamGeom {
  const base: CamLayout = wc.show ? 'pip' : 'hidden';
  const s = layoutAt(blocks, t, base);
  const a = layoutGeom(s.from, wc, aspect, s.fromSide, bubbleCenter, keepScreen);
  if (s.k >= 1 && s.from === s.to) return a;
  return lerpGeom(a, layoutGeom(s.to, wc, aspect, s.toSide, bubbleCenter, keepScreen), s.k);
}

/**
 * Bubble centre that moves to the mirrored corner while the cursor (output-normalized) comes near it.
 * Deterministic per time (preview == export): the corner choice is averaged over the last `windowMs`.
 */
export function avoidCursorCenter(wc: Pick<WebcamSettings, 'x' | 'y' | 'size'>, aspect: number, t: number, cursorAt: (t: number) => { x: number; y: number } | null, windowMs = 360, steps = 8) {
  const home = { x: wc.x, y: wc.y };
  const alt = { x: 1 - wc.x, y: wc.y };
  const radius = wc.size * 0.95; // in output-height units
  const near = (p: { x: number; y: number }, c: { x: number; y: number }) => Math.hypot((p.x - c.x) * aspect, p.y - c.y) < radius;
  let sum = 0;
  for (let i = 0; i < steps; i++) {
    const p = cursorAt(t - (windowMs * i) / (steps - 1));
    sum += p && near(p, home) && !near(p, alt) ? 1 : 0;
  }
  const k = ease(sum / steps);
  return { x: lerp(home.x, alt.x, k), y: lerp(home.y, alt.y, k), moved: k };
}
