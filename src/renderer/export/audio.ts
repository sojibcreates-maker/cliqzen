// Audio engine: windowed mixing (constant memory, safe for 80+ minute recordings).
import { Input, ALL_FORMATS, UrlSource, AudioBufferSink } from 'mediabunny';
import type { EditState, Segment } from '../../core/types';
import { timeStretch } from '../../core/wsola';
import { segmentOutStarts, segOutLen, srcRangeToOut } from '../../core/timeline';
import { introMs, programDuration } from '../../core/program';
import { envelopeFromSamples, speechActivity, duckingGains, type Envelope } from '../../core/audioAnalysis';
import { mediaUrl, api } from '../api';

export const SR = 48000;
export const WINDOW_MS = 10000;

/** A seekable audio source (mediabunny demux+decode, with a decodeAudioData fallback). */
export class AudioSource {
  private input: Input | null = null;
  private sink: AudioBufferSink | null = null;
  private decoded: AudioBuffer | null = null;
  first = 0;
  durationSec = 0;
  constructor(public path: string) {}
  async open() {
    try {
      this.input = new Input({ source: new UrlSource(mediaUrl(this.path)), formats: ALL_FORMATS });
      const tr = await this.input.getPrimaryAudioTrack();
      if (!tr || !(await tr.canDecode())) throw new Error('no decodable audio track');
      this.first = await tr.getFirstTimestamp().catch(() => 0);
      this.durationSec = (await tr.computeDuration()) - this.first;
      this.sink = new AudioBufferSink(tr);
    } catch (e) {
      console.warn('mediabunny audio failed, using decodeAudioData', this.path, e);
      const ctx = new OfflineAudioContext(2, SR, SR);
      this.decoded = await ctx.decodeAudioData(await (await fetch(mediaUrl(this.path))).arrayBuffer());
      this.durationSec = this.decoded.duration;
    }
    return this;
  }
  /** Buffers covering [a,b] seconds of media time (relative to the first sample). */
  async *range(a: number, b: number): AsyncGenerator<{ buffer: AudioBuffer; t: number }> {
    if (b <= a) return;
    if (this.sink) {
      for await (const w of this.sink.buffers(this.first + a, this.first + b)) yield { buffer: w.buffer, t: w.timestamp - this.first };
    } else if (this.decoded) {
      yield { buffer: this.decoded, t: 0 };
    }
  }
  close() { this.input?.dispose?.(); }
}

export interface MixMedia { micPath?: string; systemPath?: string }

/** Mixes the whole program (intro + edited clip + outro) in WINDOW_MS windows. */
export class ProgramMixer {
  private mic: AudioSource | null = null;
  private sys: AudioSource | null = null;
  private voices = new Map<string, AudioSource>();
  private clipAudio = new Map<string, AudioSource>(); // v1.6 imported clips' own audio
  private music: AudioBuffer | null = null;
  private duckState = 1;
  total = 0;
  constructor(private edit: EditState, private media: MixMedia) {}

  get hasAudio() {
    const e = this.edit;
    return !!((this.media.micPath && !e.audio.micMuted && e.audio.micVolume > 0) || (this.media.systemPath && !e.audio.systemMuted && e.audio.systemVolume > 0)
      || (e.music?.path && e.music.volume > 0) || (e.voiceovers?.length) || (e.clips?.length));
  }

  async open() {
    const e = this.edit;
    this.total = programDuration(e);
    if (this.media.micPath && !e.audio.micMuted) this.mic = await new AudioSource(this.media.micPath).open().catch(() => null);
    if (this.media.systemPath && !e.audio.systemMuted) this.sys = await new AudioSource(this.media.systemPath).open().catch(() => null);
    for (const v of e.voiceovers ?? []) { const s = await new AudioSource(v.path).open().catch(() => null); if (s) this.voices.set(v.id, s); }
    for (const c of e.clips ?? []) { const s = await new AudioSource(c.path).open().catch(() => null); if (s) this.clipAudio.set(c.id, s); }
    if (e.music?.path) {
      try { const ctx = new OfflineAudioContext(2, SR, SR); this.music = await ctx.decodeAudioData(await (await fetch(mediaUrl(e.music.path))).arrayBuffer()); }
      catch (err) { console.warn('music decode failed', err); }
    }
    return this;
  }

