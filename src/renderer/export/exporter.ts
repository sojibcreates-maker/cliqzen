import {
  Output, Mp4OutputFormat, WebMOutputFormat, StreamTarget, CanvasSource, AudioBufferSource,
  canEncodeVideo, canEncodeAudio, QUALITY_LOW, QUALITY_MEDIUM, QUALITY_HIGH, QUALITY_VERY_HIGH,
} from 'mediabunny';
import { GIFEncoder, quantize, applyPalette } from 'gifenc';
import type { EditState, Telemetry } from '../../core/types';
import { outputSize, type Resolution } from '../../core/layout';
import { buildSmoothTrack } from '../../core/cursor';
import { programFrames, introMs } from '../../core/program';
import { renderFrame, renderTitleCard } from '../render/compositor';
import { CamFxProcessor } from '../render/camfx';
import { openFrames, type FrameProvider } from './frames';
import { ProgramMixer, WINDOW_MS } from './audio';
import { mediaUrl } from '../api';
import { createWriteStream } from './writer';
import { api } from '../api';
import { applyCursorRanges, keyCombos } from '../../core/effects';
import { bitrateForTarget, correctedBitrate } from '../../core/exportPresets';
import { programDuration } from '../../core/program';
import { clipById, editForClipFrame } from '../../core/clips';

export interface ExportMedia {
  screenPath: string;
  webcamPath?: string;
  micPath?: string;
  systemPath?: string;
  videoW: number;
  videoH: number;
  telemetry: Telemetry | null;
  bgImage: ImageBitmap | null;
  /** v1.4 custom cursor image */ cursorImage?: ImageBitmap | null;
  logo?: ImageBitmap | null;
}

export interface VideoExportOptions {
  kind: 'video';
  resolution: Resolution;
  fps: 30 | 60;
  quality: 'low' | 'medium' | 'high';
  /** Force WebM (testing / user choice). */
  forceWebm?: boolean;
  /** Shorts: 9:16 output with a crop that follows the zoom focus / cursor. */
  reframe?: boolean;
  /** Prefer the GPU encoder (lower CPU). */
  hardware?: boolean;
  aspect?: import('../../core/types').Aspect;
  /** v1.3: keep the file under this many bytes (platform presets such as WhatsApp / Email). */
  targetBytes?: number;
  /** v1.3: explicit video bitrate (bps); set internally by the size-target passes. */
  videoBitrate?: number;
}
export interface GifExportOptions { kind: 'gif'; width: number; fps: number; loop: boolean; reframe?: boolean }
export type ExportOptions = VideoExportOptions | GifExportOptions;

export interface ExportProgress { phase: 'audio' | 'frames' | 'finalizing'; done: number; total: number; pass?: number }
export interface ExportResult { path: string; container: 'mp4' | 'webm' | 'gif'; videoCodec: string; audioCodec: string | null; frames: number; ms: number; frameSource: string }

export class ExportCancelled extends Error { constructor() { super('cancelled'); } }

/** Decide container + codecs. H.264 in MP4 when the encoder exists, otherwise VP9/VP8 WebM. */
export async function pickCodecs(width: number, height: number, fps: number, forceWebm = false, hardware = false) {
  if (!forceWebm && hardware && (await canEncodeVideo('avc', { width, height, frameRate: fps, hardwareAcceleration: 'prefer-hardware' } as any).catch(() => false))) {
    const audio: 'aac' | 'opus' | null = (await canEncodeAudio('aac')) ? 'aac' : (await canEncodeAudio('opus')) ? 'opus' : null;
    return { container: 'mp4' as const, video: 'avc' as const, audio, hw: true };
  }
  if (!forceWebm && (await canEncodeVideo('avc', { width, height, frameRate: fps }))) {
    const audio: 'aac' | 'opus' | null = (await canEncodeAudio('aac')) ? 'aac' : (await canEncodeAudio('opus')) ? 'opus' : null;
    return { container: 'mp4' as const, video: 'avc' as const, audio };
  }
  for (const v of ['vp9', 'vp8'] as const) {
    if (await canEncodeVideo(v, { width, height, frameRate: fps })) {
      return { container: 'webm' as const, video: v, audio: (await canEncodeAudio('opus')) ? ('opus' as const) : null };
    }
  }
  throw new Error('No supported video encoder (H.264 / VP9 / VP8) was found.');
}

