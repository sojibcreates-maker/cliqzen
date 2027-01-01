import { transition14Params } from './templates14';
// v1.3 effect math (pure, unit tested): spotlight, 3D tilt, cursor path edits, keystroke overlay,
// clip transitions and device-frame geometry.
import type { CursorRange, CursorSample, CursorStyle, DeviceFrame, KeyEvent, Segment, SpotlightRegion, Transition } from './types';
import { segmentOutStarts } from './timeline';
import type { ZoomState } from './zoom';

const clamp = (v: number, a = 0, b = 1) => Math.max(a, Math.min(b, v));
const smooth = (k: number) => { const x = clamp(k); return x * x * (3 - 2 * x); };

// ---------------- spotlight ----------------
export const SPOT_FADE_MS = 260;
/** Active spotlight at source time t and its fade-in/out strength (0..1). */
export function spotlightAt(regions: SpotlightRegion[] | undefined, t: number): { region: SpotlightRegion; k: number } | null {
  let best: { region: SpotlightRegion; k: number } | null = null;
  for (const r of regions ?? []) {
    if (t < r.start || t > r.end) continue;
    const k = smooth(Math.min((t - r.start) / SPOT_FADE_MS, (r.end - t) / SPOT_FADE_MS, 1));
    if (!best || k > best.k) best = { region: r, k };
  }
  return best;
}
/** Spotlight radius in px for an output of the given size (radius is a fraction of the shorter side). */
export const spotlightRadiusPx = (r: SpotlightRegion, width: number, height: number) => clamp(r.radius, 0.03, 0.6) * Math.min(width, height);

// ---------------- 3D tilt ----------------
export interface Tilt { ry: number; rx: number; rz: number } // degrees
/** Subtle cinematic tilt that follows the zoom: leans toward the focus, settles back as the zoom ends. */
export function tiltFor(z: ZoomState, strength: number): Tilt {
  const s = clamp(strength) * z.amount;
  if (s <= 0.0005) return { ry: 0, rx: 0, rz: 0 };
  const dx = clamp((z.cx - 0.5) * 2.2, -1, 1), dy = clamp((z.cy - 0.5) * 2.2, -1, 1);
  return { ry: -(dx * 9 + (Math.abs(dx) < 0.15 ? 3 : 0)) * s, rx: dy * 6 * s, rz: -dx * 1.2 * s };
}

/**
 * Vertical-strip perspective for a rotateY of `ryDeg`: for a strip at u (0..1 across the card) returns its
 * projected x (relative to the card centre, in card widths) and vertical scale.
 */
export function perspectiveStrip(u: number, ryDeg: number, focal = 2.4) {
  const a = (ryDeg * Math.PI) / 180;
  const x = u - 0.5;
  const z = x * Math.sin(a);
  const s = focal / (focal + z);
  return { x: x * Math.cos(a) * s, scale: s };
}

// ---------------- cursor path edits ----------------
export function cursorRangeAt(ranges: CursorRange[] | undefined, t: number): CursorRange | null {
  for (const r of ranges ?? []) if (t >= r.start && t <= r.end) return r;
  return null;
}
export const cursorHiddenAt = (ranges: CursorRange[] | undefined, t: number) => !!cursorRangeAt(ranges, t)?.hide;
export const cursorStyleAt = (ranges: CursorRange[] | undefined, t: number, base: CursorStyle): CursorStyle => cursorRangeAt(ranges, t)?.style ?? base;

function interp(samples: CursorSample[], t: number) {
  if (!samples.length) return { x: 0.5, y: 0.5 };
  if (t <= samples[0].t) return samples[0];
  const last = samples[samples.length - 1];
  if (t >= last.t) return last;
  let lo = 0, hi = samples.length - 1;
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (samples[m].t <= t) lo = m; else hi = m; }
  const a = samples[lo], b = samples[hi];
  const k = (t - a.t) / Math.max(1, b.t - a.t);
  return { x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k };
}

/**
 * Apply smoothing / straightening of cursor ranges to the raw samples (before the smooth track is built).
 * straighten 1 = an eased straight glide from the range's first to last point; smooth = extra moving average.
 */
