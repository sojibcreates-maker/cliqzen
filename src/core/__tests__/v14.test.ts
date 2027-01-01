import { describe, it, expect } from 'vitest';
import { defaultEdit } from '../defaults';
import { convertToVertical, revertVertical, followCrop, splitBoxes, coverCrop, easeFocus } from '../vertical';
import { SAFE_ZONES, safeRect, isSafe, safeCaptionY } from '../safezones';
import { STYLE_PRESETS, applyStyle } from '../styles';
import { BACKGROUNDS, searchBackgrounds, meshPoints, rng } from '../backgrounds';
import { CURSORS, cursorDef, stateForType, resolveState, idleAlpha, trailOffsets, searchCursors } from '../cursors';
import { FX_DEFS, gradeFilter, fxEnvelope, shakeOffset, glitchSlices, burstParticles, makeFx } from '../fx14';
import { TEMPLATES14, TRANSITIONS14, transition14Params } from '../templates14';
import { transitionParams } from '../effects';
import { tinyToWords, parseTinyChunks, gapsFromWords, modelForLang, wavToFloat32, HF_MODEL_URL } from '../tinyasr';
import { snapTime, snapTargets, rippleDelete, deleteMany, applyTracks, toggleTrack, addMarker, nextMarker, toggleInSelection } from '../timeline14';
import { outputSize } from '../layout';
import { outputDuration } from '../timeline';

const E = () => defaultEdit(10000, null);

