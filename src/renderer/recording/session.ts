import { api, type SourceInfo } from '../api';
import type { Telemetry } from '../../core/types';

export interface RecordOptions {
  source: SourceInfo;
  micId: string | null;
  systemAudio: boolean;
  webcamId: string | null;
  lowCpu?: boolean;
  noiseSuppression?: boolean;
  echoCancellation?: boolean;
  rnnoise?: boolean;
  /** v1.3 clip mode: record this take into a given folder. */
  folder?: string;
}

interface Track { name: string; recorder: MediaRecorder; queue: Promise<unknown>; stopped: Promise<void> }

function pickMime(kind: 'video' | 'audio', lowCpu = false) {
  const list = kind === 'video'
    ? [...(lowCpu ? ['video/webm;codecs=h264', 'video/x-matroska;codecs=avc1'] : []), 'video/webm;codecs=vp9', 'video/webm;codecs=vp8', 'video/webm']
    : ['audio/webm;codecs=opus', 'audio/webm'];
  return list.find((m) => MediaRecorder.isTypeSupported(m)) ?? '';
}

/** One recording: screen (+ optional system audio, mic, webcam), each into its own WebM file. */
export class RecordingSession {
  private streams: MediaStream[] = [];
  private tracks: Track[] = [];
  mimes: Record<string, string> = {};
  cursorHidden = false;
  folder = '';
  state: 'idle' | 'ready' | 'recording' | 'paused' | 'stopped' = 'idle';
  private screenStream: MediaStream | null = null;
  private sysStream: MediaStream | null = null;
  private micStream: MediaStream | null = null;
  private camStream: MediaStream | null = null;
  private audioCtx: AudioContext | null = null;
  rnnoiseError: string | null = null;
  onEnded?: () => void;

  /** Run the mic through RNNoise (WASM AudioWorklet, bundled offline). */
  private async rnnoise(stream: MediaStream): Promise<MediaStream> {
    const { RnnoiseWorkletNode, loadRnnoise } = await import('@sapphi-red/web-noise-suppressor');
    const ctx = new AudioContext({ sampleRate: 48000 });
    this.audioCtx = ctx;
    const base = new URL('./rnnoise/', location.href).href;
    const wasm = await loadRnnoise({ url: base + 'rnnoise.wasm', simdUrl: base + 'rnnoise_simd.wasm' });
    await ctx.audioWorklet.addModule(base + 'workletProcessor.js');
    const src = ctx.createMediaStreamSource(stream);
    const node = new RnnoiseWorkletNode(ctx, { wasmBinary: wasm, maxChannels: 1 });
    const dest = ctx.createMediaStreamDestination();
    src.connect(node); node.connect(dest);
    return dest.stream;
  }
  get webcamDeviceId() { return this.opts.webcamId; }

  constructor(private opts: RecordOptions) {}

  /** Acquire all streams (permission prompts happen here, before the countdown). */
  async prepare() {
    const { source, systemAudio, micId, webcamId } = this.opts;
    await api.selectCapture({ sourceId: source.id, systemAudio });
    const size = source.size;
    const videoConstraints: any = {
      frameRate: { ideal: 60, max: 60 },
      cursor: 'never', // hide the OS cursor; Cliqzen draws its own (honoured where the platform supports it)
    };
    if (size) { videoConstraints.width = { ideal: size.width }; videoConstraints.height = { ideal: size.height }; }
    const display = await navigator.mediaDevices.getDisplayMedia({ video: videoConstraints, audio: systemAudio } as any);
    this.streams.push(display);
    const vtrack = display.getVideoTracks()[0];
    const settings: any = vtrack.getSettings();
    this.cursorHidden = settings.cursor === 'never';
    this.screenStream = new MediaStream([vtrack]);
    const atrack = display.getAudioTracks()[0];
    if (atrack) this.sysStream = new MediaStream([atrack]);
    vtrack.addEventListener('ended', () => this.onEnded?.());

    if (micId) {
      try {
        const raw = await navigator.mediaDevices.getUserMedia({
          audio: { deviceId: micId === 'default' ? undefined : { exact: micId }, echoCancellation: this.opts.echoCancellation ?? true, noiseSuppression: (this.opts.noiseSuppression ?? true) && !this.opts.rnnoise, autoGainControl: true },
        });
        this.streams.push(raw);
        this.micStream = this.opts.rnnoise ? await this.rnnoise(raw).catch((e) => { console.warn('RNNoise unavailable', e); this.rnnoiseError = String(e?.message || e); return raw; }) : raw;
      } catch (e) { console.warn('mic unavailable', e); }
    }
    if (webcamId) {
      try {
        this.camStream = await navigator.mediaDevices.getUserMedia({
          video: { deviceId: webcamId === 'default' ? undefined : { exact: webcamId }, width: { ideal: 1280 }, height: { ideal: 720 }, frameRate: { ideal: 30 } },
        });
        this.streams.push(this.camStream);
      } catch (e) { console.warn('webcam unavailable', e); }
    }
    const begin = await api.recBegin({ sourceId: source.id, kind: source.kind, displayId: source.displayId, folder: this.opts.folder });
    this.folder = begin.folder;
    this.state = 'ready';
  }

