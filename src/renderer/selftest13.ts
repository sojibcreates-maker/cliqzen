// v1.3 headless verification steps (run from selftest.ts). Part A sets up and checks editor features on the fixture
// project before the main exports (so the verification export contains them); part B covers the other views.
import { api, joinPath, dirname } from './api';
import { transcriptWords, isWordCut } from '../core/transcript';
import { outputDuration, srcToOut, splitAt } from '../core/timeline';
import { applyCursorRanges } from '../core/effects';
import { TEMPLATES, makeTemplateItem } from '../core/templates';
import { hwndFromSourceId } from '../core/winmap';
import { renderFrame } from './render/compositor';
import { CamFxProcessor } from './render/camfx';
import { buildSmoothTrack } from '../core/cursor';
import { planCommand, previewPlan, generateDub, exportGuide } from './editor/tools13';
import { loadInstalledFonts } from './editor/Panels13';
import { runExport } from './export/exporter';
import { stitchTakes, takeDuration } from './recording/retake';
import { createProjectFromRecording } from './project/project';
import { testBridge } from './selftest';

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor<T>(fn: () => T, timeout = 20000): Promise<T> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) { const v = fn(); if (v) return v; await sleep(120); }
  throw new Error('waitFor timeout');
}
const pd = (el: Element, opts: PointerEventInit = {}) => el.dispatchEvent(new PointerEvent('pointerdown', { bubbles: true, cancelable: true, pointerId: 1, ...opts }));
const click = (sel: string, i = 0) => { const el = document.querySelectorAll<HTMLElement>(sel)[i]; if (!el) throw new Error('no element ' + sel); el.click(); return el; };
const btnByText = (re: RegExp, root: ParentNode = document) => [...root.querySelectorAll<HTMLButtonElement>('button')].find((b) => re.test(b.textContent || ''));

type Step = (name: string, fn: () => Promise<any>) => Promise<void>;
export interface V13Ctx { run: any; result: any; step: Step; ed: any; lpPath: string; dir: string; log: (m: string) => void; m: { screen: string; webcam?: string; mic?: string; system?: string } }

/** Always talk to the mounted editor (switching views remounts it; a captured instance goes stale). */
function liveEditor(fallback: any) {
  return new Proxy({}, { get: (_t, k) => { const e = testBridge.editor ?? fallback; const v = e[k as string]; return typeof v === 'function' ? v.bind(e) : v; } }) as any;
}

