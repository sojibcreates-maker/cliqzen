import { describe, it, expect } from 'vitest';
import { initialSegments, addFreeze, outputDuration, outToSrc, srcToOut, removeSrcRanges, splitAt, deleteRange } from '../timeline';
import { programDuration, resolveProgram, programFrames } from '../program';
import { parseWhisperJson, groupWords, toSrt, toVtt, fmtSrtTime, isFiller, fillerRanges, parseTranslation, translationPrompt, captionAt } from '../captions';
import { envelopeFromSamples, silenceRanges, speechActivity, duckingGains } from '../audioAnalysis';
import { reframeViewport } from '../reframe';
import { chaptersText, chaptersValidForYouTube, descriptionTemplate } from '../chapters';
import { typingBursts, typingZooms, applyPreset, mergeRegions, ZOOM_PRESETS } from '../zoom';
import { matchWindow, msUntil } from '../schedule';
import { defaultEdit, upgradeEdit, autoZoomsFor } from '../defaults';

describe('freeze frames', () => {
  it('adds hold time and maps to a single source frame', () => {
    const s = addFreeze(initialSegments(10000), 4000, 1500);
    expect(outputDuration(s)).toBe(11500);
    expect(s.some((x) => x.freeze)).toBe(true);
    expect(outToSrc(s, 4700).src).toBe(4000);
    expect(outToSrc(s, 4700).freeze).toBe(true);
    expect(outToSrc(s, 6000).src).toBe(4500);
    expect(srcToOut(s, 4500)).toBe(6000);
  });
  it('split ignores freezes and delete can shorten them', () => {
    const s = addFreeze(initialSegments(10000), 4000, 2000);
    expect(splitAt(s, 4500)).toBe(s);
    const d = deleteRange(s, 4000, 5000);
    expect(outputDuration(d)).toBe(11000);
  });
});

describe('program (intro/outro)', () => {
  it('maps intro, main, outro', () => {
    const e = defaultEdit(10000, null);
    e.brand!.intro.enabled = true; e.brand!.outro.enabled = true;
    expect(programDuration(e)).toBe(2500 + 10000 + 2500);
    expect(resolveProgram(e, 1000).part).toBe('intro');
    const m = resolveProgram(e, 3500);
    expect(m.part === 'main' && m.src).toBe(1000);
    expect(resolveProgram(e, 13000).part).toBe('outro');
    expect(programFrames(e, 10).length).toBe(150);
  });
});

describe('captions', () => {
  const json = { transcription: [
    { offsets: { from: 0, to: 400 }, text: ' Hello' }, { offsets: { from: 400, to: 800 }, text: ' world.' },
    { offsets: { from: 2000, to: 2300 }, text: ' um' }, { offsets: { from: 2300, to: 2900 }, text: ' আমি' },
    { offsets: { from: 3000, to: 3100 }, text: ' [BLANK_AUDIO]' },
  ] };
  it('parses whisper json and groups lines', () => {
    const w = parseWhisperJson(json, 100);
    expect(w).toHaveLength(4);
    expect(w[0]).toEqual({ start: 100, end: 500, text: 'Hello' });
    const caps = groupWords(w);
    expect(caps.map((c) => c.text)).toEqual(['Hello world.', 'um আমি']);
    expect(captionAt(caps, 2500)?.text).toBe('um আমি');
  });
  it('srt / vtt', () => {
    expect(fmtSrtTime(3723004)).toBe('01:02:03,004');
    const items = [{ start: 0, end: 1500, text: 'Hi' }];
    expect(toSrt(items)).toBe('1\n00:00:00,000 --> 00:00:01,500\nHi\n');
    expect(toVtt(items)).toContain('WEBVTT');
    expect(toVtt(items)).toContain('00:00:00.000 --> 00:00:01.500');
  });
  it('fillers incl. Bangla', () => {
    expect(isFiller('Um,')).toBe(true);
    expect(isFiller('আম্ম')).toBe(true);
    expect(isFiller('আমি')).toBe(false);
    expect(fillerRanges(parseWhisperJson(json))).toEqual([{ start: 1960, end: 2340 }]);
  });
  it('translation parsing', () => {
    expect(translationPrompt(['a'], 'English').messages).toHaveLength(2);
    expect(parseTranslation('Sure: ["x","y"]', 2)).toEqual(['x', 'y']);
    expect(parseTranslation('["x"]', 2)).toBeNull();
  });
});

describe('audio analysis', () => {
  const sr = 8000;
  const sig = new Float32Array(sr * 4);
  for (let i = 0; i < sig.length; i++) { const t = i / sr; const loud = t < 1 || t > 3; sig[i] = (loud ? 0.5 : 0.001) * Math.sin(2 * Math.PI * 220 * t); }
  const env = envelopeFromSamples(sig, sr, 20);
  it('finds the silence between speech', () => {
    const r = silenceRanges(env, { minMs: 800, padMs: 100 });
    expect(r).toHaveLength(1);
    expect(r[0].start).toBeGreaterThan(1050); expect(r[0].start).toBeLessThan(1200);
    expect(r[0].end).toBeGreaterThan(2800); expect(r[0].end).toBeLessThan(2960);
  });
  it('ducks under speech', () => {
    const act = speechActivity(env);
    const g = duckingGains(act, 20, 0.7);
    expect(g[25]).toBeCloseTo(0.3, 1); // 0.5 s: speech
    expect(g[110]).toBeCloseTo(1, 1);  // 2.2 s: quiet
  });
  it('removeSrcRanges cuts silence from the clip', () => {
    const s = removeSrcRanges(initialSegments(4000), [{ start: 1100, end: 2900 }]);
    expect(outputDuration(s)).toBe(2200);
  });
});