  /** Render program window [w0, w1) ms into a stereo AudioBuffer. */
  async window(w0: number, w1: number): Promise<AudioBuffer> {
    const e = this.edit;
    const len = Math.max(1, Math.round(((w1 - w0) / 1000) * SR));
    const ctx = new OfflineAudioContext(2, len, SR);
    const voiceBus = ctx.createGain(); voiceBus.connect(ctx.destination);
    const intro = introMs(e);
    const starts = segmentOutStarts(e.segments);
    // main mic/system play only under main segments; each imported clip plays its own audio under its segments
    const tracks: Array<[AudioSource | null, number, string | undefined]> = [
      [this.mic, e.audio.micVolume, undefined], [this.sys, e.audio.systemVolume, undefined],
      ...(e.clips ?? []).map((c) => [this.clipAudio.get(c.id) ?? null, c.volume ?? 1, c.id] as [AudioSource | null, number, string | undefined]),
    ];
    for (const [src, vol, trackClip] of tracks) {
      if (!src) continue;
      const g = ctx.createGain(); g.gain.value = vol; g.connect(voiceBus);
      // mute under "replace" ranges (e.g. covered by a voiceover)
      for (const r of trackClip ? [] : (e.audio.replaceRanges ?? [])) {
        for (const [a, b] of srcRangeToOut(e.segments, r.start, r.end, false)) {
          const s = (intro + a - w0) / 1000, t = (intro + b - w0) / 1000;
          if (t <= 0 || s >= len / SR) continue;
          g.gain.setValueAtTime(vol, Math.max(0, s - 0.02));
          g.gain.linearRampToValueAtTime(0, Math.max(0, s));
          g.gain.setValueAtTime(0, Math.max(0, t - 0.0001));
          g.gain.linearRampToValueAtTime(vol, Math.max(0, t + 0.03));
        }
      }
      for (let i = 0; i < e.segments.length; i++) {
        const sg = e.segments[i];
        if (sg.freeze || (sg.clip ?? undefined) !== trackClip) continue;
        const p0 = intro + starts[i], p1 = p0 + segOutLen(sg);
        const a = Math.max(w0, p0), b = Math.min(w1, p1);
        if (b <= a) continue;
        const srcA = sg.srcStart + (a - p0) * sg.speed, srcB = sg.srcStart + (b - p0) * sg.speed;
        // v1.6: pitch-preserving WSOLA stretch instead of playbackRate (which shifts pitch).
        // Speed ~1 keeps the exact old scheduling below; voiceovers are unchanged.
        if (Math.abs(sg.speed - 1) > 0.01) {
          const ok = await this.scheduleStretched(ctx, g, src, sg, a, b, srcA, srcB, w0)
            .catch((err) => { console.warn('WSOLA stretch failed, falling back to playbackRate', err); return false; });
          if (ok) continue;
        }
        for await (const { buffer, t } of src.range(srcA / 1000, srcB / 1000)) {
          // program time where this buffer's first sample lands
          const at = p0 + (t * 1000 - sg.srcStart) / sg.speed;
          let when = (at - w0) / 1000, offset = 0;
          const minWhen = (a - w0) / 1000;
          if (when < minWhen) { offset = (minWhen - when) * sg.speed; when = minWhen; }
          const maxDur = srcB / 1000 - (t + offset);
          if (maxDur <= 0 || offset >= buffer.duration) continue;
          const node = ctx.createBufferSource();
          node.buffer = buffer; node.playbackRate.value = sg.speed; node.connect(g);
          node.start(when, offset, Math.min(buffer.duration - offset, maxDur));
        }
      }
    }
    for (const v of e.voiceovers ?? []) {
      const src = this.voices.get(v.id); if (!src) continue;
      const rate = Math.max(0.5, Math.min(2, v.rate ?? 1));
      const p0 = intro + v.at, p1 = p0 + (src.durationSec * 1000) / rate;
      const a = Math.max(w0, p0), b = Math.min(w1, p1);
      if (b <= a) continue;
      const g = ctx.createGain(); g.gain.value = v.volume; g.connect(voiceBus);
      for await (const { buffer, t } of src.range(((a - p0) * rate) / 1000, ((b - p0) * rate) / 1000)) {
        let when = (p0 + (t * 1000) / rate - w0) / 1000, offset = 0;
        if (when < 0) { offset = -when * rate; when = 0; }
        if (offset >= buffer.duration) continue;
        const node = ctx.createBufferSource(); node.buffer = buffer; node.playbackRate.value = rate; node.connect(g); node.start(when, offset);
      }
    }
    let voice = await ctx.startRendering();
    const m = e.music;
    if (!this.music || !m || m.volume <= 0) return voice;
    // second pass: music under the voice, ducked where the voice track has speech
    const ctx2 = new OfflineAudioContext(2, len, SR);
    const vnode = ctx2.createBufferSource(); vnode.buffer = voice; vnode.connect(ctx2.destination); vnode.start(0);
    const mg = ctx2.createGain(); mg.connect(ctx2.destination);
    const hop = 20;
    if (m.ducking) {
      const mono = voice.getChannelData(0);
      const env = envelopeFromSamples(mono, SR, hop);
      const act = speechActivity(env, -42);
      const gains = duckingGains(act, hop, m.duckAmount, 250, this.duckState);
      this.duckState = gains.length ? gains[gains.length - 1] : this.duckState;
      const curve = new Float32Array(gains.length);
      for (let i = 0; i < gains.length; i++) curve[i] = gains[i] * m.volume;
      if (curve.length > 1) mg.gain.setValueCurveAtTime(curve, 0, len / SR);
      else mg.gain.value = m.volume;
    } else mg.gain.value = m.volume;
    const dur = this.music.duration;
    const startInMusic = (w0 / 1000) % dur;
    if (m.loop || w0 / 1000 < dur) {
      const mn = ctx2.createBufferSource(); mn.buffer = this.music; mn.loop = !!m.loop; mn.connect(mg);
      mn.start(0, startInMusic);
    }
    // fade music out over the last 1.5 s of the program
    const fadeStart = (this.total - 1500 - w0) / 1000;
    if (fadeStart < len / SR) { const now = Math.max(0, fadeStart); mg.gain.cancelScheduledValues(now); mg.gain.setValueAtTime(m.volume * this.duckState, now); mg.gain.linearRampToValueAtTime(0, Math.max(now + 0.01, (this.total - w0) / 1000)); }
    voice = await ctx2.startRendering();
    return voice;
  }