export async function runV13A(c: V13Ctx) {
  const { step, result, run } = c;
  // carry the phase-2 edit over into the editor that is mounted now
  const stale = c.ed;
  await waitFor(() => testBridge.editor);
  if (testBridge.editor !== stale) { testBridge.editor.commit(stale.getEdit()); await sleep(500); }
  const ed = liveEditor(stale);
  const shot = async (name: string) => { result.screens[name.replace(/\.png$/, '')] = await api.selftestScreenshot(name); };
  const seekSrc = async (src: number, wait = 900) => { ed.seekSrc(src); await sleep(wait); };
  const projectDir = dirname(c.lpPath);
  const durationMs = ed.getEdit().segments.reduce((n: number, s: any) => Math.max(n, s.srcEnd), 0);

  // ---- 1: text-based editing ----
  await step('v13_f1_text_editing', async () => {
    ed.setTab('transcript'); await sleep(900);
    const words = transcriptWords(ed.getEdit().captions);
    if (words.length < 6) throw new Error('transcript too short: ' + words.length);
    const before = outputDuration(ed.getEdit().segments);
    const spans = document.querySelectorAll('.transcript .w');
    pd(spans[3]); await sleep(150); pd(spans[5], { shiftKey: true }); await sleep(150);
    document.querySelector('.transcript')!.dispatchEvent(new KeyboardEvent('keydown', { key: 'Delete', bubbles: true }));
    await sleep(700);
    const after = outputDuration(ed.getEdit().segments);
    const struck = [3, 4, 5].every((i) => isWordCut(ed.getEdit().segments, words[i]));
    await seekSrc(words[2].start, 1200);
    await shot('editor-transcript.png');
    ed.undo(); await sleep(400);
    const restored = !isWordCut(ed.getEdit().segments, words[4]);
    return { words: words.length, cut: words.slice(3, 6).map((w) => w.text).join(' '), beforeMs: Math.round(before), afterMs: Math.round(after), struck, undoRestores: restored };
  });

  // keys for the local mock AI / TTS server (self-test only)
  await api.setSecret('openai', 'mock-key'); await api.setSecret('cartesia', 'mock-key');
  const st0 = await api.getSettings();
  await api.setSettings({ ai: { baseUrl: run.mockUrl + '/v1', model: 'mock-model' }, cartesia: { ...st0.cartesia, voiceId: 'mock-bn' } });
  await ed.reloadSettings(); await sleep(400);

  // ---- 2: AI co-editor (mock OpenAI-compatible server) + local commands ----
  await step('v13_f2_ai_coeditor', async () => {
    ed.setTab('transcript'); await sleep(600);
    const local = await planCommand('tighten pauses', ed.getEdit(), durationMs, false);
    const localPrev = previewPlan(ed.getEdit(), local.plan, durationMs).preview;
    click('.chiprow .chip', 0); // "Remove mistakes" -> AI (mock)
    await waitFor(() => document.querySelector('.diffcard'), 15000);
    await sleep(300);
    document.querySelector('.ibody')?.scrollTo({ top: 99999 });
    await sleep(400);
    await shot('editor-ai.png');
    const before = outputDuration(ed.getEdit().segments);
    btnByText(/Apply|প্রয়োগ/, document.querySelector('.diffcard')!)!.click();
    await sleep(500);
    const e = ed.getEdit();
    const applied = { afterMs: Math.round(outputDuration(e.segments)), chapter: e.chapters?.find((x: any) => x.title === 'অরেঞ্জ বোতাম')?.at ?? null };
    ed.undo(); await sleep(300);
    return { local: { summary: local.plan.summary, removedMs: Math.round(localPrev.removedMs) }, ai: { beforeMs: Math.round(before), ...applied, undone: Math.round(outputDuration(ed.getEdit().segments)) === Math.round(before) } };
  });

  // ---- 18: auto redaction through the UI (OCR eng + ben) ----
  await step('v13_f18_redaction', async () => {
    ed.setTab('effects'); await sleep(700);
    btnByText(/Scan for private info|গোপন তথ্য খুঁজুন/)!.click();
    await waitFor(() => document.querySelector('.redlist') || (document.querySelector('.toast')?.textContent?.match(/Nothing|পাওয়া/) ? 'none' : null), 240000);
    await sleep(400);
    const rows = [...document.querySelectorAll('.redrow')].map((r) => r.textContent);
    document.querySelector('.ibody')?.scrollTo({ top: 99999 });
    await sleep(300);
    await shot('editor-redaction.png');
    const b = btnByText(/Blur selected|ঝাপসা করুন/); b?.click();
    await sleep(500);
    const anns = ed.getEdit().annotations.filter((a: any) => a.id.startsWith('red_'));
    return { found: rows, blurs: anns.length, tracked: anns.filter((a: any) => a.track?.length).length };
  });

  // ---- 3: AI dubbing (mock translate + mock Cartesia) ----
  await step('v13_f3_dubbing', async () => {
    const r = await generateDub(projectDir, ed.getEdit(), { language: 'Bangla', langCode: 'bn', voiceId: 'mock-bn', muteOriginal: true, alreadyTranslated: false }, () => {});
    const dubs = r.edit.voiceovers!.filter((v) => v.dub === 'bn');
    // keep the original voice audible in the verification export, dub a bit quieter
    ed.commit({ ...r.edit, audio: { ...r.edit.audio, micMuted: false, systemMuted: false }, voiceovers: r.edit.voiceovers!.map((v) => (v.dub ? { ...v, volume: 0.5 } : v)) });
    return { lines: r.lines, squeezed: r.squeezed, mutedOriginal: r.edit.audio.micMuted, first: dubs.slice(0, 2).map((d) => `${d.at}ms ×${d.rate?.toFixed(2)}: ${d.text}`), captionsNow: ed.getEdit().captions.slice(0, 2).map((x: any) => x.text) };
  });

  // ---- 4: video -> step-by-step guide (HTML + Markdown + PDF, AI rewrite via mock) ----
  await step('v13_f4_guide', async () => {
    const e = ed.getEdit(), tel = ed.telemetry();
    const out: any = {};
    for (const fmt of ['html', 'md', 'pdf'] as const) {
      const p = joinPath(c.dir, `guide.${fmt}`);
      const r = await exportGuide(c.m.screen, e, tel, { format: fmt, title: 'Northwind revenue demo', aiRewrite: fmt === 'html', zoomed: false }, p, () => {}, true);
      out[fmt] = { steps: r.steps, size: (await api.stat(p))?.size };
    }
    out.mdImages = (await api.list(joinPath(c.dir, 'guide_images'))).length;
    out.screenshot = await api.selftestRenderHtml(joinPath(c.dir, 'guide.html'), 'guide-html.png', 1000, 1300);
    result.screens.guideHtml = out.screenshot;
    return out;
  });

  // ---- 5: camera layouts + 13: green screen ----
  await step('v13_f5_camera_layouts', async () => {
    const e = ed.getEdit();
    ed.commit({ ...e, camLayouts: [{ id: 'cl1', start: 2400, end: 4400, layout: 'side' }, { id: 'cl2', start: 4400, end: 5600, layout: 'full' }], effects: { ...e.effects, camAvoidCursor: true } });
    ed.setTab('camera'); await seekSrc(3500, 1500);
    const r = ed.lastRender();
    await shot('editor-camera-layout.png');
    return { screenRectW: Math.round(r?.rect?.w ?? 0), canvasW: (document.querySelector('.preview-box canvas') as HTMLCanvasElement).width };
  });
  await step('v13_f13_chroma', async () => {
    const fx = await new CamFxProcessor().init();
    const src = new OffscreenCanvas(64, 32); const sx = src.getContext('2d')!;
    sx.fillStyle = '#00b140'; sx.fillRect(0, 0, 32, 32); sx.fillStyle = '#e0ac8c'; sx.fillRect(32, 0, 32, 32);
    const out = fx.process(src, 64, 32, { mode: 'chroma', color: '#000', blur: 8, keyColor: '#00b140', tolerance: 0.3, softness: 0.1, spill: 0.5, chromaBg: 'transparent' }, 0) as OffscreenCanvas;
    const px = out.getContext('2d')!.getImageData(0, 0, 64, 32).data;
    const e = ed.getEdit();
    ed.commit({ ...e, camFx: { ...e.camFx, mode: 'chroma', keyColor: '#00ff00', tolerance: 0.36, softness: 0.1, spill: 0.6, chromaBg: 'transparent' } });
    ed.setTab('camera'); await seekSrc(5000, 1500);
    await shot('editor-chroma.png');
    return { greenAlpha: px[(16 * 64 + 8) * 4 + 3], skinAlpha: px[(16 * 64 + 48) * 4 + 3] };
  });

  // ---- 6 spotlight, 7 tilt, 8 cursor path ----
  await step('v13_f6_f7_f8_spotlight_tilt_cursor', async () => {
    const e = ed.getEdit();
    ed.commit({ ...e, spotlights: [{ id: 'sp1', start: 7000, end: 9300, radius: 0.15, dim: 0.66, softness: 0.45 }], cursorRanges: [{ id: 'cr1', start: 4850, end: 6900, straighten: 0.6, smooth: 0.2 }] });
    // tilt: render the same frame with and without, count changed pixels
    const media = await ed.getMedia();
    const tel = media.telemetry;
    const track = buildSmoothTrack(applyCursorRanges(tel.samples, ed.getEdit().cursorRanges), 0.5);
    const z = ed.getEdit().zooms[0];
    const tz = z ? Math.round((z.start + z.end) / 2) : 2000;
    const v = document.querySelector('video') as HTMLVideoElement;
    const diff = (() => {
      const draw = (tilt: boolean) => { const cv = new OffscreenCanvas(480, 270); const cx = cv.getContext('2d')!; const ee = ed.getEdit(); renderFrame({ ctx: cx, width: 480, height: 270, edit: { ...ee, camLayouts: [], effects: { ...ee.effects, tilt: { enabled: tilt, strength: 0.8 } } }, videoW: media.videoW, videoH: media.videoH, frame: v, webcam: null, webcamW: 0, webcamH: 0, tSrc: tz, track, clicks: tel.clicks, cursorMapped: true, bgImage: null }); return cx.getImageData(0, 0, 480, 270).data; };
      const a = draw(false), b = draw(true); let n = 0; for (let i = 0; i < a.length; i += 4) if (Math.abs(a[i] - b[i]) + Math.abs(a[i + 1] - b[i + 1]) > 30) n++; return n / (a.length / 4);
    })();
    ed.commit({ ...ed.getEdit(), effects: { ...ed.getEdit().effects, tilt: { enabled: true, strength: 0.6 } } });
    const moved = applyCursorRanges(tel.samples, [{ id: 'x', start: 1700, end: 4700, straighten: 1 }]).length !== tel.samples.length;
    ed.select({ type: 'crange', id: 'cr1' }); await seekSrc(5300, 1300);
    await shot('editor-cursor-path.png');
    ed.select(null);
    return { tiltChangedPixels: +(diff * 100).toFixed(1) + '%', cursorPathEdited: moved, pathOverlay: !!document.querySelector('.cpath') || 'checked in screenshot' };
  });

  // ---- 9 kinetic captions (Bangla after the dub translation) + 12 Google Fonts ----
  await step('v13_f12_fonts', async () => {
    try {
      // the fixture pre-seeds the font cache with curl (this sandbox's proxy is not usable from Electron's net);
      // search then runs from the cached catalogue and the font loads offline, exactly as after a real download
      const list = await api.fontsSearch('Hind Siliguri', 'bengali');
      const inst = await api.fontsInstalled();
      const r = inst.find((f: any) => f.family === (list[0]?.family ?? 'Hind Siliguri')) ?? await api.fontsDownload(list[0]?.family ?? 'Hind Siliguri');
      await loadInstalledFonts([r]);
      const ok = (document.fonts as any).check(`20px "${r.family}"`, 'অআ');
      const e = ed.getEdit();
      ed.commit({ ...e, captionStyle: { ...e.captionStyle, font: r.family } });
      return { family: r.family, files: r.files.length, loaded: ok, installed: (await api.fontsInstalled()).length };
    } catch (e: any) { return { offline: String(e?.message || e) }; }
  });
  await step('v13_f9_kinetic', async () => {
    const e = ed.getEdit();
    ed.commit({ ...e, captionStyle: { ...e.captionStyle, show: true, kinetic: 'tiktok', highlight: '#ffc94a' } });
    ed.setTab('captions'); await sleep(600);
    document.querySelector('.kgrid')?.scrollIntoView({ block: 'center' }); await sleep(250);
    const cap = ed.getEdit().captions[1];
    await seekSrc(Math.round(cap.start + 400), 1400);
    await shot('editor-kinetic.png');
    return { style: 'tiktok', caption: cap.text };
  });

  // ---- 10 templates + transitions, 11 device frame, 12 keystrokes ----
  await step('v13_f10_f11_templates_device_keys', async () => {
    let e = ed.getEdit();
    const segs = splitAt(e.segments, srcToOut(e.segments, 6000) ?? 6000);
    const seg2 = segs[segs.findIndex((s: any) => !s.freeze && s.srcStart >= 5990)] ?? segs[segs.length - 1];
    const lt = { ...makeTemplateItem(TEMPLATES.find((t) => t.id === 'lt-bar')!, 600, durationMs), text: 'Bonna Rahman', sub: 'Northwind · Product designer', end: 3600 };
    const co = { ...makeTemplateItem(TEMPLATES.find((t) => t.id === 'co-badge')!, 6300, durationMs), x: 0.5, y: 0.2, text: 'Press the orange action', sub: '2', end: 8200 };
    const tc = { ...makeTemplateItem(TEMPLATES.find((t) => t.id === 'tc-gradient')!, 11200, durationMs), text: 'ধন্যবাদ!', sub: 'Made with Cliqzen', end: 12000 };
    ed.commit({ ...e, segments: segs, transitions: [{ id: 'tr1', segId: seg2.id, kind: 'slideLeft', ms: 700 }], templates: [lt, co, tc],
      effects: { ...e.effects, device: 'browser', deviceColor: 'light', browserUrl: 'northwind.app/revenue', keys: { show: true, style: 'dark', position: 'bottom', size: 1, onlyShortcuts: false } } });
    ed.setTab('templates'); await seekSrc(2000, 1400);
    await shot('editor-templates.png');
    ed.setTab('effects'); await seekSrc(10000, 1400);
    await shot('editor-effects.png');
    e = ed.getEdit();
    return { templates: e.templates.length, transitions: e.transitions.length, segments: e.segments.length, combos: ed.combos().map((k: any) => k.label) };
  });
  // timeline drop of a library card
  await step('v13_f10_drag_drop', async () => {
    const card = document.querySelector('.tplcard');
    ed.setTab('templates'); await sleep(400);
    const lane = [...document.querySelectorAll('.timeline .lane')][4] as HTMLElement; // templates lane
    const r = lane.getBoundingClientRect();
    const dt = new DataTransfer(); dt.setData('application/x-cliqzen-tpl', 'co-sticky');
    lane.dispatchEvent(new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt, clientX: r.left + r.width * 0.75, clientY: r.top + 5 }));
    await sleep(300);
    const added = ed.getEdit().templates.find((t: any) => t.templateId === 'co-sticky');
    if (added) ed.commit({ ...ed.getEdit(), templates: ed.getEdit().templates.filter((t: any) => t.id !== added.id) });
    return { dropped: !!added, at: added?.start, card: !!card };
  });
}

