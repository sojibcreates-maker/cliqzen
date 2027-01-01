import { describe, it, expect } from 'vitest';
import { springStep, springFollow, omegaForSettle } from '../spring';
import { sampleAt, buildSmoothTrack, trackAt, activeClicks } from '../cursor';
import { autoZoom, clusterClicks, evaluateZoom, regionWeight, viewport, depthForSpread, normalizeRegion } from '../zoom';
import { initialSegments, outToSrc, srcToOut, splitAt, deleteRange, setSpeed, outputDuration, srcRangeToOut, trimEdges, frameTimes } from '../timeline';
import { History } from '../history';
import { outputSize, contentRect } from '../layout';
import { GRADIENTS, gradientLine } from '../gradients';
import { defaultEdit } from '../defaults';
import type { ClickEvent, ZoomRegion } from '../types';

const click = (t: number, x: number, y: number): ClickEvent => ({ t, x, y, button: 'left' });

describe('spring', () => {
  it('step goes 0 -> 1 monotonically and settles', () => {
    expect(springStep(0, 600)).toBe(0);
    expect(springStep(-10, 600)).toBe(0);
    let prev = 0;
    for (let t = 10; t <= 600; t += 10) { const v = springStep(t, 600); expect(v).toBeGreaterThanOrEqual(prev); prev = v; }
    expect(springStep(600, 600)).toBeGreaterThan(0.995);
    expect(springStep(2000, 600)).toBe(1);
  });
  it('follow converges without overshoot (critically damped)', () => {
    let p = 0, v = 0; const w = omegaForSettle(300);
    let max = 0;
    for (let i = 0; i < 200; i++) { [p, v] = springFollow(p, v, 1, w, 5); max = Math.max(max, p); }
    expect(p).toBeCloseTo(1, 4);
    expect(max).toBeLessThanOrEqual(1 + 1e-9);
  });
});

describe('cursor', () => {
  const samples = [{ t: 0, x: 0, y: 0 }, { t: 100, x: 1, y: 0.5 }, { t: 200, x: 1, y: 1 }];
  it('interpolates raw samples', () => {
    expect(sampleAt(samples, 50)).toEqual({ x: 0.5, y: 0.25 });
    expect(sampleAt(samples, -5)).toEqual({ x: 0, y: 0 });
    expect(sampleAt(samples, 999)).toEqual({ x: 1, y: 1 });
    expect(sampleAt([], 10)).toBeNull();
  });
  it('smoothing 0 reproduces raw; smoothing lags behind', () => {
    const raw = buildSmoothTrack(samples, 0);
    expect(trackAt(raw, 50)!.x).toBeCloseTo(0.5, 2);
    const smooth = buildSmoothTrack(samples, 1);
    expect(trackAt(smooth, 50)!.x).toBeLessThan(0.5);
    expect(trackAt(smooth, 200)!.x).toBeGreaterThan(0.3);
  });
  it('active clicks window', () => {
    const c = [click(100, 0.5, 0.5)];
    expect(activeClicks(c, 50)).toHaveLength(0);
    expect(activeClicks(c, 200)[0].progress).toBeCloseTo(100 / 550);
    expect(activeClicks(c, 700)).toHaveLength(0);
  });
});