  /**
   * Schedule one segment/window overlap [a, b) (program ms; source [srcA, srcB) ms)
   * pitch-preserved: render the source at rate 1 with a 100 ms source margin on
   * each side (clamped to the segment, so cut-out audio never bleeds in), WSOLA
   * stretch it, trim the margin back off in program time, and schedule the exact
   * overlap at rate 1 into the track gain `g` (replace-range automation on `g`
   * therefore applies unchanged). The margin means the trimmed edges are interior
   * to the stretch, so window boundaries have no fade dip or click; alignment is
   * nominal-anchored in the stretcher, within a few ms. Returns false only if
   * there is nothing renderable, so the caller can fall back to playbackRate.
   */
  private async scheduleStretched(ctx: OfflineAudioContext, g: GainNode, src: AudioSource, sg: Segment,
    a: number, b: number, srcA: number, srcB: number, w0: number): Promise<boolean> {
    const MARGIN_MS = 100;
    const mA = Math.max(sg.srcStart, srcA - MARGIN_MS), mB = Math.min(sg.srcEnd, srcB + MARGIN_MS);
    const srcDur = (mB - mA) / 1000;
    if (srcDur <= 0) return false;
    const sub = new OfflineAudioContext(2, Math.max(1, Math.round(srcDur * SR)), SR);
    let any = false;
    for await (const { buffer, t } of src.range(mA / 1000, mB / 1000)) {
      let when = t - mA / 1000, offset = 0;
      if (when < 0) { offset = -when; when = 0; }
      if (offset >= buffer.duration || when >= srcDur) continue;
      const node = sub.createBufferSource();
      node.buffer = buffer; node.connect(sub.destination);
      node.start(when, offset, Math.min(buffer.duration - offset, srcDur - when));
      any = true;
    }
    if (!any) return true; // no source audio here (silence): nothing to schedule, no fallback needed
    const rendered = await sub.startRendering();
    const stretched = timeStretch([rendered.getChannelData(0), rendered.getChannelData(1)], SR, sg.speed);
    const trimStart = Math.round(((srcA - mA) / sg.speed / 1000) * SR);
    const trimLen = Math.max(1, Math.round(((b - a) / 1000) * SR));
    const out = ctx.createBuffer(2, trimLen, SR);
    for (let ch = 0; ch < 2; ch++) {
      const s = stretched[ch];
      const slice = s.subarray(Math.min(trimStart, s.length), Math.min(trimStart + trimLen, s.length));
      if (slice.length) out.getChannelData(ch).set(slice); // short by a rounding sample at most: rest stays zero
    }
    const node = ctx.createBufferSource();
    node.buffer = out; node.connect(g);
    node.start((a - w0) / 1000);
    return true;
  }

