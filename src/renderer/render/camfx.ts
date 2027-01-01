// Webcam background blur / removal with MediaPipe selfie segmentation (bundled offline: wasm + model).
import { FilesetResolver, ImageSegmenter } from '@mediapipe/tasks-vision';
import type { CamFx } from '../../core/types';
import { makeKey, keyImage } from '../../core/chroma';

let segPromise: Promise<ImageSegmenter> | null = null;
// MediaPipe needs strictly increasing timestamps per segmenter; it is shared, so keep one global clock.
let globalTs = 0;
export function getSegmenter() {
  if (!segPromise) {
    segPromise = (async () => {
      const fileset = await FilesetResolver.forVisionTasks(new URL('./mediapipe', location.href).href.replace(/\/$/, ''));
      return ImageSegmenter.createFromOptions(fileset, {
        baseOptions: { modelAssetPath: new URL('./models/selfie_segmenter.tflite', location.href).href, delegate: 'CPU' },
        runningMode: 'VIDEO', outputConfidenceMasks: true, outputCategoryMask: false,
      });
    })();
    segPromise.catch(() => { segPromise = null; });
  }
  return segPromise;
}

type C2D = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

/** Applies CamFx to webcam frames. One instance per pipeline (preview / export) since timestamps must increase. */
export class CamFxProcessor {
  private seg: ImageSegmenter | null = null;
  private out = new OffscreenCanvas(2, 2);
  private maskC = new OffscreenCanvas(2, 2);
  private personC = new OffscreenCanvas(2, 2);
  private lastTs = -1;
  ready = false;
  failed: string | null = null;
  async init() {
    try { this.seg = await getSegmenter(); this.ready = true; } catch (e: any) { this.failed = String(e?.message || e); }
    return this;
  }
  /** Returns a processed canvas (same size as the source) or the source itself when fx is off / unavailable. */
  process(src: CanvasImageSource, w: number, h: number, fx: CamFx | undefined, tsMs: number): CanvasImageSource {
    if (fx?.mode === 'chroma' && w && h) return this.chroma(src, w, h, fx);
    if (!fx || fx.mode === 'none' || !this.seg || !w || !h) return src;
    void tsMs;
    globalTs += 33;
    const ts = globalTs;
    this.lastTs = ts;
    let res;
    try { res = this.seg.segmentForVideo(src as any, ts); } catch (e) { return src; }
    const mask = res.confidenceMasks?.[0];
    if (!mask) { res.close?.(); return src; }
    const mw = mask.width, mh = mask.height;
    const data = mask.getAsFloat32Array();
    if (this.maskC.width !== mw || this.maskC.height !== mh) { this.maskC.width = mw; this.maskC.height = mh; }
    const mctx = this.maskC.getContext('2d')!;
    const img = mctx.createImageData(mw, mh);
    for (let i = 0; i < data.length; i++) { const a = Math.max(0, Math.min(1, (data[i] - 0.35) / 0.4)); img.data[i * 4 + 3] = a * 255; }
    mctx.putImageData(img, 0, 0);
    res.close?.();
    for (const c of [this.out, this.personC]) if (c.width !== w || c.height !== h) { c.width = w; c.height = h; }
    // person layer = frame masked by (slightly feathered) mask
    const p = this.personC.getContext('2d') as C2D;
    p.globalCompositeOperation = 'source-over'; p.clearRect(0, 0, w, h);
    p.drawImage(src, 0, 0, w, h);
    p.globalCompositeOperation = 'destination-in';
    p.filter = 'blur(2px)'; p.drawImage(this.maskC, 0, 0, w, h); p.filter = 'none';
    p.globalCompositeOperation = 'source-over';
    const o = this.out.getContext('2d') as C2D;
    if (fx.mode === 'blur') { o.filter = `blur(${Math.max(2, fx.blur)}px)`; o.drawImage(src, -fx.blur, -fx.blur, w + fx.blur * 2, h + fx.blur * 2); o.filter = 'none'; }
    else { o.fillStyle = fx.color || '#1e1b4b'; o.fillRect(0, 0, w, h); }
    o.drawImage(this.personC, 0, 0);
    return this.out;
  }

  /** v1.3 green-screen key (CPU, at most 640 px wide so it stays real-time), optional colour / blur backdrop. */
  private keyC = new OffscreenCanvas(2, 2);
  private chroma(src: CanvasImageSource, w: number, h: number, fx: CamFx): CanvasImageSource {
    const sc = Math.min(1, 640 / w);
    const kw = Math.max(2, Math.round(w * sc)), kh = Math.max(2, Math.round(h * sc));
    if (this.keyC.width !== kw || this.keyC.height !== kh) { this.keyC.width = kw; this.keyC.height = kh; }
    const k = this.keyC.getContext('2d', { willReadFrequently: true }) as OffscreenCanvasRenderingContext2D;
    k.clearRect(0, 0, kw, kh);
    k.drawImage(src, 0, 0, kw, kh);
    const img = k.getImageData(0, 0, kw, kh);
    keyImage(img.data, makeKey(fx.keyColor || '#00b140', fx.tolerance ?? 0.32, fx.softness ?? 0.12, fx.spill ?? 0.5));
    k.putImageData(img, 0, 0);
    if (this.out.width !== w || this.out.height !== h) { this.out.width = w; this.out.height = h; }
    const o = this.out.getContext('2d') as C2D;
    o.clearRect(0, 0, w, h);
    const bg = fx.chromaBg ?? 'transparent';
    if (bg === 'color') { o.fillStyle = fx.color || '#1e1b4b'; o.fillRect(0, 0, w, h); }
    else if (bg === 'blur') { o.filter = `blur(${Math.max(4, fx.blur)}px)`; o.drawImage(src, 0, 0, w, h); o.filter = 'none'; }
    o.drawImage(this.keyC, 0, 0, w, h);
    return this.out;
  }
}
