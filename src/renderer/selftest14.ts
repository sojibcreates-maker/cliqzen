// v1.4 headless verification steps: floating bar, record→stop→editor via the bar, tinyasr (Bangla + English +
// auto language), styles, backgrounds, cursors, effects, templates, TikTok convert + export, inspector layout at
// several window sizes, timeline tools, Home filter. Contact sheets of every new asset are written as PNGs.
import { api, joinPath, dirname } from './api';
import { testBridge } from './selftest';
import { renderFrame } from './render/compositor';
import { drawPresetBg } from './render/backgrounds';
import { drawCursor14 } from './render/cursorArt14';
import { drawTemplates } from './render/templates';
import { BACKGROUNDS } from '../core/backgrounds';
import { CURSORS } from '../core/cursors';
import { FX_DEFS, makeFx } from '../core/fx14';
import { TEMPLATES14, TRANSITIONS14 } from '../core/templates14';
import { makeTemplateItem } from '../core/templates';
import { STYLE_PRESETS, applyStyle } from '../core/styles';
import { convertToVertical, revertVertical } from '../core/vertical';
import { applyTracks, toggleTrack } from '../core/timeline14';
import { outputSize } from '../core/layout';
import { buildSmoothTrack } from '../core/cursor';
import { runExport } from './export/exporter';
import { generateCaptions, lastAsr } from './editor/tools';
import { outputDuration } from '../core/timeline';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor<T>(fn: () => T, timeout = 20000): Promise<T> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) { const v = fn(); if (v) return v; await sleep(120); }
  throw new Error('waitFor timeout');
}
type Step = (name: string, fn: () => Promise<any>) => Promise<void>;
export interface V14Ctx { result: any; step: Step; dir: string; log: (m: string) => void; lpPath?: string }

async function savePng(c: OffscreenCanvas, path: string) { const b = await c.convertToBlob({ type: 'image/png' }); await api.writeBinary(path, await b.arrayBuffer()); return path; }
function variance(ctx: OffscreenCanvasRenderingContext2D, w: number, h: number) {
  const d = ctx.getImageData(0, 0, w, h).data; let s = 0, s2 = 0, n = 0;
  for (let i = 0; i < d.length; i += 16) { const v = d[i] * 0.3 + d[i + 1] * 0.59 + d[i + 2] * 0.11; s += v; s2 += v * v; n++; }
  const m = s / n; return s2 / n - m * m;
}
function label(ctx: OffscreenCanvasRenderingContext2D, text: string, x: number, y: number, w: number) {
  ctx.fillStyle = 'rgba(0,0,0,.55)'; ctx.fillRect(x, y - 16, w, 16); ctx.fillStyle = '#fff'; ctx.font = '600 11px Inter, "Noto Sans Bengali", sans-serif'; ctx.textBaseline = 'middle'; ctx.fillText(text.slice(0, 30), x + 4, y - 8);
}