describe('reframe', () => {
  it('9:16 crop follows the cursor and stays inside', () => {
    const z = { scale: 1, cx: 0.5, cy: 0.5, amount: 0 };
    const v = reframeViewport(16 / 9, 9 / 16, z, { x: 0.95, y: 0.5 });
    expect(v.w).toBeCloseTo((9 / 16) / (16 / 9));
    expect(v.h).toBe(1);
    expect(v.x + v.w).toBeCloseTo(1);
    const zz = reframeViewport(16 / 9, 9 / 16, { scale: 2, cx: 0.3, cy: 0.3, amount: 1 }, null);
    expect(zz.x + zz.w / 2).toBeCloseTo(0.3);
  });
});

describe('chapters', () => {
  it('formats youtube chapters', () => {
    expect(chaptersText([{ at: 65000, title: 'Setup' }])).toBe('00:00 Intro\n01:05 Setup');
    expect(chaptersValidForYouTube([{ at: 0 }, { at: 20000 }, { at: 40000 }], 60000)).toBe(true);
    expect(chaptersValidForYouTube([{ at: 0 }, { at: 5000 }, { at: 40000 }], 60000)).toBe(false);
    expect(descriptionTemplate('T', [{ at: 0, title: 'A' }])).toContain('00:00 A');
  });
});

describe('typing zoom & presets', () => {
  it('detects bursts and focuses the last click', () => {
    const keys = [5000, 5200, 5400, 5600, 5800, 6000, 9000];
    expect(typingBursts(keys)).toEqual([{ start: 5000, end: 6000, count: 6 }]);
    const z = typingZooms(keys, [{ t: 4000, x: 0.2, y: 0.7, button: 'left' }], () => ({ x: 0.9, y: 0.9 }));
    expect(z).toHaveLength(1);
    expect(z[0].focus).toEqual({ x: 0.2, y: 0.7 });
    const z2 = typingZooms(keys, [], () => ({ x: 0.9, y: 0.9 }));
    expect(z2[0].focus).toEqual({ x: 0.9, y: 0.9 });
  });
  it('presets rescale depth', () => {
    const r = [{ id: 'a', start: 0, end: 1000, depth: 2.5, focus: { x: 0.5, y: 0.5 }, followCursor: false }];
    expect(applyPreset(r, 'subtle')[0].depth).toBe(ZOOM_PRESETS.subtle.maxDepth);
    expect(applyPreset(r, 'strong')[0].depth).toBe(ZOOM_PRESETS.strong.maxDepth);
    expect(mergeRegions([...r, { ...r[0], id: 'b', start: 1100, end: 2000 }])).toHaveLength(1);
  });
  it('auto zooms include typing bursts', () => {
    const tel: any = { version: 1, bounds: null, samples: [{ t: 0, x: 0.5, y: 0.5 }], clicks: [], markers: [], keys: [1000, 1200, 1400, 1600, 1800], cursorHidden: true, cursorMapped: true, durationMs: 10000 };
    expect(autoZoomsFor(10000, tel).length).toBe(1);
    expect(autoZoomsFor(10000, tel, 'normal', false).length).toBe(0);
    // typing between two click zooms stays separate and does not stretch them
    const tel2: any = { ...tel, clicks: [{ t: 2000, x: 0.2, y: 0.2, button: 'left' }, { t: 9000, x: 0.8, y: 0.8, button: 'left' }], keys: [5000, 5150, 5300, 5450, 5600, 5750] };
    const z = autoZoomsFor(12000, tel2);
    expect(z.length).toBe(3);
    expect(z[0].end).toBe(3600);
    expect(z[1].focus).toEqual({ x: 0.2, y: 0.2 });
  });
});

describe('schedule & upgrade', () => {
  it('matches windows and computes delays', () => {
    expect(matchWindow([{ name: 'Visual Studio Code' }], 'code')?.name).toBe('Visual Studio Code');
    expect(matchWindow([{ name: 'x' }], '')).toBeNull();
    expect(msUntil('2030-01-01T00:00', new Date('2029-12-31T23:59').getTime())).toBe(60000);
  });
  it('upgrades a v1.0 edit', () => {
    const e = defaultEdit(1000, null) as any;
    delete e.captions; delete e.brand; delete e.camFx;
    const u = upgradeEdit(e);
    expect(u.captions).toEqual([]); expect(u.brand?.intro.enabled).toBe(false); expect(u.camFx?.mode).toBe('none');
  });
});
