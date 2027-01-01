import { describe, it, expect } from 'vitest';
import { transcriptWords, wordCutRanges, cutWords, isWordCut, restoreSrcRange, synthWords, sentenceOf } from '../transcript';
import { outputDuration, initialSegments, srcToOut } from '../timeline';
import { parseAiPlan, applyPlan, localPlan, pauseRanges, mistakeWordIdx, highlightRanges } from '../aiedit';
import { layoutAt, camGeomAt, avoidCursorCenter, LAYOUT_TRANSITION_MS } from '../camlayout';
import { spotlightAt, tiltFor, perspectiveStrip, applyCursorRanges, cursorHiddenAt, cursorStyleAt, keyCombos, comboAt, transitionAt, transitionParams, deviceLayout } from '../effects';
import { kineticState, chunkWords, chunkAt, bigText } from '../kinetic';
import { bitrateForTarget, estimateBytes, correctedBitrate, PLATFORM_PRESETS } from '../exportPresets';
import { isEmail, isPhone, isCard, luhn, detectSensitive, buildTracks, trackBoxAt, asciiDigits } from '../redact';
import { rectAt, mapToWindow, dipToPhysical, hwndFromSourceId } from '../winmap';
import { makeKey, chromaAlpha, keyImage } from '../chroma';
import { rowSignatures, findScrollOffset, stitchPlan } from '../stitch';
import { dubPlan, fitRate } from '../dub';
import { buildGuideSteps, guideHtml, guideMarkdown, applyRewrite } from '../guide';
import { concatTelemetry, putTake, takeOffsets } from '../retake';
import { workerScript, passwordHash, partCount, shareId } from '../share';
import { TEMPLATES, TRANSITIONS, templateAnim, makeTemplateItem } from '../templates';
import { defaultEdit, upgradeEdit } from '../defaults';
import type { Caption, Segment, WebcamSettings, Telemetry } from '../types';

const caps: Caption[] = [
  { id: 'c1', start: 0, end: 2000, text: 'Hello um hello world.', words: [{ start: 0, end: 400, text: 'Hello' }, { start: 500, end: 700, text: 'um' }, { start: 800, end: 1200, text: 'hello' }, { start: 1300, end: 2000, text: 'world.' }] },
  { id: 'c2', start: 3500, end: 5000, text: 'Click the button.', words: [{ start: 3500, end: 3900, text: 'Click' }, { start: 4000, end: 4300, text: 'the' }, { start: 4400, end: 5000, text: 'button.' }] },
];

describe('text-based editing', () => {
  const words = transcriptWords(caps);
  it('flattens and indexes words with sentence ends', () => {
    expect(words.map((w) => w.i)).toEqual([0, 1, 2, 3, 4, 5, 6]);
    expect(words[3].sentenceEnd).toBe(true);
    expect(sentenceOf(words, 5)).toEqual([4, 6]);
  });
  it('cut ranges merge contiguous words and split pauses', () => {
    const r = wordCutRanges(words, [1, 2]);
    expect(r).toHaveLength(1);
    expect(r[0].start).toBe(500 - 50); // half of the 100 ms gap before "um"
    expect(r[0].end).toBe(1200 + 50);
    expect(wordCutRanges(words, [1, 4])).toHaveLength(2);
  });
  it('cutting words strikes them through and shortens the clip; restore brings them back', () => {
    const segs = initialSegments(6000);
    const cut = cutWords(segs, words, [1]);
    expect(outputDuration(cut)).toBeLessThan(6000);
    expect(isWordCut(cut, words[1])).toBe(true);
    expect(isWordCut(cut, words[0])).toBe(false);
    const back = restoreSrcRange(cut, 450, 750, 6000);
    expect(isWordCut(back, words[1])).toBe(false);
    expect(outputDuration(back)).toBeCloseTo(6000, 0);
    expect(back).toHaveLength(1); // merged back into one segment
  });
  it('synthesizes word timing for captions without words', () => {
    const w = synthWords({ start: 1000, end: 3000, text: 'আমি বাংলায় কথা বলি' });
    expect(w).toHaveLength(4);
    expect(w[0].start).toBe(1000); expect(w[3].end).toBe(3000);
  });
});

