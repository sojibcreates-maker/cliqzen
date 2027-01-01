// Headless verification harness. Only runs when the app is started with CLIQZEN_SELFTEST=<run.json>.
import { api, dirname, joinPath, appFilePath, BUILTIN_MUSIC } from './api';
import { runExport } from './export/exporter';
import { evaluateZoom } from '../core/zoom';
import { renderFrame } from './render/compositor';
import { srcToOut, addFreeze, outputDuration } from '../core/timeline';
import { programDuration } from '../core/program';
import { finalizeFiles } from './recording/finalize';
import { createProjectFromRecording } from './project/project';
import { generateCaptions, cutSilences, cutFillers, captionsSrt, captionsVtt, programChapters } from './editor/tools';
import { AudioSource } from './export/audio';
import { CamFxProcessor } from './render/camfx';
import { chaptersText } from '../core/chapters';
import { runV13A, runV13B } from './selftest13';
import { runV14 } from './selftest14';

export const testBridge: {
  setView?: (v: any) => void;
  openProject?: (p: string) => Promise<void>;
  recorderReady?: boolean;
  setLang?: (l: 'en' | 'bn') => Promise<void>;
  setTheme?: (t: 'light' | 'dark') => Promise<void>;
  recover?: (folder: string) => Promise<void>;
  startRecording?: (c: any) => Promise<void>;
  stopRecording?: () => Promise<void>;
  session?: () => any;
  editor?: any;
  shot?: any;
  phone?: any;
  takes?: any;
} = {};

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
async function waitFor<T>(fn: () => T, timeout = 20000): Promise<T> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeout) { const v = fn(); if (v) return v; await sleep(100); }
  throw new Error('waitFor timeout');
}