export async function runV14(c: V14Ctx) {
  const { step, result, dir } = c;
  const live = () => testBridge.editor;
  const shot = async (name: string) => { result.screens[name.replace(/\.png$/, '')] = await api.selftestScreenshot(name); };
  if (c.lpPath) { const old = live(); await testBridge.openProject!(c.lpPath); await waitFor(() => live() && live() !== old ? live() : null, 15000).catch(() => null); await sleep(1500); await live().waitReady(); }
  const ed0 = await waitFor(() => live());
  const base = ed0.getEdit();
  const media = await ed0.getMedia();
  const video = document.querySelector('video') as HTMLVideoElement;
  const track = media.telemetry ? buildSmoothTrack(media.telemetry.samples, 0.55) : null;
  const frameAt = (ctx: OffscreenCanvasRenderingContext2D, W: number, H: number, edit: any, t: number) => renderFrame({ ctx: ctx as any, width: W, height: H, edit, videoW: media.videoW, videoH: media.videoH, frame: video, webcam: null, webcamW: 0, webcamH: 0, tSrc: t, track, clicks: media.telemetry?.clicks ?? [], cursorMapped: !!media.telemetry?.cursorMapped, bgImage: null, cursorSamples: media.telemetry?.samples });

  // ---- tinyasr: Bangla, English, auto language (tinylid) ----
  await step('v14_tinyasr', async () => {
    const bn = await api.tinyasrTranscribe(joinPath(dir, 'bn-speech.wav'), 'bn');
    const en = await api.tinyasrTranscribe(joinPath(dir, 'en-speech.wav'), 'en');
    const auto = await api.tinyasrTranscribe(joinPath(dir, 'en-speech.wav'), 'auto');
    const bnText = bn.words.map((w: any) => w.text).join(' '), enText = en.words.map((w: any) => w.text).join(' ');
    if (!/বাংলা/.test(bnText) || !/ভিডিও/.test(bnText)) throw new Error('Bangla transcript unexpected: ' + bnText);
    if (!/record/i.test(enText) || !/video/i.test(enText)) throw new Error('English transcript unexpected: ' + enText);
    const mono = bn.words.every((w: any, i: number) => i === 0 || w.start >= bn.words[i - 1].start);
    return { bn: bnText, bnWords: bn.words.length, bnFirst: bn.words[0], bnMs: bn.ms, bnAudioMs: bn.audioMs, en: enText, enMs: en.ms, autoLang: auto.lang, autoDetected: auto.detected, timestampsMonotonic: mono };
  });
  await step('v14_captions_tinyasr_project', async () => {
    const ed = live();
    void ed;
    const caps = await generateCaptions(dirname(media.screenPath), { screen: media.screenPath, mic: media.micPath, system: media.systemPath }, 'base', 'auto', false, () => {}, 'tinyasr');
    return { captions: caps.length, words: caps.reduce((n, x) => n + (x.words?.length ?? 0), 0), first: caps[0]?.text, lang: lastAsr?.lang };
  });

  // ---- backgrounds: all render, animated ones move; contact sheet ----
  await step('v14_backgrounds', async () => {
    const cols = 7, tw = 240, th = 135, rows = Math.ceil(BACKGROUNDS.length / cols);
    const sheet = new OffscreenCanvas(cols * tw, rows * th); const sc = sheet.getContext('2d')!;
    const t = new OffscreenCanvas(160, 90); const tc = t.getContext('2d')!;
    let flat = 0, moved = 0;
    BACKGROUNDS.forEach((b, i) => {
      const x = (i % cols) * tw, y = Math.floor(i / cols) * th;
      sc.save(); sc.beginPath(); sc.rect(x, y, tw, th); sc.clip(); sc.translate(x, y); drawPresetBg(sc as any, tw, th, b, 0); sc.restore(); label(sc, b.name, x, y + th, tw);
      drawPresetBg(tc as any, 160, 90, b, 0); if (variance(tc, 160, 90) < 0.5 && b.kind !== 'pattern') flat++;
      if (b.animated) { const a = tc.getImageData(0, 0, 160, 90).data; drawPresetBg(tc as any, 160, 90, b, 3000); const d = tc.getImageData(0, 0, 160, 90).data; let diff = 0; for (let k = 0; k < a.length; k += 4) diff += Math.abs(a[k] - d[k]); if (diff / (a.length / 4) > 0.5) moved++; }
    });
    await savePng(sheet, joinPath(dir, 'backgrounds-sheet.png'));
    const e = live(); e.commit({ ...e.getEdit(), look: { ...e.getEdit().look, background: { ...e.getEdit().look.background, type: 'preset', presetId: 'aurora-north' } } }); e.setTab('look'); await sleep(1500);
    await shot('background-gallery.png');
    return { count: BACKGROUNDS.length, flat, animated: BACKGROUNDS.filter((b) => b.animated).length, animatedMoving: moved };
  });

  // ---- style presets ----
  await step('v14_styles', async () => {
    const cv = new OffscreenCanvas(480, 270); const cx = cv.getContext('2d')!;
    const out: Record<string, number> = {};
    const cols = 4, tw = 480, th = 270; const sheet = new OffscreenCanvas(cols * tw, Math.ceil(STYLE_PRESETS.length / cols) * th); const sc = sheet.getContext('2d')!;
    STYLE_PRESETS.forEach((s, i) => { const e2 = applyStyle(base, s.id); frameAt(cx, 480, 270, e2, 2600); out[s.id] = Math.round(variance(cx, 480, 270)); sc.drawImage(cv, (i % cols) * tw, Math.floor(i / cols) * th); label(sc, s.name, (i % cols) * tw, Math.floor(i / cols) * th + th, tw); });
    await savePng(sheet, joinPath(dir, 'styles-sheet.png'));
    const e = live(); e.commit(applyStyle(e.getEdit(), 'neon-dark')); e.setTab('style'); e.seekSrc(2600); await sleep(1600);
    await shot('editor-styles.png');
    return { styles: STYLE_PRESETS.length, variance: out, applied: live().getEdit().styleId };
  });

  // ---- cursors ----
  await step('v14_cursors', async () => {
    const cols = 10, tw = 120, th = 110; const sheet = new OffscreenCanvas(cols * tw, Math.ceil(CURSORS.length / cols) * th); const sc = sheet.getContext('2d')!;
    sc.fillStyle = '#f3f0ff'; sc.fillRect(0, 0, sheet.width, sheet.height);
    CURSORS.forEach((d, i) => { const x = (i % cols) * tw, y = Math.floor(i / cols) * th; sc.fillStyle = (i + Math.floor(i / cols)) % 2 ? '#e9e4ff' : '#ffffff'; sc.fillRect(x, y, tw, th); drawCursor14(sc as any, d, x + 44 + (d.hot?.[0] ?? 0) * 2, y + 24 + (d.hot?.[1] ?? 0) * 2, 48); label(sc, d.name, x, y + th, tw); });
    await savePng(sheet, joinPath(dir, 'cursors-sheet.png'));
    const e = live(); e.commit({ ...e.getEdit(), cursor: { ...e.getEdit().cursor, show: true, style: 'mascot', trail: 0.5, clickStyle: 'neon', burst: 'confetti', idleHide: true } });
    e.setTab('cursor'); e.seekSrc(media.telemetry?.clicks?.[0]?.t ? media.telemetry.clicks[0].t + 150 : 3000); await sleep(1600);
    await shot('cursor-gallery.png');
    return { cursors: CURSORS.length };
  });

  // ---- effects ----
  await step('v14_effects', async () => {
    const cols = 6, tw = 320, th = 180; const sheet = new OffscreenCanvas(cols * tw, Math.ceil(FX_DEFS.length / cols) * th); const sc = sheet.getContext('2d')!;
    const cv = new OffscreenCanvas(tw, th); const cx = cv.getContext('2d')!;
    const plain = new OffscreenCanvas(tw, th); const pc = plain.getContext('2d')!; frameAt(pc, tw, th, { ...base, fx: [] }, 2600);
    const ref = pc.getImageData(0, 0, tw, th).data; let changed = 0;
    FX_DEFS.forEach((f, i) => {
      const it = { ...makeFx(f.id, 2000, 99999), intensity: 1 };
      const t = f.cat === 'burst' ? 2500 : f.id === 'flash' ? 2050 : 2600;
      frameAt(cx, tw, th, { ...base, fx: [it] }, t);
      const d = cx.getImageData(0, 0, tw, th).data; let diff = 0; for (let k = 0; k < d.length; k += 8) diff += Math.abs(d[k] - ref[k]) + Math.abs(d[k + 1] - ref[k + 1]);
      if (diff / (d.length / 8) > 0.4) changed++;
      sc.drawImage(cv, (i % cols) * tw, Math.floor(i / cols) * th); label(sc, f.name, (i % cols) * tw, Math.floor(i / cols) * th + th, tw);
    });
    await savePng(sheet, joinPath(dir, 'effects-sheet.png'));
    const e = live(); const E = e.getEdit();
    e.commit({ ...E, fx: [makeFx('grade-tealorange', 1000, 99999), makeFx('vignette', 1000, 99999), makeFx('glitch', 4000, 99999), makeFx('confetti', 5200, 99999)] });
    e.setTab('effects'); e.seekSrc(2600); await sleep(1600);
    await shot('editor-effects.png');
    return { effects: FX_DEFS.length, visiblyChanged: changed };
  });

  // ---- templates ----
  await step('v14_templates', async () => {
    const cols = 6, tw = 320, th = 180; const all = TEMPLATES14; const sheet = new OffscreenCanvas(cols * tw, Math.ceil(all.length / cols) * th); const sc = sheet.getContext('2d')!;
    const cv = new OffscreenCanvas(tw, th); const cx = cv.getContext('2d')!;
    all.forEach((d, i) => {
      const it = makeTemplateItem(d, 0, 99999); const item = d.kind === 'progress' ? { ...it, end: 2000 } : it;
      cx.fillStyle = '#2b2d7a'; cx.fillRect(0, 0, tw, th); const g = cx.createLinearGradient(0, 0, tw, th); g.addColorStop(0, '#5b4cf0'); g.addColorStop(1, '#ff9a2e'); cx.fillStyle = g; cx.fillRect(0, 0, tw, th); cx.fillStyle = 'rgba(255,255,255,.85)'; cx.fillRect(tw * 0.08, th * 0.1, tw * 0.84, th * 0.62);
      drawTemplates(cx as any, [item], d.kind === 'progress' ? 1100 : 1500, tw, th, d.kind === 'title' || d.kind === 'outro' ? 0.3 : 0.32);
      sc.drawImage(cv, (i % cols) * tw, Math.floor(i / cols) * th); label(sc, d.name, (i % cols) * tw, Math.floor(i / cols) * th + th, tw);
    });
    await savePng(sheet, joinPath(dir, 'templates-sheet.png'));
    const e = live(); const E = e.getEdit();
    const lt = makeTemplateItem(TEMPLATES14.find((t) => t.id === 'x-lt3')!, 1500, 99999), so = makeTemplateItem(TEMPLATES14.find((t) => t.id === 'x-so2')!, 1500, 99999);
    e.commit({ ...E, templates: [...(E.templates ?? []), lt, so] });
    e.setTab('templates'); e.seekSrc(2600); await sleep(1600);
    await shot('editor-templates.png');
    // a v1.4 transition on a cut renders (split, then transition into the 2nd clip)
    return { templates: all.length, transitions: TRANSITIONS14.length };
  });

  // ---- TikTok / vertical convert + export ----
  await step('v14_tiktok_convert', async () => {
    const e = live(); const before = e.getEdit();
    const modes: Record<string, number> = {};
    for (const mode of ['follow', 'blur', 'split', 'wallpaper'] as const) {
      e.commit(convertToVertical(e.getEdit(), { mode, aspect: '9:16', platform: 'tiktok', safeZones: true })); e.setTab('vertical'); e.seekSrc(2600); await sleep(1400);
      await shot(`tiktok-${mode}.png`);
      const cv = new OffscreenCanvas(270, 480); const cx = cv.getContext('2d')!; frameAt(cx, 270, 480, e.getEdit(), 2600); modes[mode] = Math.round(variance(cx, 270, 480));
    }
    e.commit(convertToVertical(e.getEdit(), { mode: 'follow' }));
    const m2 = await e.getMedia();
    const r = await runExport(e.getEdit(), m2, { kind: 'video', resolution: '720p', fps: 30, quality: 'medium' } as any, joinPath(dir, 'export-tiktok-9x16.mp4'), () => {}, { cancelled: false });
    const st = await api.stat(r.path);
    const sz45 = outputSize('4:5', '1080p'), sz11 = outputSize('1:1', '1080p');
    e.commit(revertVertical(e.getEdit()));
    return { modes, export: { path: r.path, size: st?.size, width: (r as any).width, height: (r as any).height, codec: r.videoCodec }, aspectAfterRevert: live().getEdit().look.aspect, sizes: { '4:5': sz45, '1:1': sz11 }, restoredFrom: before.look.aspect };
  });

  // ---- inspector layout at several window sizes (no clipped tabs / sections) ----
  await step('v14_inspector_layout', async () => {
    const e = live(); e.setTab('effects'); await sleep(300);
    const sizes: Array<[number, number, string]> = [[1600, 1000, 'editor-inspector.png'], [1360, 860, 'editor-1360x860.png'], [1280, 720, 'editor-1280x720-150pct.png'], [1536, 864, 'editor-1536x864-125pct.png']];
    const out: any[] = [];
    for (const [w, h, name] of sizes) {
      await api.selftestResize(w, h); await sleep(1300);
      const insp = document.querySelector('.inspector') as HTMLElement; const r = insp.getBoundingClientRect();
      const rail = [...document.querySelectorAll<HTMLElement>('.irail button')];
      const clipped = rail.filter((b) => b.getBoundingClientRect().right > r.right + 1 || b.getBoundingClientRect().bottom > innerHeight + 1).length;
      const heads = [...document.querySelectorAll<HTMLElement>('.isec-h')].filter((x) => x.scrollWidth > x.clientWidth + 2).length;
      const tb = document.querySelector('.toolbar') as HTMLElement;
      out.push({ w, h, inner: [innerWidth, innerHeight], inspectorRight: Math.round(r.right), fits: r.right <= innerWidth + 1, railButtons: rail.length, clipped, headOverflow: heads, toolbarOverflow: tb ? tb.scrollWidth > tb.clientWidth + 2 : null });
      await shot(name);
    }
    await api.selftestResize(1600, 1000); await sleep(800);
    if (out.some((o) => !o.fits || o.clipped)) throw new Error('inspector clipped: ' + JSON.stringify(out));
    return out;
  });

  // ---- timeline tools: snap, markers, multi-select, ripple delete, track lock/hide, context menu, shortcuts ----
  await step('v14_timeline_tools', async () => {
    const e = live(); const E = e.getEdit();
    const z = [{ id: 'tz1', start: 1000, end: 2000, depth: 2, focus: { x: 0.5, y: 0.5 }, followCursor: false }, { id: 'tz2', start: 5000, end: 6000, depth: 2, focus: { x: 0.5, y: 0.5 }, followCursor: false }];
    e.commit({ ...E, zooms: [...E.zooms.filter((x: any) => !x.id.startsWith('tz')), ...z] }); await sleep(300);
    e.addMarkerAt(3000); e.addMarkerAt(7000); await sleep(200);
    const markers = live().getEdit().markers?.length ?? 0;
    e.setMulti([{ type: 'zoom', id: 'tz1' }, { type: 'zoom', id: 'tz2' }]); await sleep(300);
    const mselShown = document.querySelectorAll('.block.msel').length;
    live().deleteSel(); await sleep(300);
    const zoomsLeft = live().getEdit().zooms.filter((x: any) => x.id.startsWith('tz')).length;
    // ripple delete an effect: the footage under it goes away
    const before = outputDuration(live().getEdit().segments);
    const fxIt = live().getEdit().fx?.find((f: any) => f.effectId === 'glitch');
    if (fxIt) { live().select({ type: 'fx', id: fxIt.id }); await sleep(200); live().rippleSel(); await sleep(300); }
    const after = outputDuration(live().getEdit().segments);
    // track states
    const hidden = applyTracks(toggleTrack(live().getEdit(), 'tpl', 'hidden')).templates?.length ?? -1;
    live().commit(toggleTrack(live().getEdit(), 'note', 'locked')); await sleep(300);
    // context menu on a block + shortcuts sheet
    const blk = document.querySelector('.timeline .block.tplb, .timeline .block.fxb, .timeline .block.zoomb') as HTMLElement | null;
    if (blk) { const rr = blk.getBoundingClientRect(); blk.dispatchEvent(new MouseEvent('contextmenu', { bubbles: true, cancelable: true, clientX: rr.left + 8, clientY: rr.top + 6 })); await sleep(500); }
    const menuShown = !!document.querySelector('.ctxmenu');
    await shot('timeline-context-menu.png');
    window.dispatchEvent(new PointerEvent('pointerdown')); await sleep(200);
    live().setShowKeys(true); await sleep(500); await shot('shortcuts-sheet.png'); live().setShowKeys(false);
    return { markers, mselShown, zoomsLeft, rippleRemovedMs: before - after, hiddenTemplates: hidden, locked: !!live().getEdit().tracks?.note?.locked, menuShown, snap: live().getSnap() };
  });

  // ---- Home: aspect filter + duration chip ----
  await step('v14_home_filter', async () => {
    testBridge.setView!('home'); await sleep(1500);
    const chips = document.querySelectorAll('.durchip').length, filter = document.querySelectorAll('.afilter button').length;
    await shot('home-filter.png');
    testBridge.setView!('editor'); await sleep(1500);
    return { durationChips: chips, filterButtons: filter };
  });

  // ---- floating bar + record → stop → editor (through the bar's commands) ----
  await step('v14_floating_bar', async () => {
    await api.barShow(); await sleep(2200);
    const p1 = await api.selftestScreenshotWin('bar', 'floating-bar.png');
    await api.barState({ phase: 'recording', startEpoch: Date.now() }); await sleep(1400);
    const p2 = await api.selftestScreenshotWin('bar', 'floating-bar-recording.png');
    await api.barState({ phase: 'idle' });
    return { idle: p1, recording: p2, visible: await api.barVisible() };
  });
  await step('v14_bar_record_stop_opens_editor', async () => {
    const prevEd = live(); const prevPath = prevEd?.getMedia ? (await prevEd.getMedia()).screenPath : '';
    await (testBridge as any).barCommand({ cmd: 'record', kind: 'screen', mic: true, cam: false });
    const sess: any = await waitFor(() => { const s = testBridge.session!(); return s && s.state === 'recording' ? s : null; }, 25000);
    await sleep(2500);
    const barRec = await api.selftestScreenshotWin('bar', 'floating-bar-live.png');
    await (testBridge as any).barCommand({ cmd: 'pause' }); await sleep(800); const paused = sess.state;
    await (testBridge as any).barCommand({ cmd: 'resume' }); await sleep(1500);
    await (testBridge as any).barCommand({ cmd: 'stop' });
    let ok: any = null; const t0 = Date.now();
    while (!ok && Date.now() - t0 < 60000) { await sleep(500); const e = testBridge.editor; if (e && (testBridge as any).getView?.() === 'editor' && e.getMedia) { const mm = await e.getMedia(); if (mm.screenPath !== prevPath) ok = e; } }
    if (!ok) throw new Error('editor did not open the new recording');
    await sleep(1500);
    const m = await ok.getMedia();
    await shot('editor-after-bar-recording.png');
    return { paused, newProject: m.screenPath !== prevPath, screen: m.screenPath, mic: m.micPath, view: (testBridge as any).getView?.(), durationMs: outputDuration(ok.getEdit().segments) };
  });
}