describe('AI co-editor', () => {
  const words = transcriptWords(caps);
  it('parses model JSON and drops malformed ops', () => {
    const p = parseAiPlan('Sure! {"summary":"x","ops":[{"op":"cutWords","from":1,"to":"2"},{"op":"bogus"},{"op":"cut","start":10,"end":5},{"op":"chapter","at":3500,"title":"বোতাম"}]}');
    expect(p.ops).toHaveLength(2);
    expect(p.ops[0]).toMatchObject({ op: 'cutWords', from: 1, to: 2 });
  });
  it('applies a plan with a preview diff', () => {
    const e = defaultEdit(6000, null);
    const { edit, preview } = applyPlan(e, { summary: '', ops: [{ op: 'cutWords', from: 1, to: 1 }, { op: 'chapter', at: 3500, title: 'Button' }] }, words, 6000);
    expect(preview.removedMs).toBeGreaterThan(100);
    expect(preview.lines[0].text).toContain('um');
    expect(edit.chapters).toHaveLength(1);
    expect(e.segments).toHaveLength(1); // input untouched (pure)
  });
  it('local commands: pauses, mistakes, highlight', () => {
    expect(pauseRanges(words, 600)).toEqual([{ start: 2140, end: 3360 }]);
    expect(mistakeWordIdx(words)).toEqual([0, 1]); // "Hello um hello": filler + repeated word
    expect(localPlan('tighten pauses', words)!.ops[0]).toMatchObject({ op: 'tighten' });
    expect(localPlan('ভুলগুলো বাদ দাও', words)!.ops.length).toBeGreaterThan(0);
    const h = highlightRanges(words, 1500);
    expect(h.length).toBeGreaterThanOrEqual(1);
    const { preview } = applyPlan(defaultEdit(6000, null), localPlan('make a 2 second highlight', words)!, words, 6000);
    expect(preview.afterMs).toBeLessThan(4000);
  });
});

describe('camera layouts', () => {
  const wc: WebcamSettings = { show: true, shape: 'circle', x: 0.88, y: 0.82, size: 0.24, shrinkOnZoom: true, mirror: true };
  const blocks = [{ id: 'b1', start: 1000, end: 3000, layout: 'side' as const }, { id: 'b2', start: 3000, end: 5000, layout: 'full' as const }];
  it('animates into a block, morphs between touching blocks and back to the bubble', () => {
    expect(layoutAt(blocks, 500)).toMatchObject({ from: 'pip', to: 'pip', k: 1 });
    const mid = layoutAt(blocks, 1000 + LAYOUT_TRANSITION_MS / 2);
    expect(mid.from).toBe('pip'); expect(mid.to).toBe('side'); expect(mid.k).toBeCloseTo(0.5, 1);
    expect(layoutAt(blocks, 3100)).toMatchObject({ from: 'side', to: 'full' });
    expect(layoutAt(blocks, 5100)).toMatchObject({ from: 'full', to: 'pip' });
  });
  it('full camera fills the frame, side layout splits it', () => {
    const g = camGeomAt(blocks, wc, 16 / 9, 4500);
    expect(g.cam).toMatchObject({ x: 0, y: 0, w: 1, h: 1 });
    expect(g.screenAlpha).toBe(0);
    const s = camGeomAt(blocks, wc, 16 / 9, 2000);
    expect(s.screen.w).toBeCloseTo(0.66);
    expect(s.cam.x).toBeGreaterThan(0.6);
  });
  it('bubble moves away when the cursor comes near', () => {
    const far = avoidCursorCenter(wc, 16 / 9, 1000, () => ({ x: 0.2, y: 0.2 }));
    expect(far.x).toBeCloseTo(0.88);
    const near = avoidCursorCenter(wc, 16 / 9, 1000, () => ({ x: 0.87, y: 0.8 }));
    expect(near.x).toBeCloseTo(0.12);
  });
});

