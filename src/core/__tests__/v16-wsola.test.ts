import { describe, expect, it } from 'vitest';
import { timeStretch } from '../wsola';

const SR = 48000;

const sine = (freq: number, sec: number, phase = 0, amp = 0.8): Float32Array => {
  const out = new Float32Array(Math.round(sec * SR));
  for (let i = 0; i < out.length; i++) out[i] = amp * Math.sin(2 * Math.PI * freq * (i / SR) + phase);
  return out;
};

/** Dominant frequency estimate from the zero-crossing rate of a slice. */
const zcFreq = (x: Float32Array, from = 0.1, to = 0.9): number => {
  const a = Math.floor(x.length * from), b = Math.floor(x.length * to);
  let crossings = 0;
  for (let i = a + 1; i < b; i++) if ((x[i - 1] < 0 && x[i] >= 0) || (x[i - 1] >= 0 && x[i] < 0)) crossings++;
  return crossings / 2 / ((b - a) / SR);
};

const rms = (x: Float32Array): number => {
  let s = 0;
  for (const v of x) s += v * v;
  return Math.sqrt(s / x.length);
};

describe('v1.6 WSOLA timeStretch', () => {
  it('output length is ~input / speed for 0.5 / 1.5 / 2', () => {
    const input = sine(440, 1);
    for (const speed of [0.5, 1.5, 2]) {
      const [out] = timeStretch([input], SR, speed);
      expect(Math.abs(out.length - input.length / speed)).toBeLessThanOrEqual(1);
    }
  });

  it('preserves pitch: 440 Hz stays ~440 Hz at 2x and 0.5x (playbackRate would give 880 / 220)', () => {
    const input = sine(440, 1);
    expect(zcFreq(input)).toBeGreaterThan(435);
    expect(zcFreq(input)).toBeLessThan(445);
    for (const speed of [2, 0.5, 1.5]) {
      const [out] = timeStretch([input], SR, speed);
      const f = zcFreq(out);
      expect(Math.abs(f - 440) / 440).toBeLessThan(0.05);
    }
  });

  it('actually advances through the content (no degenerate natural-continuation pick)', () => {
    // First half 220 Hz, second half 880 Hz. A stretch that merely played
    // the natural continuation would keep the wrong tone in each half.
    const lo = sine(220, 0.5), hi = sine(880, 0.5);
    const input = new Float32Array(lo.length + hi.length);
    input.set(lo); input.set(hi, lo.length);
    for (const speed of [2, 0.5]) {
      const [out] = timeStretch([input], SR, speed);
      expect(Math.abs(zcFreq(out, 0.1, 0.4) - 220) / 220).toBeLessThan(0.1);
      expect(Math.abs(zcFreq(out, 0.6, 0.9) - 880) / 880).toBeLessThan(0.1);
    }
  });

  it('preserves amplitude roughly', () => {
    const input = sine(440, 1);
    for (const speed of [0.5, 2]) {
      const [out] = timeStretch([input], SR, speed);
      expect(rms(out) / rms(input)).toBeGreaterThan(0.8);
      expect(rms(out) / rms(input)).toBeLessThan(1.2);
    }
  });

  it('silence stays silence (and keeps the stretched length)', () => {
    const [out] = timeStretch([new Float32Array(SR)], SR, 2);
    expect(out.length).toBe(SR / 2);
    expect(out.every((v) => v === 0)).toBe(true);
    const [outSlow] = timeStretch([new Float32Array(SR)], SR, 0.5);
    expect(outSlow.length).toBe(SR * 2);
    expect(outSlow.every((v) => v === 0)).toBe(true);
  });

  it('speed 1 is an identity copy, input untouched', () => {
    const input = sine(440, 0.25);
    const before = Float32Array.from(input);
    const [out] = timeStretch([input], SR, 1);
    expect(out).not.toBe(input);
    expect(out.length).toBe(input.length);
    for (let i = 0; i < input.length; i++) expect(out[i]).toBe(input[i]);
    expect(input).toEqual(before);
  });

  it('stereo channels stay aligned (same inter-channel lag)', () => {
    const lag = 37; // right channel delayed by 37 samples
    const left = sine(440, 1);
    const right = new Float32Array(left.length);
    right.set(left.subarray(0, left.length - lag), lag);
    const bestLag = (l: Float32Array, r: Float32Array): number => {
      let best = 0, bestScore = -Infinity;
      const a = Math.floor(l.length * 0.25), b = Math.floor(l.length * 0.75);
      for (let d = -200; d <= 200; d++) {
        let s = 0;
        for (let i = a; i < b; i += 3) s += l[i] * r[i + d];
        if (s > bestScore) { bestScore = s; best = d; }
      }
      return best;
    };
    expect(bestLag(left, right)).toBe(lag);
    for (const speed of [0.5, 2]) {
      const [l, r] = timeStretch([left, right], SR, speed);
      expect(l.length).toBe(r.length);
      expect(Math.abs(bestLag(l, r) - lag)).toBeLessThanOrEqual(2);
    }
  });

  it('handles very short and empty input', () => {
    expect(timeStretch([new Float32Array(0)], SR, 2)[0].length).toBe(0);
    expect(timeStretch([sine(440, 10 / SR)], SR, 2)[0].length).toBe(5);
    expect(timeStretch([sine(440, 100 / SR)], SR, 0.5)[0].length).toBe(200);
    expect(timeStretch([], SR, 2)).toEqual([]);
  });

  it('rejects invalid speeds', () => {
    expect(() => timeStretch([sine(440, 0.1)], SR, 0)).toThrow(RangeError);
    expect(() => timeStretch([sine(440, 0.1)], SR, -1)).toThrow(RangeError);
    expect(() => timeStretch([sine(440, 0.1)], SR, NaN)).toThrow(RangeError);
  });

  it('works at other sample rates', () => {
    const sr = 16000;
    const input = new Float32Array(sr);
    for (let i = 0; i < sr; i++) input[i] = 0.8 * Math.sin(2 * Math.PI * 440 * (i / sr));
    const [out] = timeStretch([input], sr, 2);
    expect(out.length).toBe(sr / 2);
    const a = Math.floor(out.length * 0.1), b = Math.floor(out.length * 0.9);
    let crossings = 0;
    for (let i = a + 1; i < b; i++) if ((out[i - 1] < 0 && out[i] >= 0) || (out[i - 1] >= 0 && out[i] < 0)) crossings++;
    const f = crossings / 2 / ((b - a) / sr);
    expect(Math.abs(f - 440) / 440).toBeLessThan(0.05);
  });
});