/**
 * Export. With a size target the first pass uses a bitrate computed from the program length; if the file still
 * overshoots (encoders don't hit bitrates exactly), one corrective second pass re-encodes at a lower bitrate.
 */
export async function runExport(
  edit: EditState, media: ExportMedia, opts: ExportOptions, outPath: string,
  onProgress: (p: ExportProgress) => void, signal: { cancelled: boolean },
): Promise<ExportResult & { passes?: number; targetBytes?: number; bitrate?: number }> {
  if (opts.kind !== 'video' || !opts.targetBytes) return runExportOnce(edit, media, opts, outPath, onProgress, signal);
  let bitrate = bitrateForTarget(opts.targetBytes, programDuration(edit), TARGET_AUDIO_BPS);
  let r = await runExportOnce(edit, media, { ...opts, videoBitrate: bitrate }, outPath, (p) => onProgress({ ...p, pass: 1 }), signal);
  let size = (await api.stat(r.path))?.size ?? 0;
  if (size > opts.targetBytes) {
    bitrate = correctedBitrate(bitrate, size, opts.targetBytes);
    r = await runExportOnce(edit, media, { ...opts, videoBitrate: bitrate }, outPath, (p) => onProgress({ ...p, pass: 2 }), signal);
    size = (await api.stat(r.path))?.size ?? 0;
    return { ...r, passes: 2, targetBytes: opts.targetBytes, bitrate };
  }
  return { ...r, passes: 1, targetBytes: opts.targetBytes, bitrate };
}
export const TARGET_AUDIO_BPS = 96_000;