describe('effects', () => {
  it('spotlight fades in and out', () => {
    const r = [{ id: 's', start: 1000, end: 3000, radius: 0.15, dim: 0.6, softness: 0.4 }];
    expect(spotlightAt(r, 900)).toBeNull();
    expect(spotlightAt(r, 1000)!.k).toBe(0);
    expect(spotlightAt(r, 2000)!.k).toBe(1);
  });
  it('tilt follows zoom amount and focus side', () => {
    expect(tiltFor({ scale: 1, cx: 0.5, cy: 0.5, amount: 0 }, 1)).toEqual({ ry: 0, rx: 0, rz: 0 });
    const l = tiltFor({ scale: 2, cx: 0.2, cy: 0.5, amount: 1 }, 1), r = tiltFor({ scale: 2, cx: 0.8, cy: 0.5, amount: 1 }, 1);
    expect(Math.sign(l.ry)).toBe(-Math.sign(r.ry));
    const a = perspectiveStrip(0, 10), b = perspectiveStrip(1, 10);
    expect(a.scale).not.toBeCloseTo(b.scale);
  });
  it('cursor ranges straighten paths, hide and restyle', () => {
    const samples = Array.from({ length: 61 }, (_, i) => ({ t: i * 50, x: i / 60, y: 0.5 + 0.2 * Math.sin(i) }));
    const out = applyCursorRanges(samples, [{ id: 'r', start: 500, end: 2500, straighten: 1 }]);
    const mid = out.find((s) => s.t >= 1500)!;
    expect(mid.y).toBeCloseTo(0.5 + (0.2 * Math.sin(10) + 0.2 * Math.sin(50)) / 2, 1);
    expect(cursorHiddenAt([{ id: 'h', start: 0, end: 100, hide: true }], 50)).toBe(true);
    expect(cursorStyleAt([{ id: 'h', start: 0, end: 100, style: 'dot' }], 50, 'arrow')).toBe('dot');
  });
  it('keystrokes group into shortcuts and typing runs', () => {
    const c = keyCombos([{ t: 0, key: 'S', ctrl: true, shift: true }, { t: 2000, key: 'h' }, { t: 2100, key: 'i' }, { t: 4000, key: 'Enter' }]);
    expect(c.map((x) => x.label)).toEqual(['Ctrl + S', 'hi', 'Enter']);
    expect(keyCombos([{ t: 0, key: 'a' }], true)).toHaveLength(0);
    expect(comboAt(c, 2150)!.combo.label).toBe('hi');
  });
  it('transitions centre on the cut into a clip', () => {
    const segs: Segment[] = [{ id: 'a', srcStart: 0, srcEnd: 2000, speed: 1 }, { id: 'b', srcStart: 3000, srcEnd: 5000, speed: 1 }];
    const tr = [{ id: 't', segId: 'b', kind: 'fade' as const, ms: 600 }];
    expect(transitionAt(tr, segs, 1500)).toBeNull();
    expect(transitionAt(tr, segs, 2000)!.p).toBeCloseTo(0);
    expect(transitionParams('fade', 0).alpha).toBe(0);
    expect(transitionParams('fade', 1).alpha).toBe(1);
    expect(transitionAt([{ id: 'x', segId: 'a', kind: 'fade', ms: 600 }], segs, 0)).toBeNull();
  });
  it('device frames keep the screen aspect inside the available box', () => {
    for (const d of ['laptop', 'browser', 'phone', 'phoneNotch', 'tablet'] as const) {
      const l = deviceLayout(d, { x: 0, y: 0, w: 1600, h: 900 }, 16 / 9)!;
      expect(l.screen.w / l.screen.h).toBeCloseTo(16 / 9, 3);
      expect(l.outer.x).toBeGreaterThanOrEqual(-0.01);
      expect(l.outer.y + l.outer.h + (l.base?.h ?? 0)).toBeLessThanOrEqual(900.5);
    }
    expect(deviceLayout('none', { x: 0, y: 0, w: 1, h: 1 }, 1)).toBeNull();
  });
});

describe('kinetic captions', () => {
  const w = { start: 1000, end: 1400, text: 'ভালো' };
  it('pop hides words until they are spoken and overshoots', () => {
    expect(kineticState('pop', w, 800).visible).toBe(false);
    const s = kineticState('pop', w, 1000 + 60);
    expect(s.visible).toBe(true); expect(s.scale).toBeGreaterThan(1);
    expect(kineticState('pop', w, 2000).scale).toBeCloseTo(1);
  });
  it('karaoke fills across the word; bounce lifts it', () => {
    expect(kineticState('karaoke', w, 1200).fill).toBeCloseTo(0.5);
    expect(kineticState('bounce', w, 1050).dy).toBeLessThan(0);
  });
  it('tiktok chunks are short and switch at pauses', () => {
    const ws = [{ start: 0, end: 200, text: 'one' }, { start: 220, end: 400, text: 'two' }, { start: 420, end: 600, text: 'three' }, { start: 620, end: 800, text: 'four' }, { start: 2000, end: 2200, text: 'five' }];
    const ch = chunkWords(ws);
    expect(ch.map((c) => c.length)).toEqual([3, 1, 1]);
    expect(chunkAt(ch, 700)![0].text).toBe('four');
    expect(bigText('hello')).toBe('HELLO'); expect(bigText('আমি')).toBe('আমি');
  });
});