  private addRecorder(name: string, stream: MediaStream, kind: 'video' | 'audio', bps: number) {
    const mimeType = pickMime(kind, kind === 'video' && name === 'screen.webm' && !!this.opts.lowCpu);
    this.mimes[name] = mimeType;
    const opts: MediaRecorderOptions = { mimeType: mimeType || undefined };
    if (kind === 'video') opts.videoBitsPerSecond = bps; else opts.audioBitsPerSecond = bps;
    const recorder = new MediaRecorder(stream, opts);
    const t: Track = { name, recorder, queue: Promise.resolve(), stopped: Promise.resolve() };
    t.stopped = new Promise<void>((res) => recorder.addEventListener('stop', () => res()));
    recorder.addEventListener('dataavailable', (e) => {
      if (!e.data || !e.data.size) return;
      const blob = e.data;
      t.queue = t.queue.then(async () => api.recChunk(name, await blob.arrayBuffer())).catch((err) => console.error('chunk write failed', err));
    });
    this.tracks.push(t);
    return recorder;
  }

  start() {
    if (this.state !== 'ready') throw new Error('not prepared');
    const vs = this.screenStream!.getVideoTracks()[0].getSettings();
    const px = (vs.width ?? 1920) * (vs.height ?? 1080);
    const bps = Math.round(Math.min(40e6, Math.max(6e6, px * 60 * 0.09)));
    const screen = this.addRecorder('screen.webm', this.screenStream!, 'video', bps);
    if (this.sysStream) this.addRecorder('system.webm', this.sysStream, 'audio', 192000);
    if (this.micStream) this.addRecorder('mic.webm', this.micStream, 'audio', 160000);
    if (this.camStream) this.addRecorder('webcam.webm', this.camStream, 'video', 4e6);
    screen.addEventListener('start', () => api.recStarted(Date.now(), this.cursorHidden), { once: true });
    for (const t of this.tracks) t.recorder.start(1000);
    this.state = 'recording';
  }

  pause() {
    if (this.state !== 'recording') return;
    for (const t of this.tracks) if (t.recorder.state === 'recording') t.recorder.pause();
    api.recPause();
    this.state = 'paused';
  }

  resume() {
    if (this.state !== 'paused') return;
    for (const t of this.tracks) if (t.recorder.state === 'paused') t.recorder.resume();
    api.recResume();
    this.state = 'recording';
  }

  async stop(): Promise<{ folder: string; telemetry: Telemetry | null; files: string[] } | null> {
    if (this.state === 'stopped') return null;
    this.state = 'stopped';
    for (const t of this.tracks) if (t.recorder.state !== 'inactive') t.recorder.stop();
    await Promise.all(this.tracks.map((t) => t.stopped));
    await Promise.all(this.tracks.map((t) => t.queue));
    this.release();
    return api.recStop(this.cursorHidden);
  }

  release() {
    for (const s of this.streams) for (const tr of s.getTracks()) tr.stop();
    this.streams = [];
    this.audioCtx?.close().catch(() => {}); this.audioCtx = null;
  }
}