async function runExportOnce(
  edit: EditState, media: ExportMedia, opts: ExportOptions, outPath: string,
  onProgress: (p: ExportProgress) => void, signal: { cancelled: boolean },
): Promise<ExportResult> {
  const t0 = performance.now();
  const fps = opts.fps;
  const vertOn = !!edit.vertical?.enabled;
  if (vertOn) opts = { ...opts, reframe: false, ...(opts.kind === 'video' ? { aspect: undefined } : {}) } as typeof opts;
  const aspect = opts.reframe ? '9:16' : (opts.kind === 'video' && opts.aspect) || edit.look.aspect;
  if (opts.kind === 'video' && opts.aspect && !opts.reframe) edit = { ...edit, look: { ...edit.look, aspect: opts.aspect } };
  let width: number, height: number;
  if (opts.kind === 'video') ({ width, height } = outputSize(aspect, opts.resolution));
  else {
    const ref = outputSize(aspect, '1080p');
    width = Math.round(opts.width / 2) * 2;
    height = Math.round((ref.height / ref.width) * width / 2) * 2;
  }
  const plan = programFrames(edit, fps);
  const mainTimes = plan.filter((p) => p.part === 'main' && !p.clip).map((p) => (p as any).src as number); // main-recording frames only (webcam/cursor sync)
  const tel = media.telemetry;
  const track = tel && tel.cursorMapped ? buildSmoothTrack(applyCursorRanges(tel.samples, edit.cursorRanges), edit.cursor.smoothing) : null;
  const combos = keyCombos(tel?.keyEvents, edit.effects?.keys.onlyShortcuts);
  const clicks = tel?.clicks ?? [];
  const intro = introMs(edit);

  const canvas = new OffscreenCanvas(width, height);
  const ctx = canvas.getContext('2d', { alpha: false }) as OffscreenCanvasRenderingContext2D;

  const screen = await openFrames(media.screenPath, plan.filter((p) => p.part === 'main' && !p.clip).map((p) => (p as any).src as number).length ? plan.filter((p) => p.part === 'main' && !p.clip).map((p) => (p as any).src as number) : [0]);
  // v1.6 imported clips: one frame provider per clip, fed only that clip's frame times (in plan order)
  const clipProvs = new Map<string, FrameProvider>();
  for (const c of edit.clips ?? []) {
    const times = plan.filter((p) => p.part === 'main' && p.clip === c.id).map((p) => (p as any).src as number);
    if (!times.length) continue;
    try { clipProvs.set(c.id, await openFrames(c.path, times)); } catch (e) { console.warn('imported clip unavailable', c.path, e); }
  }
  const cam = media.webcamPath && edit.webcam.show ? await openFrames(media.webcamPath, mainTimes.length ? mainTimes : [0]).catch(() => null) : null;
  const fx = cam && edit.camFx && edit.camFx.mode !== 'none' ? await new CamFxProcessor().init() : null;

  // second-track media: per overlay, the frames where it is visible
  type Ov = { clip: (typeof edit.overlays & {})[number]; img?: ImageBitmap; prov?: FrameProvider; active: Set<number> };
  const ovs: Ov[] = [];
  for (const clip of edit.overlays ?? []) {
    const active = new Set<number>(); const times: number[] = [];
    plan.forEach((p, i) => { if (p.part === 'main' && p.local >= clip.start && p.local < clip.end) { active.add(i); times.push((clip.offset ?? 0) + p.local - clip.start); } });
    if (!active.size) continue;
    try {
      if (clip.kind === 'image') ovs.push({ clip, active, img: await createImageBitmap(await (await fetch(mediaUrl(clip.path))).blob()) });
      else ovs.push({ clip, active, prov: await openFrames(clip.path, times) });
    } catch (e) { console.warn('overlay unavailable', clip.path, e); }
  }
  const cleanup = () => { screen.dispose(); cam?.dispose(); ovs.forEach((o) => o.prov?.dispose()); clipProvs.forEach((p) => p.dispose()); };
  const logoSize = media.logo ? { w: media.logo.width, h: media.logo.height } : undefined;

  const drawAt = async (i: number) => {
    const p = plan[i];
    const ovFrames: Array<{ clip: any; source: CanvasImageSource; w: number; h: number }> = [];
    for (const o of ovs) {
      if (!o.active.has(i)) continue;
      if (o.img) ovFrames.push({ clip: o.clip, source: o.img, w: o.img.width, h: o.img.height });
      else if (o.prov) { const f = await o.prov.next(); if (f) ovFrames.push({ clip: o.clip, source: f, w: o.prov.width, h: o.prov.height }); }
    }
    if (p.part !== 'main') {
      const card = p.part === 'intro' ? edit.brand!.intro : edit.brand!.outro;
      renderTitleCard(ctx, width, height, edit, card, edit.brand!, p.progress, media.logo, logoSize);
      return;
    }
    const clipDef = clipById(edit, p.clip);
    const prov = p.clip ? clipProvs.get(p.clip) : screen;
    const frame = prov ? await prov.next() : null;
    let camFrame: CanvasImageSource | null = !p.clip && cam ? await cam.next() : null;
    if (camFrame && fx) camFrame = fx.process(camFrame, cam!.width, cam!.height, edit.camFx, (i * 1000) / fps);
    renderFrame({
      ctx, width, height, edit: editForClipFrame(edit, p.clip),
      videoW: clipDef?.width || prov?.width || media.videoW || screen.width, videoH: clipDef?.height || prov?.height || media.videoH || screen.height,
      frame, webcam: camFrame, webcamW: cam?.width ?? 0, webcamH: cam?.height ?? 0,
      tSrc: p.src, track, clicks, cursorMapped: !!tel?.cursorMapped,
      bgImage: media.bgImage, bgImageSize: media.bgImage ? { w: media.bgImage.width, h: media.bgImage.height } : undefined,
      reframe: !!opts.reframe, overlays: ovFrames, logo: media.logo ?? null, logoSize, tMain: p.local, keyCombos: combos,
      cursorSamples: tel?.samples, cursorImage: media.cursorImage ?? null, cursorTypes: (tel as any)?.cursorTypes,
    });
  };
  const times = plan; void intro;

  try {
    if (opts.kind === 'gif') {
      const gif = GIFEncoder();
      const delay = Math.round(1000 / fps);
      for (let i = 0; i < times.length; i++) {
        if (signal.cancelled) throw new ExportCancelled();
        await drawAt(i);
        const data = ctx.getImageData(0, 0, width, height).data;
        const palette = quantize(data, 256, { format: 'rgb565' });
        const index = applyPalette(data, palette, 'rgb565');
        gif.writeFrame(index, width, height, { palette, delay, repeat: opts.loop ? 0 : -1 });
        onProgress({ phase: 'frames', done: i + 1, total: times.length });
        if (i % 4 === 0) await new Promise((r) => setTimeout(r, 0));
      }
      gif.finish();
      onProgress({ phase: 'finalizing', done: 1, total: 1 });
      const bytes = gif.bytes();
      await api.writeBinary(outPath, bytes.slice().buffer as ArrayBuffer);
      return { path: outPath, container: 'gif', videoCodec: 'gif', audioCodec: null, frames: times.length, ms: performance.now() - t0, frameSource: screen.kind };
    }

    const codecs = await pickCodecs(width, height, fps, opts.forceWebm, opts.hardware);
    const finalPath = codecs.container === 'webm' ? outPath.replace(/\.mp4$/i, '.webm') : outPath;
    const { writable, close } = await createWriteStream(finalPath);
    let mixer: ProgramMixer | null = null;
    try {
    const output = new Output({
      format: codecs.container === 'mp4' ? new Mp4OutputFormat({ fastStart: false }) : new WebMOutputFormat(),
      target: new StreamTarget(writable, { chunked: true }),
    });
    const quality = { low: QUALITY_LOW, medium: QUALITY_MEDIUM, high: width * height > 2560 * 1440 ? QUALITY_HIGH : QUALITY_VERY_HIGH }[opts.quality];
    const vsrc = new CanvasSource(canvas, { codec: codecs.video, bitrate: opts.videoBitrate ?? quality, keyFrameInterval: 2, latencyMode: 'quality', ...(opts.videoBitrate ? { bitrateMode: 'constant' } : {}), ...((codecs as any).hw ? { hardwareAcceleration: 'prefer-hardware' } : {}) } as any);
    output.addVideoTrack(vsrc, { frameRate: fps });

    let asrc: AudioBufferSource | null = null;
    if (codecs.audio) {
      onProgress({ phase: 'audio', done: 0, total: 1 });
      mixer = await new ProgramMixer(edit, { micPath: media.micPath, systemPath: media.systemPath }).open();
      if (mixer.hasAudio) { asrc = new AudioBufferSource({ codec: codecs.audio, bitrate: opts.videoBitrate ? TARGET_AUDIO_BPS : QUALITY_HIGH }); output.addAudioTrack(asrc); }
      else { mixer.close(); mixer = null; }
    }
    await output.start();
    let audioDone = 0; // program ms already mixed & queued
    const pumpAudio = async (untilMs: number) => {
      if (!mixer || !asrc) return;
      while (audioDone < Math.min(untilMs, mixer.total)) {
        const w1 = Math.min(mixer.total, audioDone + WINDOW_MS);
        await asrc.add(await mixer.window(audioDone, w1));
        audioDone = w1;
      }
    };

    const dt = 1 / fps;
    for (let i = 0; i < times.length; i++) {
      if (signal.cancelled) { await output.cancel(); await close(); await api.remove(finalPath); throw new ExportCancelled(); }
      if (i % 30 === 0) await pumpAudio((i / fps) * 1000 + WINDOW_MS);
      await drawAt(i);
      await vsrc.add(i * dt, dt);
      if (i % 3 === 0) onProgress({ phase: 'frames', done: i + 1, total: times.length });
    }
    await pumpAudio(Infinity);
    onProgress({ phase: 'finalizing', done: 1, total: 1 });
    await output.finalize();
    return {
      path: finalPath, container: codecs.container, videoCodec: codecs.video + ((codecs as any).hw ? ' (hw)' : ''), audioCodec: asrc ? codecs.audio : null,
      frames: times.length, ms: performance.now() - t0, frameSource: screen.kind,
    };
    } finally {
      mixer?.close();
      await close().catch(() => {}); // fd in main must not leak on error/cancel
    }
  } finally {
    cleanup();
  }
}