describe('export size targets', () => {
  it('bitrate lands under the target', () => {
    const target = 16 * 1024 * 1024, dur = 120_000;
    const v = bitrateForTarget(target, dur);
    expect(estimateBytes(v, dur)).toBeLessThan(target);
    expect(estimateBytes(v, dur)).toBeGreaterThan(target * 0.9);
    expect(correctedBitrate(1_000_000, 30e6, 24e6)).toBeLessThan(800_000);
    expect(PLATFORM_PRESETS.map((p) => p.id)).toEqual(['youtube', 'shorts', 'tiktok', 'reels', 'facebook', 'whatsapp', 'email']);
    expect(PLATFORM_PRESETS.find((p) => p.id === 'email')!.maxBytes).toBeLessThan(25 * 1024 * 1024);
  });
});

describe('redaction', () => {
  it('regexes', () => {
    expect(isEmail('contact: bonna@example.com')).toBe(true);
    expect(isPhone('+880 1712-345678')).toBe(true);
    expect(isPhone('০১৭১২৩৪৫৬৭৮')).toBe(true);
    expect(isPhone('12/05/2026')).toBe(false);
    expect(luhn('4111 1111 1111 1111')).toBe(true);
    expect(isCard('4111 1111 1111 1112')).toBe(false);
    expect(asciiDigits('০১২')).toBe('012');
  });
  it('detects on OCR lines including password fields and split numbers', () => {
    const W = (text: string, x: number) => ({ text, x, y: 0.1, w: 0.05, h: 0.02 });
    const d = detectSensitive([
      { text: 'Email bonna@mail.com', words: [W('Email', 0.1), W('bonna@mail.com', 0.2)] },
      { text: 'Card 4111 1111 1111 1111', words: [W('Card', 0.1), W('4111', 0.2), W('1111', 0.26), W('1111', 0.32), W('1111', 0.38)] },
      { text: 'Password: hunter2', words: [W('Password:', 0.1), W('hunter2', 0.2)] },
      { text: 'Total 1,250.00', words: [W('Total', 0.1), W('1,250.00', 0.2)] },
    ]);
    expect(d.map((x) => x.kind).sort()).toEqual(['card', 'email', 'password']);
  });
  it('tracks detections over time and interpolates boxes', () => {
    const det = (x: number) => ({ kind: 'email' as const, text: 'a@b.co', x, y: 0.1, w: 0.1, h: 0.03 });
    const tr = buildTracks([{ t: 0, dets: [det(0.1)] }, { t: 1000, dets: [det(0.2)] }, { t: 9000, dets: [det(0.2)] }], 1000);
    expect(tr).toHaveLength(2);
    expect(trackBoxAt(tr[0].boxes, 500)!.x).toBeCloseTo(0.15);
  });
});

describe('window cursor mapping', () => {
  it('maps physical points into the tracked window rect', () => {
    const rects = [{ t: 0, x: 100, y: 100, w: 800, h: 600 }, { t: 1000, x: 300, y: 100, w: 800, h: 600 }];
    expect(rectAt(rects, 500)!.x).toBe(100);
    expect(rectAt(rects, 1500)!.x).toBe(300);
    expect(mapToWindow({ x: 500, y: 400 }, rects[0])).toEqual({ x: 0.5, y: 0.5, inside: true });
    expect(mapToWindow({ x: 50, y: 400 }, rects[0]).inside).toBe(false);
    expect(dipToPhysical({ x: 100, y: 50 }, { dip: { x: 0, y: 0 }, physical: { x: 0, y: 0 }, scale: 1.5 })).toEqual({ x: 150, y: 75 });
    expect(hwndFromSourceId('window:132456:0')).toBe('132456');
    expect(hwndFromSourceId('screen:0:0')).toBeNull();
  });
});

