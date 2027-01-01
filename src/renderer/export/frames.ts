import { Input, ALL_FORMATS, UrlSource, CanvasSink } from 'mediabunny';
import { mediaUrl } from '../api';

/** Supplies decoded frames for a monotonically non-decreasing list of source times (ms). */
export interface FrameProvider {
  width: number;
  height: number;
  next(): Promise<CanvasImageSource | null>;
  dispose(): void;
}

/** Fast path: demux + WebCodecs decode with mediabunny. */
export async function mediabunnyFrames(path: string, timesMs: number[]): Promise<FrameProvider> {
  const input = new Input({ source: new UrlSource(mediaUrl(path)), formats: ALL_FORMATS });
  const track = await input.getPrimaryVideoTrack();
  if (!track) throw new Error('no video track');
  if (!(await track.canDecode())) throw new Error('cannot decode ' + track.codec);
  const first = await track.getFirstTimestamp().catch(() => 0);
  const sink = new CanvasSink(track, { poolSize: 3 });
  const gen = sink.canvasesAtTimestamps(timesMs.map((t) => first + t / 1000));
  let last: CanvasImageSource | null = null;
  return {
    width: track.displayWidth,
    height: track.displayHeight,
    async next() {
      const r = await gen.next();
      if (r.done) return last;
      if (r.value) last = r.value.canvas as CanvasImageSource;
      return last;
    },
    dispose() { gen.return?.(undefined); input.dispose?.(); },
  };
}

/** Slow but universal fallback: seek a <video> element frame by frame. */
export async function elementFrames(path: string, timesMs: number[]): Promise<FrameProvider> {
  const v = document.createElement('video');
  v.muted = true; v.preload = 'auto'; v.crossOrigin = 'anonymous'; v.src = mediaUrl(path);
  await new Promise<void>((res, rej) => { v.onloadeddata = () => res(); v.onerror = () => rej(new Error('video load failed')); });
  let i = 0;
  return {
    width: v.videoWidth, height: v.videoHeight,
    async next() {
      const t = timesMs[Math.min(i++, timesMs.length - 1)] / 1000;
      if (Math.abs(v.currentTime - t) > 0.001) {
        await new Promise<void>((res) => { const done = () => { v.removeEventListener('seeked', done); res(); }; v.addEventListener('seeked', done); v.currentTime = t; setTimeout(done, 2000); });
      }
      return v;
    },
    dispose() { v.src = ''; },
  };
}

export async function openFrames(path: string, timesMs: number[]): Promise<FrameProvider & { kind: string }> {
  try { return Object.assign(await mediabunnyFrames(path, timesMs), { kind: 'webcodecs' }); }
  catch (e) { console.warn('falling back to element frames', e); return Object.assign(await elementFrames(path, timesMs), { kind: 'element' }); }
}