describe('auto zoom', () => {
  it('clusters nearby clicks and separates far ones', () => {
    const cl = clusterClicks([click(1000, 0.2, 0.2), click(1500, 0.22, 0.21), click(9000, 0.8, 0.8)], 2200, 0.28);
    expect(cl.map((c) => c.length)).toEqual([2, 1]);
  });
  it('separates clicks that are close in time but far apart in space', () => {
    const cl = clusterClicks([click(1000, 0.1, 0.1), click(1500, 0.9, 0.9)], 2200, 0.28);
    expect(cl).toHaveLength(2);
  });
  it('creates regions with depth 1.5..2.5, focus at centroid, lead/hold', () => {
    const regions = autoZoom([click(3000, 0.3, 0.4), click(3600, 0.32, 0.42), click(12000, 0.7, 0.7)], { durationMs: 20000 });
    expect(regions).toHaveLength(2);
    const [a, b] = regions;
    expect(a.start).toBe(3000 - 650);
    expect(a.end).toBe(3600 + 1600);
    expect(a.focus.x).toBeCloseTo(0.31, 2);
    for (const r of regions) { expect(r.depth).toBeGreaterThanOrEqual(1.5); expect(r.depth).toBeLessThanOrEqual(2.5); }
    expect(b.depth).toBe(2.5); // single click => tight => max depth
  });
  it('merges regions that nearly touch', () => {
    const regions = autoZoom([click(1000, 0.2, 0.2), click(3900, 0.6, 0.6)], { durationMs: 10000 });
    expect(regions).toHaveLength(1);
    expect(regions[0].depth).toBeLessThan(2.5);
  });
  it('clamps to duration and handles no clicks', () => {
    expect(autoZoom([], { durationMs: 1000 })).toEqual([]);
    const r = autoZoom([click(900, 0.5, 0.5)], { durationMs: 1000 });
    expect(r[0].end).toBe(1000);
  });
  it('depth for spread', () => {
    expect(depthForSpread(0, 1.5, 2.5)).toBe(2.5);
    expect(depthForSpread(1, 1.5, 2.5)).toBe(1.5);
  });
});

describe('zoom evaluation', () => {
  const r: ZoomRegion = { id: 'z', start: 1000, end: 3000, depth: 2, focus: { x: 0.9, y: 0.1 }, followCursor: false };
  it('is identity outside regions', () => {
    expect(evaluateZoom([r], 500)).toEqual({ scale: 1, cx: 0.5, cy: 0.5, amount: 0 });
    expect(evaluateZoom([r], 10000).scale).toBeCloseTo(1, 3);
  });
  it('springs in and out smoothly and reaches depth', () => {
    const mid = evaluateZoom([r], 2500);
    expect(mid.scale).toBeCloseTo(2, 3);
    // clamped so viewport stays inside: half = 0.25 => cx <= 0.75, cy >= 0.25
    expect(mid.cx).toBeCloseTo(0.75, 5);
    expect(mid.cy).toBeCloseTo(0.25, 5);
    const early = evaluateZoom([r], 1200);
    expect(early.scale).toBeGreaterThan(1);
    expect(early.scale).toBeLessThan(2);
    // continuity: no big jumps frame to frame
    let prev = evaluateZoom([r], 0).scale;
    for (let t = 0; t < 5000; t += 1000 / 60) {
      const s = evaluateZoom([r], t).scale;
      expect(Math.abs(s - prev)).toBeLessThan(0.08);
      prev = s;
    }
  });
  it('viewport stays inside the frame', () => {
    for (let t = 0; t < 5000; t += 37) {
      const v = viewport(evaluateZoom([r], t));
      expect(v.x).toBeGreaterThanOrEqual(-1e-9); expect(v.y).toBeGreaterThanOrEqual(-1e-9);
      expect(v.x + v.w).toBeLessThanOrEqual(1 + 1e-9); expect(v.y + v.h).toBeLessThanOrEqual(1 + 1e-9);
    }
  });
  it('follows cursor when enabled', () => {
    const f = { ...r, focus: { x: 0.5, y: 0.5 }, followCursor: true };
    const z = evaluateZoom([f], 2500, () => ({ x: 0.6, y: 0.6 }));
    expect(z.cx).toBeCloseTo(0.6, 5);
  });
  it('weight is 0 before start, ~1 in the middle', () => {
    expect(regionWeight(r, 999)).toBe(0);
    expect(regionWeight(r, 2000)).toBeGreaterThan(0.99);
  });
  it('normalizes edited regions', () => {
    const n = normalizeRegion({ ...r, start: -50, end: 99999, depth: 10, focus: { x: 2, y: -1 } }, 5000);
    expect(n).toMatchObject({ start: 0, end: 5000, depth: 4, focus: { x: 1, y: 0 } });
  });
});