describe('chroma key + scrolling stitch', () => {
  it('keys out green and keeps skin tones', () => {
    const k = makeKey('#00b140', 0.3, 0.1, 0.5);
    expect(chromaAlpha(0, 177, 64, k)).toBe(0);
    expect(chromaAlpha(224, 172, 140, k)).toBe(1);
    const px = new Uint8ClampedArray([0, 180, 60, 255, 220, 170, 140, 255]);
    keyImage(px, k);
    expect(px[3]).toBe(0); expect(px[7]).toBe(255);
  });
  it('finds the scroll offset between two captures', () => {
    const W = 64, H = 120, page = 400;
    const content = (y: number) => (Math.sin(y * 0.37) * 100 + 128 + (y % 7) * 9) | 0;
    const shot = (scroll: number) => { const px = new Uint8ClampedArray(W * H * 4); for (let y = 0; y < H; y++) for (let x = 0; x < W; x++) { const v = content(y + scroll) + (x > 32 ? 10 : 0); const i = (y * W + x) * 4; px[i] = px[i + 1] = px[i + 2] = v; px[i + 3] = 255; } return px; };
    const a = rowSignatures(shot(0), W, H), b = rowSignatures(shot(37), W, H);
    expect(findScrollOffset(a, b, H).offset).toBe(37);
    const plan = stitchPlan(H, [37, 37]);
    expect(plan.height).toBe(H + 74);
    void page;
  });
});