export function applyCursorRanges(samples: CursorSample[], ranges: CursorRange[] | undefined): CursorSample[] {
  const rs = (ranges ?? []).filter((r) => (r.straighten ?? 0) > 0 || (r.smooth ?? 0) > 0);
  if (!rs.length || !samples.length) return samples;
  // resample the edited ranges at 60 Hz so a straight line has points even where the raw path was idle
  let out = samples.filter((s) => !rs.some((r) => s.t > r.start && s.t < r.end));
  for (const r of rs) {
    const p0 = interp(samples, r.start), p1 = interp(samples, r.end);
    const win = (r.smooth ?? 0) * 600;
    const pts: CursorSample[] = [];
    for (let t = r.start; t <= r.end; t += 16) {
      let p = interp(samples, t);
      if (win > 0) {
        let sx = 0, sy = 0, n = 0;
        for (let d = -win / 2; d <= win / 2; d += 16) { const q = interp(samples, clamp(t + d, r.start, r.end)); sx += q.x; sy += q.y; n++; }
        p = { x: sx / n, y: sy / n };
      }
      const st = clamp(r.straighten ?? 0);
      if (st > 0) {
        const e = smooth((t - r.start) / Math.max(1, r.end - r.start));
        const line = { x: p0.x + (p1.x - p0.x) * e, y: p0.y + (p1.y - p0.y) * e };
        p = { x: p.x + (line.x - p.x) * st, y: p.y + (line.y - p.y) * st };
      }
      pts.push({ t, x: p.x, y: p.y });
    }
    out = out.concat(pts);
  }
  return out.sort((a, b) => a.t - b.t);
}

/** Path points of a range (for drawing on the preview). */
export function cursorPath(samples: CursorSample[], start: number, end: number, step = 33) {
  const pts: Array<{ x: number; y: number }> = [];
  for (let t = start; t <= end; t += step) pts.push(interp(samples, t));
  return pts;
}

// ---------------- keystroke overlay ----------------
export interface KeyCombo { start: number; end: number; label: string; shortcut: boolean; keys: string[] }
const MOD_KEYS = new Set(['Ctrl', 'Alt', 'Shift', 'Win', 'Meta']);
const DISPLAY_MS = 1300;
/**
 * Group key presses into displayable combos: modifier shortcuts ("Ctrl + Shift + S") on their own,
 * plain typing merged into a short text run unless onlyShortcuts.
 */
export function keyCombos(events: KeyEvent[] | undefined, onlyShortcuts = false, gapMs = 700): KeyCombo[] {
  const out: KeyCombo[] = [];
  for (const e of [...(events ?? [])].sort((a, b) => a.t - b.t)) {
    if (MOD_KEYS.has(e.key)) continue;
    const mods = [e.ctrl && 'Ctrl', e.alt && 'Alt', e.shift && e.key.length > 1 && 'Shift', e.meta && 'Win'].filter(Boolean) as string[];
    const isShortcut = !!(e.ctrl || e.alt || e.meta) || (e.key.length > 1 && !['Space', 'Backspace'].includes(e.key));
    if (isShortcut) { const keys = [...mods, e.key]; out.push({ start: e.t, end: e.t + DISPLAY_MS, label: keys.join(' + '), shortcut: true, keys }); continue; }
    if (onlyShortcuts) continue;
    const ch = e.key === 'Space' ? ' ' : e.key === 'Backspace' ? '⌫' : e.shift ? e.key.toUpperCase() : e.key.toLowerCase();
    const last = out[out.length - 1];
    if (last && !last.shortcut && e.t - (last.end - DISPLAY_MS) < gapMs) {
      last.label = (last.label + ch).slice(-24); last.keys.push(e.key); last.end = e.t + DISPLAY_MS;
    } else out.push({ start: e.t, end: e.t + DISPLAY_MS, label: ch, shortcut: false, keys: [e.key] });
  }
  // a combo never overlaps the next one (the next replaces it)
  for (let i = 0; i < out.length - 1; i++) out[i].end = Math.min(out[i].end, out[i + 1].start);
  return out;
}
export function comboAt(combos: KeyCombo[], t: number): { combo: KeyCombo; k: number } | null {
  for (const c of combos) if (t >= c.start && t <= c.end) return { combo: c, k: smooth(Math.min((t - c.start) / 120, (c.end - t) / 200, 1)) };
  return null;
}