export async function runSelfTest(runPath: string) {
  const log = (m: string) => api.selftestLog(m);
  const result: any = { ok: false, steps: [] as string[], screens: {} as Record<string, string | null> };
  const step = async (name: string, fn: () => Promise<any>) => {
    const t0 = performance.now();
    try { const r = await fn(); result[name] = r ?? true; log(`${name}: OK (${Math.round(performance.now() - t0)} ms) ${JSON.stringify(r ?? '').slice(0, 300)}`); }
    catch (e: any) { result[name] = { error: String(e?.message || e) }; log(`${name}: FAILED ${e?.stack || e}`); }
  };
  try {
    const run = JSON.parse(await api.readText(runPath));
    const dir = dirname(runPath);
    await sleep(800);
    // 0. post-recording pipeline on a MediaRecorder-like (cue-less, live) WebM recording folder
    const tel = JSON.parse(await api.readText(joinPath(run.recordingFolder, 'cursor.json')));
    const files = await finalizeFiles(run.recordingFolder, run.files);
    result.finalizedFiles = files;
    const lp = await createProjectFromRecording(run.recordingFolder, tel, files);
    result.project = { path: lp.path, durationMs: lp.file.durationMs, videoSize: lp.file.videoSize };
    await testBridge.openProject!(lp.path);
    await waitFor(() => testBridge.editor);

    if (run.onlyLive) { await liveTest(run, result, step); result.ok = true; await api.selftestDone(result); return; }
    // ---------------- crash recovery (5) ----------------
    if (run.recoveryFolder) {
      await step('recovery', async () => {
        const list = await api.recoveryList();
        const found = list.find((x: any) => x.folder === run.recoveryFolder);
        if (!found) throw new Error('unfinished recording not detected');
        testBridge.setView!('home');
        await sleep(1500);
        result.screens.homeRecovery = await api.selftestScreenshot('home-recovery.png');
        await testBridge.recover!(run.recoveryFolder);
        const ed = await waitFor(() => testBridge.editor);
        await ed.waitReady();
        const after = await api.recoveryList();
        return { detected: true, files: found.files, sizeMB: +(found.size / 1048576).toFixed(2), durationMs: ed.getEdit().segments.reduce((n: number, s: any) => n + s.srcEnd - s.srcStart, 0), lockCleared: !after.some((x: any) => x.folder === run.recoveryFolder) };
      });
      await testBridge.openProject!(lp.path);
      await sleep(500);
    }

    testBridge.setView!('home');
    await sleep(1500);
    result.screens.home = await api.selftestScreenshot('home.png');
    try { const ls = await api.listSources(); result.sources = ls.map((x: any) => [x.id, x.name, x.kind]); } catch (e: any) { result.sourcesError = String(e?.message || e); }
    testBridge.setView!('recorder');
    await waitFor(() => document.querySelector('.src'), 12000).catch(() => null);
    await sleep(1200);
    result.screens.recorder = await api.selftestScreenshot('recorder.png');

    // ---------------- editor (v1 core) ----------------
    testBridge.setView!('editor');
    const ed = await waitFor(() => testBridge.editor);
    await ed.waitReady();
    const edit0 = ed.getEdit();
    result.autoZooms = edit0.zooms.map((z: any) => ({ start: z.start, end: z.end, depth: z.depth, focus: z.focus }));
    const z0 = edit0.zooms[0];
    const zoomT = z0 ? Math.round((z0.start + z0.end) / 2) : 1000;
    result.zoomAtMid = z0 ? evaluateZoom(edit0.zooms, zoomT) : null;
    const a1 = { id: 'st_text', kind: 'text', start: zoomT - 1500, end: zoomT + 2500, x: 0.05, y: 0.06, w: 0.3, h: 0.1, text: 'Auto-zoom on click ✨', color: '#ffc94a', fontSize: 40 };
    const a2 = { id: 'st_blur', kind: 'blur', start: 0, end: 99999, x: 0.72, y: 0.06, w: 0.22, h: 0.1, color: '#000', blurMode: 'pixelate', strength: 0.7 };
    const a3 = { id: 'st_arrow', kind: 'arrow', start: zoomT - 1500, end: zoomT + 2500, x: 0.18, y: 0.62, w: 0, h: 0, x2: z0 ? z0.focus.x - 0.03 : 0.4, y2: z0 ? z0.focus.y + 0.05 : 0.4, color: '#ff8a3d' };
    ed.commit({ ...edit0, annotations: [a1, a2, a3], cursor: { ...edit0.cursor, show: true } });
    await sleep(300);
    ed.seekOut(srcToOut(ed.getEdit().segments, zoomT) ?? 0);
    await sleep(1500);
    result.screens.editor = await api.selftestScreenshot('editor.png');
    // export dialog (v1.2 Warm Studio restyle)
    ed.openExport(); await sleep(900);
    result.screens.exportDialog = await api.selftestScreenshot('export.png');
    ed.closeExport(); await sleep(300);

    // ---------------- phase 2 features on the same project ----------------
    const media = await ed.getMedia();
    const projectDir = dirname(lp.path);
    const m = { screen: media.screenPath, webcam: media.webcamPath, mic: media.micPath, system: media.systemPath };

    await step('f9_captions', async () => {
      const caps = await generateCaptions(projectDir, m, 'tiny', 'en', false, () => {});
      if (!caps.length) throw new Error('no captions');
      ed.commit({ ...ed.getEdit(), captions: caps, captionStyle: { ...ed.getEdit().captionStyle, show: true } });
      const srt = await api.saveTextDialog('captions.srt', 'srt', captionsSrt(ed.getEdit()));
      const vtt = await api.saveTextDialog('captions.vtt', 'vtt', captionsVtt(ed.getEdit()));
      return { count: caps.length, first: caps.slice(0, 3).map((c) => `${c.start}-${c.end}: ${c.text}`), words: caps.reduce((n, c) => n + (c.words?.length ?? 0), 0), srt, vtt };
    });
    await step('f10_silence_filler', async () => {
      const e = ed.getEdit();
      const before = outputDuration(e.segments);
      const r = await cutSilences(e, m, 600, () => {});
      const f = cutFillers({ ...e, segments: r.segments });
      // keep the project un-cut for the following visual checks; report what would be removed
      return { silentRanges: r.removed.length, removedMs: Math.round(r.removed.reduce((n, x) => n + x.end - x.start, 0)), before, after: Math.round(outputDuration(r.segments)), fillersRemoved: f.removed };
    });
    await step('f4_freeze', async () => {
      const e = ed.getEdit();
      const segs = addFreeze(e.segments, 1000, 1500);
      ed.commit({ ...e, segments: segs });
      return { segments: segs.length, outMs: outputDuration(segs) };
    });
    await step('f3_overlays', async () => {
      const e = ed.getEdit();
      ed.commit({ ...e, overlays: [
        { id: 'ov_img', kind: 'image', path: run.assets.overlay, start: 6500, end: 9000, mode: 'pip', x: 0.8, y: 0.25, w: 0.28, opacity: 1, radius: 16 },
        { id: 'ov_vid', kind: 'video', path: media.webcamPath, start: 9500, end: 11500, offset: 0, mode: 'full', x: 0.5, y: 0.5, w: 1, opacity: 1 },
      ] });
      return { overlays: 2 };
    });
    await step('f17_brand_f18_music_f14_chapters_f1_camfx', async () => {
      const e = ed.getEdit();
      ed.commit({
        ...e,
        brand: { ...e.brand, logoPath: run.assets.logo, logoPos: 'tr', logoSize: 0.07, intro: { enabled: true, title: 'Cliqzen demo', subtitle: 'Made for Bonna', durationMs: 2000 }, outro: { enabled: true, title: 'Thanks for watching!', subtitle: 'ধন্যবাদ', durationMs: 1500 } },
        music: { ...e.music, path: appFilePath(BUILTIN_MUSIC[0].file), volume: 0.5, ducking: true, duckAmount: 0.7, loop: true },
        chapters: [{ id: 'c1', at: 0, title: 'Intro' }, { id: 'c2', at: 3000, title: 'Clicking the button' }, { id: 'c3', at: 7000, title: 'Orange action' }],
        camFx: { mode: 'blur', color: '#1e1b4b', blur: 14 },
        voiceovers: [{ id: 'vo1', path: run.assets.voice, at: 7500, durationMs: 11000, volume: 1, text: 'Test voiceover (JFK sample)' }],
        audio: { ...e.audio, replaceRanges: [{ start: 7000, end: 9000 }] },
      });
      const fx = await new CamFxProcessor().init();
      const ch = chaptersText(programChapters(ed.getEdit()));
      const musicSrc = await new AudioSource(appFilePath(BUILTIN_MUSIC[0].file)).open();
      return { programMs: programDuration(ed.getEdit()), camFxReady: fx.ready, camFxError: fx.failed, chapters: ch, musicSec: +musicSrc.durationSec.toFixed(2) };
    });
    await step('f11_tts_without_key', async () => {
      try { await api.ttsSpeak('hello', 'x', 'en', joinPath(dir, 'tts.wav')); return { unexpected: 'succeeded' }; }
      catch (e: any) { return { clearError: String(e?.message || e).slice(0, 120) }; }
    });
    await step('f19_youtube_status', async () => api.ytStatus());

    // screenshots of phase-2 UI
    ed.seekOut(2000 + (srcToOut(ed.getEdit().segments, 2600) ?? 0));
    ed.setTab('captions');
    await sleep(1800);
    result.screens.editorCaptions = await api.selftestScreenshot('editor-captions.png');
    ed.seekOut(800);
    ed.setTab('brand');
    await sleep(1200);
    result.screens.editorIntro = await api.selftestScreenshot('editor-intro-brand.png');
    ed.seekOut(2000 + (srcToOut(ed.getEdit().segments, 7200) ?? 0));
    ed.setTab('audio');
    await sleep(1500);
    result.screens.editorAudio = await api.selftestScreenshot('editor-audio-overlay.png');
    await testBridge.setLang!('bn');
    ed.setTab('captions');
    await sleep(1000);
    result.screens.editorBangla = await api.selftestScreenshot('editor-bangla.png');
    await testBridge.setLang!('en');
    ed.setTab('look');
    testBridge.setView!('settings');
    await sleep(1200);
    result.screens.settings = await api.selftestScreenshot('settings.png');
    // warm-charcoal dark variant
    await testBridge.setTheme!('dark');
    await sleep(600);
    result.screens.settingsDark = await api.selftestScreenshot('settings-dark.png');
    testBridge.setView!('home');
    await sleep(1200);
    result.screens.homeDark = await api.selftestScreenshot('home-dark.png');
    testBridge.setView!('editor');
    await sleep(1800);
    result.screens.editorDark = await api.selftestScreenshot('editor-dark.png');
    await testBridge.setTheme!('light');
    await sleep(800);

    // ---------------- v1.3 features (part A: editor) ----------------
    const v13ctx = { run, result, step, ed, lpPath: lp.path, dir, log, m };
    if (run.v13) {
      testBridge.setView!('editor');
      await waitFor(() => testBridge.editor);
      await sleep(1200);
      await runV13A(v13ctx);
      ed.setTab('look');
    }

    // compositor perf
    {
      const c = new OffscreenCanvas(1920, 1080);
      const ctx = c.getContext('2d')!;
      const v = document.querySelector('video') as HTMLVideoElement;
      const t0 = performance.now();
      for (let i = 0; i < 120; i++) renderFrame({ ctx, width: 1920, height: 1080, edit: ed.getEdit(), videoW: media.videoW, videoH: media.videoH, frame: v, webcam: null, webcamW: 0, webcamH: 0, tSrc: zoomT + i * 16, track: null, clicks: media.telemetry?.clicks ?? [], cursorMapped: true, bgImage: null });
      result.compositorMsPerFrame1080 = +((performance.now() - t0) / 120).toFixed(2);
    }

    // ---------------- exports (6, 13, 18 …) ----------------
    const edNow = testBridge.editor ?? ed; // the mounted editor (views were switched)
    const media2 = await edNow.getMedia();
    const cur = edNow.getEdit();
    const exp = async (name: string, opts: any) => {
      const t0 = performance.now();
      try {
        const r = await runExport(cur, media2, opts, joinPath(dir, name), () => {}, { cancelled: false });
        const st = await api.stat(r.path);
        log(`${name}: ${r.container} ${r.videoCodec}/${r.audioCodec} ${st?.size} bytes in ${Math.round(performance.now() - t0)}ms`);
        return { ...r, size: st?.size };
      } catch (e: any) { log(`${name} FAILED ${e?.stack || e}`); return { error: String(e?.message || e) }; }
    };
    result.exportMp4 = await exp('export-1080p30.mp4', { kind: 'video', resolution: '1080p', fps: 30, quality: 'high', hardware: true });
    result.exportShorts = await exp('export-shorts.mp4', { kind: 'video', resolution: '720p', fps: 30, quality: 'medium', reframe: true });
    result.exportWebm = await exp('export-720p-webm.mp4', { kind: 'video', resolution: '720p', fps: 30, quality: 'medium', forceWebm: true });
    result.exportGif = await exp('export.gif', { kind: 'gif', width: 480, fps: 10, loop: true });

    // ---------------- helper windows (15, 16, 7) ----------------
    await step('f16_teleprompter', async () => { await api.prompterShow(); await sleep(1800); return api.selftestScreenshotWin('prompter', 'teleprompter.png'); });
    await step('f15_draw_overlay', async () => { await api.drawToggle(true); await sleep(1500); const p = await api.selftestScreenshotWin('draw', 'draw-overlay.png'); await api.drawToggle(false); return p; });
    await step('f7_displays', async () => api.displays());

    // ---------------- v1.3 features (part B: export presets, share, screenshot, retakes, phone) ----------------
    if (run.v13) { testBridge.setView!('editor'); await sleep(800); await runV13B(v13ctx); }

    // ---------------- v1.4 features ----------------
    if (run.v14) { testBridge.setView!('editor'); await sleep(1000); await runV14({ result, step, dir, log, lpPath: lp.path }); }

    if (run.liveRecord) await liveTest(run, result, step);
    result.ok = true;
  } catch (e: any) {
    result.error = String(e?.stack || e);
  }
  await api.selftestDone(result);
}