describe('timeline', () => {
  it('maps times with speed and cuts', () => {
    let s = initialSegments(10000);
    s = splitAt(s, 4000);
    expect(s).toHaveLength(2);
    s = setSpeed(s, s[1].id, 2);
    expect(outputDuration(s)).toBe(4000 + 3000);
    expect(outToSrc(s, 5000).src).toBe(6000);
    expect(srcToOut(s, 6000)).toBe(5000);
    s = deleteRange(s, 1000, 2000);
    expect(outputDuration(s)).toBe(6000);
    expect(srcToOut(s, 1500)).toBeNull();
    expect(outToSrc(s, 1000).src).toBe(2000);
    expect(srcRangeToOut(s, 500, 2500)).toEqual([[500, 1000], [1000, 1500]]);
  });
  it('clamps speed and never deletes everything', () => {
    let s = initialSegments(1000);
    s = setSpeed(s, s[0].id, 100);
    expect(s[0].speed).toBe(4);
    expect(deleteRange(s, 0, 999999)).toEqual(s);
  });
  it('trims edges', () => {
    const s = trimEdges(initialSegments(10000), 1000, 8000, 10000);
    expect(s[0]).toMatchObject({ srcStart: 1000, srcEnd: 8000 });
  });
  it('frame times are monotonic in source time', () => {
    let s = splitAt(initialSegments(3000), 1000);
    s = setSpeed(s, s[1].id, 0.5);
    let last = -1, count = 0;
    for (const f of frameTimes(s, 30)) { expect(f.src).toBeGreaterThanOrEqual(last); last = f.src; count++; }
    expect(count).toBe(Math.floor(5 * 30));
  });
});

describe('history', () => {
  it('undo/redo and coalescing', () => {
    const h = new History(0);
    h.push(1); h.push(2);
    expect(h.undo()).toBe(1); expect(h.undo()).toBe(0); expect(h.canUndo).toBe(false);
    expect(h.redo()).toBe(1);
    h.push(5); expect(h.canRedo).toBe(false);
    h.push(6, 'slider', 1000); h.push(7, 'slider', 1200); h.push(8, 'slider', 1300);
    expect(h.undo()).toBe(5);
  });
});

describe('layout & look', () => {
  it('output sizes', () => {
    expect(outputSize('16:9', '1080p')).toEqual({ width: 1920, height: 1080 });
    expect(outputSize('9:16', '1080p')).toEqual({ width: 1080, height: 1920 });
    expect(outputSize('1:1', '4k')).toEqual({ width: 2160, height: 2160 });
    expect(outputSize('4:3', '720p')).toEqual({ width: 960, height: 720 });
  });
  it('content rect keeps aspect and padding', () => {
    const r = contentRect(1920, 1080, 1920, 1080, 0.1);
    expect(r.h).toBeCloseTo(1080 - 216);
    expect(r.w / r.h).toBeCloseTo(16 / 9);
    const p = contentRect(1080, 1920, 1920, 1080, 0);
    expect(p.w).toBe(1080);
  });
  it('has 12 gradients with unique ids', () => {
    expect(GRADIENTS).toHaveLength(12);
    expect(new Set(GRADIENTS.map((g) => g.id)).size).toBe(12);
    const l = gradientLine(90, 100, 50);
    expect(l.x0).toBeCloseTo(0); expect(l.x1).toBeCloseTo(100);
  });
  it('default edit builds zooms from telemetry', () => {
    const e = defaultEdit(10000, { version: 1, bounds: null, samples: [{ t: 0, x: 0.5, y: 0.5 }], clicks: [click(2000, 0.3, 0.3)], markers: [6000], cursorHidden: false, cursorMapped: true, durationMs: 10000 });
    expect(e.zooms.length).toBe(2);
    expect(e.cursor.show).toBe(false);
  });
});