describe('v1.4 vertical conversion', () => {
  it('converts to 9:16 and back', () => {
    const e = convertToVertical(E(), { mode: 'blur' });
    expect(e.look.aspect).toBe('9:16'); expect(e.vertical?.enabled).toBe(true); expect(e.look.padding).toBeCloseTo(0.04);
    expect(outputSize(e.look.aspect, '1080p')).toEqual({ width: 1080, height: 1920 });
    const r = revertVertical(e); expect(r.look.aspect).toBe('16:9'); expect(r.vertical?.enabled).toBe(false); expect(r.look.padding).toBeCloseTo(0.07);
  });
  it('re-converting keeps the original aspect to revert to', () => {
    const e = convertToVertical(convertToVertical(E(), { aspect: '1:1' }), { aspect: '4:5' });
    expect(e.look.aspect).toBe('4:5'); expect(e.vertical?.prevAspect).toBe('16:9');
    expect(outputSize('4:5', '1080p')).toEqual({ width: 1080, height: 1350 });
  });
  it('follow crop has the output aspect and stays inside the frame', () => {
    const c = followCrop(16 / 9, 9 / 16, { x: 0.98, y: 0.5 });
    expect((c.w * 16) / (c.h * 9)).toBeCloseTo(9 / 16, 3); expect(c.x + c.w).toBeLessThanOrEqual(1 + 1e-9); expect(c.h).toBeCloseTo(1);
    const z = followCrop(16 / 9, 9 / 16, { x: 0.5, y: 0.5 }, 2); expect(z.w).toBeCloseTo(c.w / 2); expect(z.x).toBeCloseTo(0.5 - z.w / 2);
  });
  it('split boxes, cover crop and focus easing', () => {
    const b = splitBoxes(0.62); expect(b.screen.h + b.cam.h).toBeCloseTo(1); expect(splitBoxes(0.99).screen.h).toBe(0.8);
    const cc = coverCrop(1280, 720, 1080, 728); expect(cc.w / cc.h).toBeCloseTo(1080 / 728, 3); expect(cc.x).toBeGreaterThanOrEqual(0);
    const f = easeFocus({ x: 0, y: 0 }, { x: 1, y: 1 }, 280); expect(f.x).toBeGreaterThan(0.6); expect(f.x).toBeLessThan(0.65);
  });
});
describe('v1.4 safe zones', () => {
  it('blocks TikTok UI areas and keeps a clear band', () => {
    const r = safeRect('tiktok'); expect(r.y).toBeCloseTo(150 / 1920); expect(r.y + r.h).toBeCloseTo(1500 / 1920); expect(r.x + r.w).toBeCloseTo(940 / 1080);
    expect(isSafe('tiktok', { x: 0.1, y: 0.4, w: 0.5, h: 0.1 })).toBe(true); expect(isSafe('tiktok', { x: 0.1, y: 0.85, w: 0.5, h: 0.05 })).toBe(false);
    for (const p of ['tiktok', 'reels', 'shorts'] as const) { const y = safeCaptionY(p); expect(isSafe(p, { x: 0.1, y: y - 0.04, w: 0.7, h: 0.08 })).toBe(true); expect(SAFE_ZONES[p].blocked.length).toBe(3); }
  });
});
describe('v1.4 style presets', () => {
  it('has the named styles and applies them in one step', () => {
    const names = STYLE_PRESETS.map((s) => s.name);
    for (const n of ['Modern Clean', 'Glass', 'Neon Dark', 'Minimal Paper', 'Bold Creator', 'Soft Pastel']) expect(names).toContain(n);
    const e = applyStyle(E(), 'neon-dark');
    expect(e.look.background.type).toBe('preset'); expect(e.look.background.presetId).toBe('neon-glow'); expect(e.cursor.style).toBe('neon-cyan'); expect(e.captionStyle?.kinetic).toBe('tiktok'); expect(e.styleId).toBe('neon-dark'); expect(e.look.aspect).toBe('16:9');
    for (const s of STYLE_PRESETS) { if (s.bg.type === 'preset') expect(BACKGROUNDS.some((b) => b.id === s.bg.presetId)).toBe(true); expect(cursorDef(s.cursor.style!) || ['arrow'].includes(s.cursor.style!)).toBeTruthy(); }
  });
});
describe('v1.4 backgrounds', () => {
  it('40+ unique procedural backgrounds across categories, searchable', () => {
    expect(BACKGROUNDS.length).toBeGreaterThanOrEqual(40); expect(new Set(BACKGROUNDS.map((b) => b.id)).size).toBe(BACKGROUNDS.length);
    expect(BACKGROUNDS.filter((b) => b.animated).length).toBeGreaterThanOrEqual(5);
    expect(searchBackgrounds('aurora').length).toBeGreaterThanOrEqual(5); expect(searchBackgrounds('', 'fav', ['pat-dots']).map((b) => b.id)).toEqual(['pat-dots']); expect(searchBackgrounds('নিয়ন').length).toBeGreaterThan(0);
  });
  it('mesh points are deterministic and animate slowly', () => {
    expect(meshPoints(7, 4)).toEqual(meshPoints(7, 4)); const a = meshPoints(7, 4, 0, true)[0], b = meshPoints(7, 4, 1000, true)[0];
    expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeLessThan(0.05); expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThan(0); const r = rng(3); expect(r()).not.toBe(r());
  });
});
describe('v1.4 cursors', () => {
  it('30+ designs, categories, states, idle and trail', () => {
    expect(CURSORS.length).toBeGreaterThanOrEqual(30); expect(new Set(CURSORS.map((c) => c.id)).size).toBe(CURSORS.length);
    expect(searchCursors('', 'cute').length).toBeGreaterThanOrEqual(5); expect(cursorDef('mascot')?.shape).toBe('mascot');
    expect(stateForType('IBeam')).toBe('text'); expect(stateForType('hand')).toBe('hand'); expect(stateForType(undefined)).toBe('pointer');
    expect(resolveState(cursorDef('neon-cyan')!, 'hand').shape).toBe('hand'); expect(resolveState(cursorDef('dot-white')!, 'text').shape).toBe('dot');
    const s = [{ t: 0, x: 0.1, y: 0.1 }, { t: 100, x: 0.5, y: 0.5 }, { t: 3000, x: 0.5, y: 0.5 }];
    expect(idleAlpha(s, 500)).toBe(1); expect(idleAlpha(s, 1700)).toBeCloseTo(0.667, 2); expect(idleAlpha(s, 2500)).toBe(0);
    expect(trailOffsets(0)).toEqual([]); expect(trailOffsets(1).length).toBe(10);
  });
});
describe('v1.4 effects', () => {
  it('30+ effects incl. 12 grades; envelope, grades, deterministic shake/glitch/bursts', () => {
    expect(FX_DEFS.length).toBeGreaterThanOrEqual(30); expect(FX_DEFS.filter((f) => f.cat === 'grade').length).toBe(12);
    expect(gradeFilter('grade-noir', 1)).toBe('grayscale(1) contrast(1.3)'); expect(gradeFilter('grade-noir', 0)).toBe('grayscale(0) contrast(1)'); expect(gradeFilter('x', 1)).toBe('none');
    const it = makeFx('glitch', 1000, 100000); expect(it.end - it.start).toBe(1200);
    expect(fxEnvelope(it, 999)).toBe(0); expect(fxEnvelope(it, 1125)).toBeCloseTo(0.5); expect(fxEnvelope(it, 1600)).toBe(1);
    expect(shakeOffset(3, 500, 1)).toEqual(shakeOffset(3, 500, 1)); expect(glitchSlices(5, 100, 1)).toEqual(glitchSlices(5, 120, 1));
    const p0 = burstParticles(9, 0), p1 = burstParticles(9, 800); expect(p0[0].x).toBe(0); expect(p1[0].alpha).toBeLessThan(1);
  });
});
describe('v1.4 templates + transitions', () => {
  it('60+ templates in the requested groups and 15 transitions', () => {
    expect(TEMPLATES14.length + TRANSITIONS14.length).toBeGreaterThanOrEqual(60);
    const by = (k: string) => TEMPLATES14.filter((t) => t.kind === k).length;
    expect(by('lower')).toBe(15); expect(by('callout')).toBe(10); expect(by('title')).toBe(10); expect(by('outro')).toBe(8); expect(by('social')).toBe(5); expect(by('progress')).toBe(3);
    expect(TRANSITIONS14.length).toBe(15); expect(new Set(TEMPLATES14.map((t) => t.id)).size).toBe(TEMPLATES14.length);
    for (const tr of TRANSITIONS14) { const a = transitionParams(tr.id, 1), m = transition14Params(tr.id, 0.3); expect(a).toBeTruthy(); expect(m).toBeTruthy(); }
    expect(transition14Params('iris', 1)!.circle).toBeCloseTo(1); expect(transition14Params('whipLeft', 0)!.blur).toBeGreaterThan(30);
  });
});
describe('v1.4 tinyasr parsing', () => {
  it('maps words (s → ms), glues punctuation / join pieces, drops paragraph breaks', () => {
    const raw = parseTinyChunks(['[{"text":"আমি","start":0,"end":0.04},{"text":"বাংলায়","start":0.48,"end":0.84}]', 'bad', '[{"text":"\\n","start":1,"end":1,"join":true},{"text":"বলি","start":1.6,"end":1.8},{"text":"।","start":1.8,"end":1.82},{"text":"ing","start":1.9,"end":2,"join":true}]']);
    const w = tinyToWords(raw, 500);
    expect(w.map((x) => x.text)).toEqual(['আমি', 'বাংলায়', 'বলি।ing']);
    expect(w[0]).toEqual({ start: 500, end: 620, text: 'আমি' }); expect(w[1].start).toBe(980); expect(w[2].end).toBe(2500);
  });
  it('silence gaps from word timestamps, model lookup, WAV decoding', () => {
    const g = gapsFromWords([{ start: 2000, end: 2500, text: 'a' }, { start: 2600, end: 3000, text: 'b' }, { start: 5000, end: 5400, text: 'c' }], 8000, 800, 150);
    expect(g).toEqual([{ start: 0, end: 1850 }, { start: 3150, end: 4850 }, { start: 5550, end: 8000 }]);
    expect(modelForLang('bn')?.file).toBe('bn.tzf'); expect(modelForLang('EN')?.file).toBe('en-es-it-pt.tzf'); expect(modelForLang('xx')).toBeNull();
    expect(HF_MODEL_URL('bn.tzf')).toBe('https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/bn.tzf.gz');
    const n = 4, buf = new Uint8Array(44 + n * 2), dv = new DataView(buf.buffer); const put = (o: number, s: string) => { for (let i = 0; i < s.length; i++) buf[o + i] = s.charCodeAt(i); };
    put(0, 'RIFF'); put(8, 'WAVE'); put(12, 'fmt '); dv.setUint32(16, 16, true); dv.setUint16(20, 1, true); dv.setUint16(22, 1, true); dv.setUint32(24, 16000, true); dv.setUint16(34, 16, true); put(36, 'data'); dv.setUint32(40, n * 2, true);
    dv.setInt16(44, 16384, true); dv.setInt16(46, -32768, true);
    const r = wavToFloat32(buf); expect(r.rate).toBe(16000); expect(r.pcm.length).toBe(4); expect(r.pcm[0]).toBeCloseTo(0.5); expect(r.pcm[1]).toBe(-1);
  });
});
describe('v1.4 timeline: snap, ripple, tracks, markers, multi-select', () => {
  it('snaps within the threshold only', () => { expect(snapTime(1040, [0, 1000, 2000], 50)).toBe(1000); expect(snapTime(1100, [0, 1000, 2000], 50)).toBe(1100); });
  it('ripple delete removes footage + contained items', () => {
    const e0 = E(); const e = { ...e0, zooms: [{ id: 'z1', start: 2000, end: 3000, depth: 2, focus: { x: 0.5, y: 0.5 }, followCursor: false }, { id: 'z2', start: 6000, end: 7000, depth: 2, focus: { x: 0.5, y: 0.5 }, followCursor: false }] };
    const r = rippleDelete(e, 2000, 4000); expect(outputDuration(r.segments)).toBe(8000); expect(r.zooms.map((z) => z.id)).toEqual(['z2']);
    expect(snapTargets(e, 123)).toContain(123); expect(snapTargets(e, undefined, 'z1')).not.toContain(3000);
  });
  it('tracks hide / mute / lock, markers and multi-select', () => {
    let e = { ...E(), zooms: [{ id: 'z1', start: 0, end: 1000, depth: 2, focus: { x: 0.5, y: 0.5 }, followCursor: false }] };
    e = toggleTrack(e, 'zoom', 'hidden'); expect(applyTracks(e).zooms).toEqual([]); expect(e.zooms.length).toBe(1);
    e = toggleTrack(e, 'aud', 'muted'); expect(applyTracks(e).audio.micMuted).toBe(true);
    const m1 = addMarker(e, 5000); const m2 = addMarker(m1.edit, 1000); expect(m2.edit.markers!.map((m) => m.t)).toEqual([1000, 5000]);
    expect(nextMarker(m2.edit, 1000, 1)).toBe(5000); expect(nextMarker(m2.edit, 1000, -1)).toBeNull();
    const sel = toggleInSelection(toggleInSelection([], { type: 'zoom', id: 'z1' }), { type: 'marker', id: m1.marker.id }); expect(sel.length).toBe(2);
    const d = deleteMany(m2.edit, sel); expect(d.zooms.length).toBe(0); expect(d.markers!.length).toBe(1);
  });
});