  close() { this.mic?.close(); this.sys?.close(); for (const v of this.voices.values()) v.close(); for (const v of this.clipAudio.values()) v.close(); }
}

/**
 * Decode one or more sources to 16 kHz mono (source timeline), streaming chunk by chunk.
 * Used for whisper WAV files and the speech envelope.
 */
export async function decodeMono16k(paths: string[], onChunk: (samples: Float32Array) => Promise<void> | void, onProgress?: (p: number) => void) {
  const srcs = (await Promise.all(paths.map((p) => new AudioSource(p).open().catch(() => null)))).filter(Boolean) as AudioSource[];
  if (!srcs.length) throw new Error('No audio to analyse');
  const dur = Math.max(...srcs.map((s) => s.durationSec));
  const CH = 15; // seconds per chunk
  for (let a = 0; a < dur; a += CH) {
    const b = Math.min(dur, a + CH);
    const len = Math.max(1, Math.round((b - a) * 16000));
    const ctx = new OfflineAudioContext(1, len, 16000);
    for (const s of srcs) for await (const { buffer, t } of s.range(a, b)) {
      let when = t - a, off = 0; if (when < 0) { off = -when; when = 0; }
      if (off >= buffer.duration) continue;
      const n = ctx.createBufferSource(); n.buffer = buffer; n.connect(ctx.destination); n.start(when, off, Math.min(buffer.duration - off, b - a - when));
    }
    const r = await ctx.startRendering();
    await onChunk(r.getChannelData(0));
    onProgress?.(b / dur);
  }
  srcs.forEach((s) => s.close());
}

/** Write a 16 kHz mono 16-bit WAV of the given sources (streamed to disk). */
export async function writeWav16k(paths: string[], outPath: string, onProgress?: (p: number) => void) {
  const id = await api.outOpen(outPath);
  let pos = 44, frames = 0;
  await decodeMono16k(paths, async (s) => {
    const buf = new Int16Array(s.length);
    for (let i = 0; i < s.length; i++) buf[i] = Math.max(-1, Math.min(1, s[i])) * 32767;
    await api.outWrite(id, pos, new Uint8Array(buf.buffer));
    pos += buf.byteLength; frames += s.length;
  }, onProgress);
  const h = new DataView(new ArrayBuffer(44));
  const str = (o: number, t: string) => { for (let i = 0; i < t.length; i++) h.setUint8(o + i, t.charCodeAt(i)); };
  str(0, 'RIFF'); h.setUint32(4, 36 + frames * 2, true); str(8, 'WAVE'); str(12, 'fmt ');
  h.setUint32(16, 16, true); h.setUint16(20, 1, true); h.setUint16(22, 1, true); h.setUint32(24, 16000, true);
  h.setUint32(28, 32000, true); h.setUint16(32, 2, true); h.setUint16(34, 16, true); str(36, 'data'); h.setUint32(40, frames * 2, true);
  await api.outWrite(id, 0, new Uint8Array(h.buffer));
  await api.outClose(id);
  return { path: outPath, durationMs: (frames / 16000) * 1000 };
}

/** RMS envelope (20 ms hops) on the source timeline — for silence cutting. */
export async function speechEnvelope(paths: string[], onProgress?: (p: number) => void): Promise<Envelope> {
  const parts: Float32Array[] = [];
  await decodeMono16k(paths, (s) => { parts.push(envelopeFromSamples(s, 16000, 20).rms); }, onProgress);
  const total = parts.reduce((n, p) => n + p.length, 0);
  const rms = new Float32Array(total); let o = 0;
  for (const p of parts) { rms.set(p, o); o += p.length; }
  return { hopMs: 20, rms };
}
