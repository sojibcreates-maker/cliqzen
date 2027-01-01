import { describe, expect, it } from 'vitest';
import { mistakeCutRanges, normalizeMistakes } from '../mistakes';
import { removeSrcRanges, outputDuration, initialSegments } from '../timeline';
import { defaultEdit, upgradeEdit } from '../defaults';
import type { Caption, Telemetry } from '../types';

const cap = (words: Array<[number, number, string]>): Caption[] => [{
  id: 'c1', start: words[0][0], end: words[words.length - 1][1],
  text: words.map((w) => w[2]).join(' '),
  words: words.map(([start, end, text]) => ({ start, end, text })),
}];

describe('v1.6 mistake markers: normalize', () => {
  it('sorts, rounds, drops junk and merges near-duplicates', () => {
    expect(normalizeMistakes([9000, 1000.4, 1100, -5, NaN, 'x', null])).toEqual([1000, 9000]);
    expect(normalizeMistakes(undefined)).toEqual([]);
    expect(normalizeMistakes('nope')).toEqual([]);
  });
});

describe('v1.6 mistake cut ranges', () => {
  it('empty in, empty out', () => {
    expect(mistakeCutRanges([], undefined, 60000)).toEqual([]);
    expect(mistakeCutRanges(undefined, undefined, 60000)).toEqual([]);
  });

  it('without captions cuts mark-5s .. mark+300ms', () => {
    expect(mistakeCutRanges([20000], undefined, 60000)).toEqual([{ start: 15000, end: 20300 }]);
    expect(mistakeCutRanges([20000], [], 60000)).toEqual([{ start: 15000, end: 20300 }]);
  });

  it('clamps to the recording bounds', () => {
    expect(mistakeCutRanges([2000], undefined, 60000)).toEqual([{ start: 0, end: 2300 }]);
    expect(mistakeCutRanges([59800], undefined, 60000)).toEqual([{ start: 54800, end: 60000 }]);
    expect(mistakeCutRanges([70000], undefined, 60000)).toEqual([]); // past the end: nothing to cut
  });

  it('with captions cuts from the first word after the previous pause, keeping the pause', () => {
    const captions = cap([
      [1000, 1400, 'welcome'], [1500, 2000, 'back'], // good take
      // 1.2 s pause
      [3200, 3600, 'now'], [3700, 4200, 'click'], [4300, 5000, 'the—'], // flub, mark at 5400
      [6500, 6900, 'now'], [7000, 7500, 'click'], // retake
    ]);
    expect(mistakeCutRanges([5400], captions, 20000)).toEqual([{ start: 3200, end: 5700 }]);
  });

  it('falls back to mark-5s when speech has no pause within reach', () => {
    const words: Array<[number, number, string]> = [];
    for (let t = 0; t < 40000; t += 400) words.push([t, t + 350, 'w']); // 50 ms gaps only
    expect(mistakeCutRanges([30000], cap(words), 40000)).toEqual([{ start: 25000, end: 30300 }]);
  });

  it('uses caption-level timing when words are missing', () => {
    const captions: Caption[] = [
      { id: 'a', start: 1000, end: 3000, text: 'intro' },
      { id: 'b', start: 4500, end: 8000, text: 'flubbed line' },
      { id: 'c', start: 9500, end: 13000, text: 'retake' },
    ];
    expect(mistakeCutRanges([8300], captions, 20000)).toEqual([{ start: 4500, end: 8600 }]);
  });

  it('merges overlapping ranges from nearby marks', () => {
    expect(mistakeCutRanges([20000, 23000, 50000], undefined, 90000)).toEqual([
      { start: 15000, end: 23300 },
      { start: 45000, end: 50300 },
    ]);
  });

  it('ranges feed removeSrcRanges and shorten the output', () => {
    const segs = removeSrcRanges(initialSegments(60000), mistakeCutRanges([20000], undefined, 60000));
    expect(outputDuration(segs)).toBe(60000 - 5300);
    expect(segs.map((s) => [s.srcStart, s.srcEnd])).toEqual([[0, 15000], [20300, 60000]]);
  });
});

describe('v1.6 mistake seeding into edit state', () => {
  const tel = (mistakes?: number[]): Telemetry => ({
    version: 1, bounds: null, samples: [], clicks: [], markers: [],
    cursorHidden: false, cursorMapped: false, durationMs: 60000, mistakes,
  });

  it('defaultEdit seeds mistakes from telemetry', () => {
    expect(defaultEdit(60000, tel([12000, 30000])).mistakes).toEqual([12000, 30000]);
    expect(defaultEdit(60000, tel()).mistakes).toEqual([]);
    expect(defaultEdit(60000, null).mistakes).toEqual([]);
  });

  it('upgradeEdit seeds only when the field is absent (cut mistakes stay cut)', () => {
    const old = defaultEdit(60000, null);
    delete old.mistakes;
    expect(upgradeEdit(old, tel([12000])).mistakes).toEqual([12000]);
    const cut = { ...defaultEdit(60000, null), mistakes: [] };
    expect(upgradeEdit(cut, tel([12000])).mistakes).toEqual([]);
    const kept = { ...defaultEdit(60000, null), mistakes: [30000, 12000] };
    expect(upgradeEdit(kept, tel([12000])).mistakes).toEqual([12000, 30000]);
  });
});