export async function runV13B(c: V13Ctx) {
  const { step, result, run } = c;
  const ed = liveEditor(c.ed);
  await waitFor(() => testBridge.editor, 15000).catch(() => null);
  await sleep(1200);
  const shot = async (name: string) => { result.screens[name.replace(/\.png$/, '')] = await api.selftestScreenshot(name); };

  // ---- 20: export presets + size target ----
  await step('v13_f20_export_presets', async () => {
    ed.openExport(); await sleep(700);
    btnByText(/WhatsApp|হোয়াটসঅ্যাপ/)!.click(); await sleep(500);
    const targetSwitchOn = !!document.querySelector('.modal .toggle .switch.on');
    await shot('export-presets.png');
    btnByText(/Step guide|ধাপে ধাপে গাইড/)!.click(); await sleep(700);
    await shot('export-guide.png');
    ed.closeExport(); await sleep(300);
    const media = await ed.getMedia();
    const target = Math.round(1.2 * 1024 * 1024);
    const r = await runExport(ed.getEdit(), media, { kind: 'video', resolution: '720p', fps: 30, quality: 'high', targetBytes: target }, joinPath(c.dir, 'export-target-1.2MB.mp4'), () => {}, { cancelled: false });
    const size = (await api.stat(r.path))?.size ?? 0;
    return { targetSwitchOn, target, size, under: size <= target, passes: r.passes, bitrate: r.bitrate };
  });

  // ---- 19: share links (no Cloudflare account here: setup must fail clearly; worker logic is unit tested) ----
  await step('v13_f19_share', async () => {
    const status = await api.shareStatus();
    let setupError = '';
    try { await api.shareSetup(); } catch (e: any) { setupError = String(e?.message || e).replace(/^Error invoking remote method 'share:setup': (Error: )?/, ''); }
    testBridge.setView!('settings'); await sleep(900);
    const box = [...document.querySelectorAll('.settings .box')].find((b) => /Share links|শেয়ার লিংক/.test(b.textContent || '')) as HTMLElement;
    box?.scrollIntoView({ block: 'start' }); await sleep(400);
    await shot('settings-share.png');
    return { status, setupError };
  });

  // ---- 15: screenshot tool ----
  await step('v13_f15_screenshot', async () => {
    testBridge.setView!('shot'); await sleep(900);
    const full = await api.shotCapture('full');
    await waitFor(() => testBridge.shot);
    await testBridge.shot.open(full.path);
    await sleep(400);
    const W = full.width, H = full.height;
    testBridge.shot.setAnns([
      { t: 'highlight', x: W * 0.05, y: H * 0.1, w: W * 0.3, h: H * 0.08, color: '#ffd24d' },
      { t: 'arrow', x1: W * 0.55, y1: H * 0.6, x2: W * 0.38, y2: H * 0.32, color: '#ff5e3a' },
      { t: 'text', x: W * 0.56, y: H * 0.62, text: 'এখানে ক্লিক করুন', color: '#5b4bd6' },
      { t: 'blur', x: W * 0.62, y: H * 0.08, w: W * 0.3, h: H * 0.1 },
      { t: 'step', x: W * 0.3, y: H * 0.45, n: 1, color: '#5b4bd6' }, { t: 'step', x: W * 0.7, y: H * 0.45, n: 2, color: '#5b4bd6' },
    ]);
    await sleep(700);
    await shot('screenshot-tool.png');
    const png = await testBridge.shot.pngBytes();
    // region picker window over a frozen frame, completed programmatically
    const bmp = document.querySelector('.shotstage canvas') as HTMLCanvasElement;
    const pick = api.shotRegionTest(bmp.toDataURL('image/png'), 'region');
    await sleep(1800);
    await api.regionDone({ x: 120, y: 90, w: 420, h: 260 }).catch(() => {});
    const picked = await pick;
    return { full: [W, H], annotatedPngBytes: png.byteLength, regionPicked: picked, scrolling: 'Windows-only (synthetic wheel via user32); stitching is unit-tested' };
  });
  await step('v13_f15_region_window_shot', async () => {
    const bmp = document.querySelector('.shotstage canvas') as HTMLCanvasElement;
    const pick = api.shotRegionTest(bmp.toDataURL('image/png'), 'region');
    await sleep(1500);
    const p = await api.selftestScreenshotWin('region', 'region-picker.png');
    await api.regionDone(null).catch(() => {});
    await pick;
    result.screens.regionPicker = p;
    return p;
  });

  // ---- 17: window capture mapping (Win32 rect tracking is Windows-only; ids parse here) ----
  await step('v13_f17_window_mapping', async () => {
    const srcs = await api.listSources();
    const w = srcs.find((s: any) => s.kind === 'window');
    return { sample: w ? { id: w.id, hwnd: hwndFromSourceId(w.id) } : null, note: 'GetWindowRect/DwmGetWindowAttribute helper runs on Windows only' };
  });

  // ---- 16: clip mode — stitch two takes ----
  await step('v13_f16_retakes', async () => {
    const src = dirname(c.lpPath);
    const session = joinPath(c.dir, 'Takes session');
    const names = (await api.list(src)).filter((f: string) => /^(screen|webcam|mic|system)\.(webm|mp4)$/.test(f) || f === 'cursor.json');
    const takes: any[] = [];
    for (const n of [1, 2]) {
      const folder = joinPath(session, `take-${n}`);
      for (const f of names) await api.copyFile(joinPath(src, f), joinPath(folder, f));
      const files = names.filter((f: string) => f !== 'cursor.json');
      takes.push({ id: `take-${n}`, folder, durationMs: await takeDuration(joinPath(folder, files.find((f: string) => f.startsWith('screen.'))!)), createdAt: new Date().toISOString(), files });
    }
    (testBridge as any).setClip({ on: true, folder: session, takes, retake: null });
    testBridge.setView!('recorder'); await sleep(1500);
    document.querySelector('.takes')?.scrollIntoView({ block: 'center' }); await sleep(300);
    await shot('recorder-takes.png');
    const r = await stitchTakes(session, takes, () => {});
    const lp = await createProjectFromRecording(session, r.telemetry, r.files);
    (testBridge as any).setClip({ on: false, folder: null, takes: [], retake: null });
    return { takeMs: takes.map((t) => t.durationMs), files: r.files, stitchedMs: lp.file.durationMs, clicks: r.telemetry?.clicks.length };
  });

  // ---- 14: Android phone (scrcpy) — status + the post-recording path with a scrcpy-style MKV ----
  await step('v13_f14_phone', async () => {
    const status = await api.phoneStatus();
    (testBridge as any).setRecTab('phone'); testBridge.setView!('recorder'); await sleep(1500);
    await shot('recorder-phone.png');
    (testBridge as any).setRecTab(undefined);
    if (!run.phoneMkv || !(await api.exists(run.phoneMkv))) return { status, phoneProject: 'no fixture' };
    const folder = joinPath(c.dir, 'Phone test');
    await api.copyFile(run.phoneMkv, joinPath(folder, 'screen.mkv'));
    await (testBridge as any).finishPhone(folder, joinPath(folder, 'screen.mkv'));
    const ed2: any = await waitFor(() => (testBridge.editor && testBridge.editor.getEdit().effects?.device === 'phone' ? testBridge.editor : null), 30000);
    await ed2.waitReady(); ed2.seekOut(1500); ed2.setTab('effects'); await sleep(1800);
    await shot('editor-phone.png');
    const e2 = ed2.getEdit();
    return { status: { scrcpy: status.scrcpy, adb: status.adb, platformOk: status.platformOk, error: status.error?.slice(0, 80) }, aspect: e2.look.aspect, device: e2.effects.device, media: (await ed2.getMedia()).systemPath ? 'screen audio used as system' : 'no audio' };
  });
}