describe('dubbing, guide, retakes, share, templates', () => {
  it('dub plan skips cut captions and merges short ones', () => {
    const segs: Segment[] = [{ id: 'a', srcStart: 0, srcEnd: 2500, speed: 1 }, { id: 'b', srcStart: 3400, srcEnd: 6000, speed: 1 }];
    const plan = dubPlan([...caps, { id: 'c3', start: 2600, end: 3000, text: 'cut away' }], segs);
    expect(plan.map((p) => p.capId)).toEqual(['c1', 'c2']);
    expect(plan[1].at).toBe(2600);
    expect(fitRate(3000, 2000)).toBe(1.25); expect(fitRate(1000, 2000)).toBe(1);
  });
  it('guide steps from clicks with narration; HTML + Markdown', () => {
    const steps = buildGuideSteps({ clicks: [{ t: 3700, x: 0.3, y: 0.4, button: 'left' }, { t: 3900, x: 0.31, y: 0.4, button: 'left' }, { t: 4800, x: 0.8, y: 0.5, button: 'left' }], captions: caps, chapters: [{ id: 'h', at: 3000, title: 'Saving' }], segments: initialSegments(6000) });
    expect(steps).toHaveLength(2);
    expect(steps[0].title).toBe('Click the button.');
    expect(steps[0].section).toBe('Saving');
    const html = guideHtml('How to <save>', steps);
    expect(html).toContain('&lt;save&gt;'); expect(html).toContain('class="step"');
    expect(guideMarkdown('T', steps, (s) => `img/${s.n}.png`)).toContain('![Step 2](img/2.png)');
    expect(applyRewrite(steps, '{"title":"X","steps":[{"title":"Open"},{"title":"Save","body":"b"}]}').steps[1].title).toBe('Save');
  });
  it('retakes replace a take and stitch telemetry with offsets', () => {
    const t = (n: number): Telemetry => ({ version: 1, bounds: null, samples: [{ t: 10, x: n, y: n }], clicks: [{ t: 20, x: n, y: n, button: 'left' }], markers: [], cursorHidden: true, cursorMapped: true, durationMs: 1000 });
    const takes = putTake(putTake([], { id: '1', folder: 'a', durationMs: 1000, createdAt: '', files: [] }, null), { id: '2', folder: 'b', durationMs: 2000, createdAt: '', files: [] }, null);
    expect(putTake(takes, { id: '3', folder: 'c', durationMs: 500, createdAt: '', files: [] }, 0).map((x) => x.id)).toEqual(['3', '2']);
    expect(takeOffsets(takes)).toEqual({ offsets: [0, 1000], total: 3000 });
    const tel = concatTelemetry([{ tel: t(0.1), durationMs: 1000 }, { tel: t(0.9), durationMs: 2000 }])!;
    expect(tel.clicks.map((c) => c.t)).toEqual([20, 1020]);
    expect(tel.durationMs).toBe(3000);
  });
  it('share worker: upload, password page, unlock, view counter, range requests', async () => {
    const src = workerScript().replace('export default', 'return');
    const worker = new Function(src)();
    const kv = new Map<string, string>();
    const objects = new Map<string, Uint8Array>();
    const parts = new Map<string, Uint8Array[]>();
    const env = {
      ADMIN: 'secret',
      KV: { get: async (k: string) => kv.get(k) ?? null, put: async (k: string, v: string) => void kv.set(k, v), delete: async (k: string) => void kv.delete(k) },
      BUCKET: {
        createMultipartUpload: async (key: string) => { parts.set(key, []); return { uploadId: 'u1' }; },
        resumeMultipartUpload: (key: string) => ({
          uploadPart: async (n: number, body: any) => { const b = new Uint8Array(await new Response(body).arrayBuffer()); parts.get(key)![n - 1] = b; return { partNumber: n, etag: 'e' + n }; },
          complete: async () => { const ps = parts.get(key)!; const all = new Uint8Array(ps.reduce((a, p) => a + p.length, 0)); let o = 0; for (const p of ps) { all.set(p, o); o += p.length; } objects.set(key, all); },
        }),
        head: async (key: string) => (objects.has(key) ? { size: objects.get(key)!.length } : null),
        get: async (key: string, opt?: any) => { const o = objects.get(key); if (!o) return null; const body = opt?.range ? o.slice(opt.range.offset, opt.range.offset + opt.range.length) : o; return { body, size: o.length, httpMetadata: { contentType: 'video/mp4' } }; },
        delete: async (key: string) => void objects.delete(key),
      },
    };
    const call = (path: string, init: RequestInit = {}) => worker.fetch(new Request('https://x.workers.dev' + path, init), env);
    const auth = { authorization: 'Bearer secret' };
    expect((await call('/api/ping')).status).toBe(401);
    const salt = 'abc', hash = await passwordHash('pw', salt);
    const c = await (await call('/api/create', { method: 'POST', headers: auth, body: JSON.stringify({ id: 'abcdef1234', title: 'Demo', size: 10, passwordHash: hash, salt }) })).json();
    expect(c.uploadId).toBe('u1');
    await call('/api/part?id=abcdef1234&uploadId=u1&n=1', { method: 'PUT', headers: auth, body: new Uint8Array([1, 2, 3, 4, 5]) });
    await call('/api/part?id=abcdef1234&uploadId=u1&n=2', { method: 'PUT', headers: auth, body: new Uint8Array([6, 7, 8, 9, 10]) });
    const done = await (await call('/api/complete', { method: 'POST', headers: auth, body: JSON.stringify({ id: 'abcdef1234', uploadId: 'u1', parts: [] }) })).json();
    expect(done.url).toBe('https://x.workers.dev/v/abcdef1234');
    const locked = await (await call('/v/abcdef1234')).text();
    expect(locked).toContain('protected');
    expect((await call('/f/abcdef1234')).status).toBe(403);
    const fd = new FormData(); fd.set('password', 'pw');
    const unlock = await call('/v/abcdef1234', { method: 'POST', body: fd });
    expect(unlock.status).toBe(303);
    const ck = unlock.headers.get('set-cookie')!.split(';')[0];
    const pageHtml = await (await call('/v/abcdef1234', { headers: { cookie: ck } })).text();
    expect(pageHtml).toContain('1 view');
    const r = await call('/f/abcdef1234', { headers: { cookie: ck, range: 'bytes=2-5' } });
    expect(r.status).toBe(206);
    expect([...new Uint8Array(await r.arrayBuffer())]).toEqual([3, 4, 5, 6]);
    expect((await (await call('/api/stats?id=abcdef1234', { headers: auth })).json()).views).toBe(1);
    expect(partCount(120 * 1024 * 1024)).toBe(3);
    expect(shareId(() => 0.5)).toHaveLength(10);
  });
  it('template library has 10 of each kind and animates in/out', () => {
    for (const k of ['lower', 'callout', 'title'] as const) expect(TEMPLATES.filter((t) => t.kind === k)).toHaveLength(10);
    expect(TRANSITIONS).toHaveLength(10);
    const it0 = makeTemplateItem(TEMPLATES[0], 1000, 60000);
    expect(templateAnim(it0, 900)).toBeNull();
    expect(templateAnim(it0, 1000)!.kin).toBe(0);
    expect(templateAnim(it0, 3000)!.k).toBe(1);
  });
  it('old projects upgrade with v1.3 fields', () => {
    const e = upgradeEdit({ ...defaultEdit(1000, null), effects: undefined, camLayouts: undefined } as any);
    expect(e.effects!.keys.show).toBe(false);
    expect(e.camLayouts).toEqual([]);
    expect(srcToOut(e.segments, 10)).toBe(10);
  });
});