async function liveTest(run: any, result: any, step: (n: string, fn: () => Promise<any>) => Promise<void>) {
  await step('liveRecording', async () => {
    const srcs = await api.listSources();
    const screen = srcs.find((s: any) => s.kind === 'screen');
    if (!screen) throw new Error('no screen source');
    testBridge.setView!('recorder');
    await sleep(500);
    const devices = !run.liveReal;
    await testBridge.startRecording!({ source: screen, micId: devices ? 'default' : null, systemAudio: false, webcamId: devices ? 'default' : null });
    const sess: any = await waitFor(() => { const s = testBridge.session!(); return s && s.state === 'recording' ? s : null; }, 20000);
    result.liveMimes = sess.mimes;
    result.liveCursorHidden = sess.cursorHidden;
    await sleep(run.liveSeconds ? run.liveSeconds * 500 : 2500);
    sess.pause(); await sleep(1000); sess.resume();
    await sleep(run.liveSeconds ? run.liveSeconds * 500 : 2500);
    await testBridge.stopRecording!();
    const ed2: any = await waitFor(() => (testBridge.editor && testBridge.editor.getMedia ? testBridge.editor : null), 30000);
    await ed2.waitReady();
    const md = await ed2.getMedia();
    const e2 = ed2.getEdit();
    ed2.seekOut(2000);
    await sleep(2500);
    result.liveVideoState = ed2.videoState();
    result.screens.liveEditor = await api.selftestScreenshot(run.liveReal ? 'editor-live-real.png' : 'editor-live-recording.png');
    return { screen: md.screenPath, mic: md.micPath, webcam: md.webcamPath, durationMs: outputDuration(e2.segments), videoW: md.videoW, videoH: md.videoH, samples: md.telemetry?.samples?.length, clicks: md.telemetry?.clicks?.length, keys: md.telemetry?.keys?.length, zooms: e2.zooms.length };
  });
}