// ---------------- clip transitions ----------------
export interface TransitionState { tr: Transition; p: number } // p in [-1, 1]: <0 leaving previous clip, >=0 entering the clip
/** Transition affecting main-output time tOut (centred on the cut into tr.segId). */
export function transitionAt(transitions: Transition[] | undefined, segs: Segment[], tOut: number): TransitionState | null {
  if (!transitions?.length) return null;
  const starts = segmentOutStarts(segs);
  for (const tr of transitions) {
    const i = segs.findIndex((s) => s.id === tr.segId);
    if (i <= 0) continue; // the first clip has nothing to transition from
    const at = starts[i], half = Math.max(80, tr.ms) / 2;
    if (tOut >= at - half && tOut < at + half) return { tr, p: (tOut - at) / half };
  }
  return null;
}
/** Visual parameters of a transition at progress p. alpha = how much of the frame is visible, plus a transform. */
export function transitionParams(kind: Transition['kind'], p: number) {
  const a = Math.abs(p); // 1 at the edges of the window, 0 at the cut
  const vis = smooth(a);
  const dir = p < 0 ? -1 : 1; // leaving vs entering
  switch (kind) {
    case 'fade': return { alpha: vis, color: '#000000', dx: 0, dy: 0, scale: 1, blur: 0, rot: 0, wipe: 1 };
    case 'dipWhite': return { alpha: vis, color: '#ffffff', dx: 0, dy: 0, scale: 1, blur: 0, rot: 0, wipe: 1 };
    case 'slideLeft': return { alpha: 1, color: '#000000', dx: (1 - vis) * (p < 0 ? -1 : 1), dy: 0, scale: 1, blur: 0, rot: 0, wipe: 1 };
    case 'slideRight': return { alpha: 1, color: '#000000', dx: (1 - vis) * (p < 0 ? 1 : -1), dy: 0, scale: 1, blur: 0, rot: 0, wipe: 1 };
    case 'slideUp': return { alpha: 1, color: '#000000', dx: 0, dy: (1 - vis) * (p < 0 ? -1 : 1), scale: 1, blur: 0, rot: 0, wipe: 1 };
    case 'zoomIn': return { alpha: 0.35 + 0.65 * vis, color: '#000000', dx: 0, dy: 0, scale: 1 + (1 - vis) * (dir < 0 ? 0.6 : -0.3), blur: 0, rot: 0, wipe: 1 };
    case 'zoomOut': return { alpha: 0.35 + 0.65 * vis, color: '#000000', dx: 0, dy: 0, scale: 1 + (1 - vis) * (dir < 0 ? -0.3 : 0.6), blur: 0, rot: 0, wipe: 1 };
    case 'blur': return { alpha: 0.6 + 0.4 * vis, color: '#000000', dx: 0, dy: 0, scale: 1, blur: (1 - vis) * 24, rot: 0, wipe: 1 };
    case 'wipe': return { alpha: 1, color: '#000000', dx: 0, dy: 0, scale: 1, blur: 0, rot: 0, wipe: p < 0 ? vis : 1 - (1 - vis) };
    case 'spin': return { alpha: 0.5 + 0.5 * vis, color: '#000000', dx: 0, dy: 0, scale: 1 - (1 - vis) * 0.4, blur: 0, rot: (1 - vis) * 25 * dir, wipe: 1 };
    default: return transition14Params(kind, p) ?? { alpha: 1, color: '#000000', dx: 0, dy: 0, scale: 1, blur: 0, rot: 0, wipe: 1 };
  }
}

// ---------------- device frames ----------------
export interface DeviceLayout { outer: { x: number; y: number; w: number; h: number }; screen: { x: number; y: number; w: number; h: number }; outerR: number; screenR: number; base?: { x: number; y: number; w: number; h: number } }
/**
 * Fit a device around a screen of aspect `videoAspect` inside `avail` (px). Bezels are fractions of the screen
 * size; the laptop adds a keyboard base below the lid.
 */
export function deviceLayout(device: DeviceFrame, avail: { x: number; y: number; w: number; h: number }, videoAspect: number): DeviceLayout | null {
  if (device === 'none') return null;
  // bezel sizes relative to the screen's shorter side
  const spec: Record<Exclude<DeviceFrame, 'none'>, { l: number; r: number; t: number; b: number; base: number; outerR: number; screenR: number }> = {
    laptop: { l: 0.035, r: 0.035, t: 0.05, b: 0.05, base: 0.06, outerR: 0.035, screenR: 0.006 },
    browser: { l: 0.004, r: 0.004, t: 0.115, b: 0.004, base: 0, outerR: 0.022, screenR: 0.016 },
    phone: { l: 0.045, r: 0.045, t: 0.045, b: 0.045, base: 0, outerR: 0.16, screenR: 0.12 },
    phoneNotch: { l: 0.045, r: 0.045, t: 0.045, b: 0.045, base: 0, outerR: 0.17, screenR: 0.13 },
    tablet: { l: 0.05, r: 0.05, t: 0.05, b: 0.05, base: 0, outerR: 0.07, screenR: 0.03 },
  };
  const s = spec[device];
  // with screen height = 1 (screen width = videoAspect), total size in screen-short units
  const short = Math.min(videoAspect, 1);
  const sw = videoAspect, sh = 1;
  const W = sw + (s.l + s.r) * short, H = sh + (s.t + s.b) * short;
  const baseH = s.base * short, baseOver = device === 'laptop' ? 0.08 * sw : 0;
  const totalW = W + baseOver * 2, totalH = H + baseH;
  const k = Math.min(avail.w / totalW, avail.h / totalH);
  const ox = avail.x + (avail.w - totalW * k) / 2 + baseOver * k, oy = avail.y + (avail.h - totalH * k) / 2;
  const outer = { x: ox, y: oy, w: W * k, h: H * k };
  const screen = { x: ox + s.l * short * k, y: oy + s.t * short * k, w: sw * k, h: sh * k };
  const base = device === 'laptop' ? { x: ox - baseOver * k, y: oy + H * k - 0.004 * k, w: (W + baseOver * 2) * k, h: baseH * k } : undefined;
  return { outer, screen, outerR: s.outerR * short * k, screenR: s.screenR * short * k, base };
}
