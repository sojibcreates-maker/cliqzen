// Frame compositor: background -> framed, zoomed recording -> cursor & clicks -> annotations -> webcam.
// Used for both the live preview and the exporter, so what you see is what you export.
import type { Annotation, ClickEvent, EditState } from '../../core/types';
import { contentRect, refScale, type Rect } from '../../core/layout';
import { evaluateZoom, viewport, type ZoomState } from '../../core/zoom';
import { trackAt, activeClicks, pressAmount, type SmoothTrack } from '../../core/cursor';
import { gradientById, gradientLine } from '../../core/gradients';
import { drawCursor, drawClickEffect } from './cursorArt';
import type { BrandSettings, Caption, CaptionStyle, OverlayClip, TitleCard } from '../../core/types';
import { captionAt } from '../../core/captions';
import { reframeViewport } from '../../core/reframe';
import { camGeomAt, avoidCursorCenter, type CamGeom } from '../../core/camlayout';
import { spotlightAt, spotlightRadiusPx, tiltFor, perspectiveStrip, cursorHiddenAt, cursorStyleAt, comboAt, transitionAt, transitionParams, deviceLayout, type DeviceLayout, type KeyCombo } from '../../core/effects';
import { trackBoxAt } from '../../core/redact';
import { drawSpotlight, drawKeystrokes, drawDeviceBack, drawDeviceFront, drawKineticCaption } from './fx';
import { drawTemplates } from './templates';
import { bgById, animBucket } from '../../core/backgrounds';
import { drawPresetBg, drawCustomBg, drawVideoBlurBg } from './backgrounds';
import { cursorDef, resolveState, idleAlpha, trailOffsets } from '../../core/cursors';
import { drawCursor14, drawClick14, drawBurst, drawCursorImage } from './cursorArt14';
import { applyPostFx } from './fx14';
import { splitBoxes, followCrop, coverCrop } from '../../core/vertical';
import { applyTracks } from '../../core/timeline14';
import type { CursorSample } from '../../core/types';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;

export interface RenderInput {
  ctx: Ctx;
  width: number;
  height: number;
  edit: EditState;
  videoW: number;
  videoH: number;
  frame: CanvasImageSource | null;
  webcam: CanvasImageSource | null;
  webcamW: number;
  webcamH: number;
  tSrc: number;
  track: SmoothTrack | null;
  clicks: ClickEvent[];
  cursorMapped: boolean;
  bgImage: CanvasImageSource | null;
  bgImageSize?: { w: number; h: number };
  /** Hide annotation with this id (being edited) – optional. */
  hideAnnotation?: string | null;
  /** Shorts mode: fill the canvas with a crop that follows the zoom focus / cursor. */
  reframe?: boolean;
  /** Second-track media visible now (already decoded frames). */
  overlays?: Array<{ clip: OverlayClip; source: CanvasImageSource; w: number; h: number }>;
  logo?: CanvasImageSource | null;
  logoSize?: { w: number; h: number };
  /** v1.3: main-output time (for clip transitions). */
  tMain?: number;
  /** v1.3: precomputed keystroke combos (keystroke overlay). */
  keyCombos?: KeyCombo[];
  /** v1.4: raw cursor samples (idle auto-hide), the user's custom cursor image, recorded cursor types. */
  cursorSamples?: CursorSample[];
  cursorImage?: (CanvasImageSource & { width: number; height: number }) | null;
  cursorTypes?: Array<{ t: number; type: string }>;
}

export interface RenderResult { zoom: ZoomState; rect: Rect; vp?: VP }

function makeCanvas(w: number, h: number): AnyCanvas {
  if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h);
  const c = document.createElement('canvas'); c.width = w; c.height = h; return c;
}

export function roundRectPath(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  const rr = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  ctx.moveTo(x + rr, y);
  ctx.arcTo(x + w, y, x + w, y + h, rr);
  ctx.arcTo(x + w, y + h, x, y + h, rr);
  ctx.arcTo(x, y + h, x, y, rr);
  ctx.arcTo(x, y, x + w, y, rr);
  ctx.closePath();
}

// ---- cached base layer (background + shadow), rebuilt only when look/size changes ----
const baseCache = new WeakMap<Ctx, { key: string; canvas: AnyCanvas }>();

function baseKey(inp: RenderInput, rect: Rect, radius: number, shadow: boolean) {
  const l = inp.edit.look;
  const anim = l.background.type === 'preset' && bgById(l.background.presetId)?.animated ? animBucket(inp.tSrc) : 0;
  return JSON.stringify([inp.width, inp.height, l.background, l.shadow, !!inp.bgImage, shadow, Math.round(rect.x), Math.round(rect.y), Math.round(rect.w), Math.round(rect.h), Math.round(radius), anim, noBgFlag]);
}

let noBgFlag = false;
function drawBackground(ctx: Ctx, w: number, h: number, inp: RenderInput) {
  const bg = inp.edit.look.background;
  if (noBgFlag) return;
  if (bg.type === 'preset') { const d = bgById(bg.presetId); if (d) { drawPresetBg(ctx, w, h, d, inp.tSrc); return; } }
  if (bg.type === 'custom') { drawCustomBg(ctx, w, h, bg.stops ?? ['#5b4bd6', '#ff8a3d'], bg.angle ?? 135, !!bg.radial); return; }
  if (bg.type === 'image' && inp.bgImage) {
    const iw = inp.bgImageSize?.w ?? (inp.bgImage as any).width ?? w;
    const ih = inp.bgImageSize?.h ?? (inp.bgImage as any).height ?? h;
    const s = Math.max(w / iw, h / ih);
    ctx.drawImage(inp.bgImage, (w - iw * s) / 2, (h - ih * s) / 2, iw * s, ih * s);
    return;
  }
  if (bg.type === 'solid') { ctx.fillStyle = bg.color; ctx.fillRect(0, 0, w, h); return; }
  const g = gradientById(bg.gradientId);
  const l = gradientLine(g.angle, w, h);
  const grad = ctx.createLinearGradient(l.x0, l.y0, l.x1, l.y1);
  g.stops.forEach((c, i) => grad.addColorStop(i / Math.max(1, g.stops.length - 1), c));
  ctx.fillStyle = grad;
  ctx.fillRect(0, 0, w, h);
  // soft light blob for depth
  const rg = ctx.createRadialGradient(w * 0.2, h * 0.1, 0, w * 0.2, h * 0.1, Math.max(w, h) * 0.7);
  rg.addColorStop(0, 'rgba(255,255,255,0.18)');
  rg.addColorStop(1, 'rgba(255,255,255,0)');
  ctx.fillStyle = rg;
  ctx.fillRect(0, 0, w, h);
}

function getBase(inp: RenderInput, rect: Rect, radius: number, withShadow = true, noBg = false): AnyCanvas {
  noBgFlag = noBg;
  const key = baseKey(inp, rect, radius, withShadow);
  const hit = baseCache.get(inp.ctx);
  if (hit && hit.key === key) return hit.canvas;
  const c = hit && hit.canvas.width === inp.width && hit.canvas.height === inp.height ? hit.canvas : makeCanvas(inp.width, inp.height);
  const bctx = c.getContext('2d') as Ctx;
  bctx.clearRect(0, 0, inp.width, inp.height);
  drawBackground(bctx, inp.width, inp.height, inp);
  const sh = inp.edit.look.shadow;
  if (sh > 0 && withShadow) {
    const k = refScale(inp.width, inp.height);
    bctx.save();
    bctx.shadowColor = `rgba(8,6,30,${0.25 + sh * 0.4})`;
    bctx.shadowBlur = 60 * sh * k;
    bctx.shadowOffsetY = 18 * sh * k;
    roundRectPath(bctx, rect.x, rect.y, rect.w, rect.h, radius);
    bctx.fillStyle = '#000';
    bctx.fill();
    bctx.restore();
  }
  baseCache.set(inp.ctx, { key, canvas: c });
  return c;
}

const scratchCache = new WeakMap<Ctx, AnyCanvas>();
function getScratch(owner: Ctx, w: number, h: number) {
  let scratch = scratchCache.get(owner);
  if (!scratch) { scratch = makeCanvas(Math.max(1, w), Math.max(1, h)); scratchCache.set(owner, scratch); }
  if (scratch.width < w || scratch.height < h) { scratch.width = Math.max(scratch.width, w); scratch.height = Math.max(scratch.height, h); }
  return scratch;
}

/** Map a normalized video point to canvas coordinates for a given zoom & content rect. */
export interface VP { x: number; y: number; w: number; h: number }
export function videoToCanvas(z: ZoomState, rect: Rect, x: number, y: number, vp?: VP) {
  const v = vp ?? viewport(z);
  return { x: rect.x + ((x - v.x) / v.w) * rect.w, y: rect.y + ((y - v.y) / v.h) * rect.h };
}
export function canvasToVideo(z: ZoomState, rect: Rect, cx: number, cy: number, vp?: VP) {
  const v = vp ?? viewport(z);
  return { x: v.x + ((cx - rect.x) / rect.w) * v.w, y: v.y + ((cy - rect.y) / rect.h) * v.h };
}

export function computeLayout(width: number, height: number, edit: EditState, videoW: number, videoH: number) {
  return contentRect(width, height, videoW || 16, videoH || 9, edit.look.padding);
}

export function renderFrame(inp0: RenderInput): RenderResult {
  const inp = inp0.edit.tracks ? { ...inp0, edit: applyTracks(inp0.edit) } : inp0;
  const tr = inp.tMain != null ? transitionAt(inp.edit.transitions, inp.edit.segments, inp.tMain) : null;
  if (!tr) return renderFrameCore(inp);
  // clip transition: render the frame into a layer, then composite it with the transition's transform
  const { ctx, width: W, height: H } = inp;
  const layer = getLayer(ctx, 'tr', W, H);
  const lctx = layer.getContext('2d') as Ctx;
  lctx.clearRect(0, 0, W, H);
  const res = renderFrameCore({ ...inp, ctx: lctx });
  const p = transitionParams(tr.tr.kind, tr.p);
  ctx.save();
  if (tr.tr.kind === 'fade' || tr.tr.kind === 'dipWhite') { ctx.fillStyle = p.color; ctx.fillRect(0, 0, W, H); }
  else {
    // moving transitions: a blurred, dimmed copy of the frame fills what the moving frame uncovers
    ctx.filter = `blur(${Math.round(28 * refScale(W, H))}px) brightness(0.55)`;
    ctx.drawImage(layer, -W * 0.05, -H * 0.05, W * 1.1, H * 1.1);
    ctx.filter = 'none';
  }
  ctx.globalAlpha = Math.max(0, Math.min(1, p.alpha));
  if (p.blur > 0.3) ctx.filter = `blur(${(p.blur * refScale(W, H)).toFixed(1)}px)`;
  if (p.wipe < 1) { ctx.beginPath(); ctx.rect(0, 0, W * p.wipe, H); ctx.clip(); }
  const q = p as any;
  if (q.wipeY != null && q.wipeY < 1) { ctx.beginPath(); ctx.rect(0, 0, W, H * q.wipeY); ctx.clip(); }
  if (q.diag != null && q.diag < 1) { ctx.beginPath(); const d = (W + H) * q.diag; ctx.moveTo(0, 0); ctx.lineTo(d, 0); ctx.lineTo(0, d); ctx.closePath(); ctx.clip(); }
  if (q.circle != null && q.circle >= 0 && q.circle < 1) { ctx.fillStyle = q.color; ctx.fillRect(0, 0, W, H); ctx.beginPath(); ctx.arc(W / 2, H / 2, Math.hypot(W, H) / 2 * q.circle, 0, Math.PI * 2); ctx.clip(); }
  if (q.blinds > 0 && q.blinds < 1) { ctx.beginPath(); const n = 10, bh = H / n; for (let i = 0; i < n; i++) ctx.rect(0, i * bh, W, bh * q.blinds); ctx.clip(); }
  ctx.translate(W / 2 + p.dx * W, H / 2 + p.dy * H);
  if (p.rot) ctx.rotate((p.rot * Math.PI) / 180);
  ctx.scale(p.scale, p.scale);
  if (q.pixel > 0.02) {
    const f = Math.max(4, Math.round(4 + 60 * q.pixel)); const sw = Math.max(2, Math.round(W / f)), sh = Math.max(2, Math.round(H / f));
    const small = getLayer(ctx, 'trpix', sw, sh); const g = small.getContext('2d') as Ctx; g.drawImage(layer, 0, 0, sw, sh);
    ctx.imageSmoothingEnabled = false; ctx.drawImage(small, -W / 2, -H / 2, W, H); ctx.imageSmoothingEnabled = true;
  } else ctx.drawImage(layer, -W / 2, -H / 2, W, H);
  ctx.restore();
  if (q.rgb > 0.5) applyPostFx(ctx, W, H, [{ id: 'tr', effectId: 'rgb-split', start: 0, end: 1e12, intensity: Math.min(1, q.rgb / 40) }], 5e11, (n, w, h) => getLayer(ctx, n, w, h), null);
  if (q.flash > 0.01) { ctx.save(); ctx.globalAlpha = q.flash; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H); ctx.restore(); }
  return res;
}

const layerCache = new WeakMap<Ctx, Map<string, AnyCanvas>>();
function getLayer(owner: Ctx, name: string, w: number, h: number): AnyCanvas {
  let m = layerCache.get(owner); if (!m) { m = new Map(); layerCache.set(owner, m); }
  let c = m.get(name);
  if (!c || c.width !== w || c.height !== h) { c = makeCanvas(w, h); m.set(name, c); }
  return c;
}

function renderFrameCore(inp: RenderInput): RenderResult {
  const { ctx, width, height, edit } = inp;
  const k = refScale(width, height);
  const fx = edit.effects;
  const cursorAt = inp.track ? (t: number) => trackAt(inp.track!, t) : undefined;
  const zoom = evaluateZoom(edit.zooms, inp.tSrc, cursorAt);
  const hasCam = !!inp.webcam && inp.webcamW > 0;
  const wc = edit.webcam;
  const aspect = width / height;
  const chroma = edit.camFx?.mode === 'chroma';
  const chromaClear = chroma && (edit.camFx?.chromaBg ?? 'transparent') === 'transparent';
  const vert = edit.vertical?.enabled ? edit.vertical : null;
  const splitMode = vert?.mode === 'split' && hasCam && !inp.reframe;
  const followMode = !!inp.reframe || vert?.mode === 'follow' || (vert?.mode === 'split' && !hasCam);
  // ---- camera layout (v1.3): where the screen and the webcam go, animated between layout blocks ----
  let geom: CamGeom | null = null;
  if (hasCam && !splitMode) {
    const shrink = wc.shrinkOnZoom ? 1 - 0.35 * zoom.amount : 1;
    const wcEff = { ...wc, size: wc.size * shrink };
    let center: { x: number; y: number } | undefined;
    if (fx?.camAvoidCursor && inp.track && inp.cursorMapped && !inp.reframe) {
      const base = computeLayout(width, height, edit, inp.videoW, inp.videoH);
      center = avoidCursorCenter(wcEff, aspect, inp.tSrc, (t) => {
        const p = trackAt(inp.track!, t); if (!p) return null;
        const vv = viewport(evaluateZoom(edit.zooms, t, cursorAt));
        return { x: (base.x + ((p.x - vv.x) / vv.w) * base.w) / width, y: (base.y + ((p.y - vv.y) / vv.h) * base.h) / height };
      });
    }
    geom = camGeomAt(edit.camLayouts, wcEff, aspect, inp.tSrc, center, chromaClear);
  }
  let rect: Rect, radius: number, v: VP;
  let dev: DeviceLayout | null = null;
  let splitCamBox: { x: number; y: number; w: number; h: number } | null = null;
  if (followMode) {
    rect = { x: 0, y: 0, w: width, h: height }; radius = 0;
    const zf = vert ? { ...zoom, scale: zoom.scale * Math.max(1, vert.zoom) } : zoom;
    v = reframeViewport((inp.videoW || 16) / (inp.videoH || 9), width / height, zf, cursorAt ? cursorAt(inp.tSrc) : null);
  } else if (splitMode) {
    const b = splitBoxes(vert!.split);
    rect = { x: 0, y: 0, w: width, h: b.screen.h * height }; radius = 0;
    const foc = zoom.amount > 0.05 ? { x: zoom.cx, y: zoom.cy } : (cursorAt ? cursorAt(inp.tSrc) : null);
    v = followCrop((inp.videoW || 16) / (inp.videoH || 9), rect.w / rect.h, foc, zoom.scale * Math.max(1, vert!.zoom));
    splitCamBox = { x: 0, y: rect.h, w: width, h: height - rect.h };
  } else {
    const sb = geom?.screen ?? { x: 0, y: 0, w: 1, h: 1 };
    const aw = sb.w * width, ah = sb.h * height;
    const r0 = contentRect(aw, ah, inp.videoW || 16, inp.videoH || 9, edit.look.padding);
    rect = { x: r0.x + sb.x * width, y: r0.y + sb.y * height, w: r0.w, h: r0.h };
    radius = edit.look.radius * k;
    if (fx && fx.device !== 'none') {
      dev = deviceLayout(fx.device, rect, (inp.videoW || 16) / (inp.videoH || 9));
      if (dev) { rect = dev.screen; radius = dev.screenR; }
    }
    v = viewport(zoom);
  }
  const V2C = (x: number, y: number) => videoToCanvas(zoom, rect, x, y, v);
  const screenAlpha = geom ? geom.screenAlpha : 1;

  ctx.save();
  ctx.imageSmoothingEnabled = true;
  ctx.imageSmoothingQuality = 'high';
  const videoBg = edit.look.background.type === 'video' || vert?.mode === 'blur';
  if (videoBg && !followMode) drawVideoBlurBg(ctx, width, height, inp.frame, inp.videoW, inp.videoH, edit.look.background.blur ?? 0.5);
  if (!followMode && !splitMode) ctx.drawImage(getBase(inp, rect, radius, !dev && screenAlpha > 0.02, videoBg), 0, 0);

  // ---- the card: device bezel, recording (zoomed crop), blurs, cursor + clicks ----
  const cur = edit.cursor;
  const drawCard = (c: Ctx) => {
    if (dev) drawDeviceBack(c, fx!.device, dev, fx!.deviceColor, k);
    c.save();
    roundRectPath(c, rect.x, rect.y, rect.w, rect.h, radius);
    c.clip();
    c.fillStyle = '#0b0b16';
    c.fillRect(rect.x, rect.y, rect.w, rect.h);
    if (inp.frame && inp.videoW > 0) c.drawImage(inp.frame, v.x * inp.videoW, v.y * inp.videoH, v.w * inp.videoW, v.h * inp.videoH, rect.x, rect.y, rect.w, rect.h);
    for (const a of edit.annotations) {
      if (a.kind !== 'blur' || inp.tSrc < a.start || inp.tSrc > a.end || a.id === inp.hideAnnotation) continue;
      drawBlur(c, inp, a, zoom, rect, v);
    }
    if (cur.show && inp.cursorMapped && inp.track && inp.track.xs.length && !cursorHiddenAt(edit.cursorRanges, inp.tSrc)) {
      const style = cursorStyleAt(edit.cursorRanges, inp.tSrc, cur.style);
      const gdef = cursorDef(style);
      const idleA = cur.idleHide && inp.cursorSamples ? idleAlpha(inp.cursorSamples, inp.tSrc, cur.idleMs ?? 1500) : 1;
      // a real cursor is ~22px on a ~1600px-wide desktop; it grows with the zoom like the content does
      const size = 22 * cur.size * (rect.w / (1600 * v.w));
      if (cur.clickEffect !== 'none' && cur.clickStyle !== 'none') {
        for (const ac of activeClicks(inp.clicks, inp.tSrc)) {
          const p = V2C(ac.click.x, ac.click.y);
          if (cur.clickStyle && cur.clickStyle !== 'ripple') drawClick14(c, cur.clickStyle, p.x, p.y, size * 1.25 * cur.clickSize, cur.clickColor, ac.progress);
          else drawClickEffect(c, cur.clickEffect, p.x, p.y, size * 1.25 * cur.clickSize, cur.clickColor, ac.progress);
        }
      }
      if (cur.burst && cur.burst !== 'none') {
        for (const cl of inp.clicks) { const age = inp.tSrc - cl.t; if (age >= 0 && age < 1600) { const p = V2C(cl.x, cl.y); drawBurst(c, cur.burst, p.x, p.y, size * 2.2, age, Math.round(cl.t) % 7919); } }
      }
      const p = trackAt(inp.track, inp.tSrc)!;
      const press = pressAmount(inp.clicks, inp.tSrc);
      if (cur.motionBlur > 0) {
        const ghosts = 4;
        for (let i = ghosts; i >= 1; i--) {
          const q = trackAt(inp.track, inp.tSrc - i * 9)!;
          const a = V2C(q.x, q.y), b = V2C(p.x, p.y);
          if (Math.hypot(a.x - b.x, a.y - b.y) < size * 0.15) continue;
          if (gdef) drawCursor14(c, gdef, a.x, a.y, size, press, idleA * cur.motionBlur * 0.18 * (1 - i / (ghosts + 1)), cur.color);
          else drawCursor(c, style as any, a.x, a.y, size, press, idleA * cur.motionBlur * 0.18 * (1 - i / (ghosts + 1)));
        }
      }
      const pc = V2C(p.x, p.y);
      const trailS = Math.max(cur.trail ?? 0, gdef?.trail ? 0.6 : 0);
      if (trailS > 0 && idleA > 0.01) {
        const offs = trailOffsets(trailS);
        c.save(); c.lineCap = 'round'; c.strokeStyle = cur.color || gdef?.stroke || '#ffffff';
        let prev = pc;
        offs.forEach((o, i) => { const q2 = trackAt(inp.track!, inp.tSrc - o)!; const a2 = V2C(q2.x, q2.y); c.globalAlpha = idleA * 0.5 * (1 - i / offs.length); c.lineWidth = size * 0.22 * (1 - i / offs.length); c.beginPath(); c.moveTo(prev.x, prev.y); c.lineTo(a2.x, a2.y); c.stroke(); prev = a2; });
        c.restore();
      }
      if (idleA > 0.01) {
        const typeNow = inp.cursorTypes?.length ? [...inp.cursorTypes].reverse().find((x) => x.t <= inp.tSrc)?.type : undefined;
        if (style === 'custom' && inp.cursorImage) drawCursorImage(c, inp.cursorImage, pc.x, pc.y, size, idleA);
        else if (gdef) drawCursor14(c, typeNow ? resolveState(gdef, typeNow === 'hand' ? 'hand' : typeNow === 'text' ? 'text' : 'pointer') : gdef, pc.x, pc.y, size, press, idleA, cur.color);
        else drawCursor(c, style as any, pc.x, pc.y, size, press, idleA);
      }
    }
    c.restore();
    if (dev) drawDeviceFront(c, fx!.device, dev, fx!.deviceColor, k, fx!.browserUrl);
  };
  const tilt = fx?.tilt.enabled && !inp.reframe ? tiltFor(zoom, fx.tilt.strength) : null;
  if (screenAlpha > 0.01) {
    ctx.save();
    ctx.globalAlpha = screenAlpha;
    if (tilt && (Math.abs(tilt.ry) > 0.05 || Math.abs(tilt.rx) > 0.05 || Math.abs(tilt.rz) > 0.05)) {
      const layer = getLayer(ctx, 'tilt', width, height);
      const lc = layer.getContext('2d') as Ctx;
      lc.clearRect(0, 0, width, height);
      lc.imageSmoothingEnabled = true; lc.imageSmoothingQuality = 'high';
      drawCard(lc);
      const bx = dev ? Math.min(dev.outer.x, dev.base?.x ?? Infinity) : rect.x, by = dev ? dev.outer.y : rect.y;
      const bw = dev ? Math.max(dev.outer.w, dev.base?.w ?? 0) : rect.w, bh = dev ? dev.outer.h + (dev.base?.h ?? 0) : rect.h;
      const cx = bx + bw / 2, cy = by + bh / 2, N = 48;
      const yScale = Math.cos((tilt.rx * Math.PI) / 180);
      ctx.translate(cx, cy); ctx.rotate((tilt.rz * Math.PI) / 180); ctx.translate(-cx, -cy);
      for (let i = 0; i < N; i++) {
        const a0 = perspectiveStrip(i / N, tilt.ry), a1 = perspectiveStrip((i + 1) / N, tilt.ry);
        const x0 = cx + a0.x * bw, x1 = cx + a1.x * bw;
        const sc = (a0.scale + a1.scale) / 2;
        const dh = bh * sc * yScale;
        ctx.drawImage(layer, bx + (i / N) * bw, by, bw / N, bh, x0, cy - dh / 2, Math.max(0.5, x1 - x0 + 0.7), dh);
      }
    } else drawCard(ctx);
    ctx.restore();
  }

  // ---- spotlight: dim everything but a soft circle around the cursor ----
  const spot = spotlightAt(edit.spotlights, inp.tSrc);
  if (spot) {
    const p = inp.track ? trackAt(inp.track, inp.tSrc) : null;
    const pc = p && inp.cursorMapped ? V2C(p.x, p.y) : { x: rect.x + rect.w / 2, y: rect.y + rect.h / 2 };
    drawSpotlight(ctx, width, height, pc.x, pc.y, spotlightRadiusPx(spot.region, width, height), spot.region.dim, spot.region.softness, spot.k);
  }

  // ---- text & arrows (may overflow the card) ----
  for (const a of edit.annotations) {
    if (a.kind === 'blur' || inp.tSrc < a.start || inp.tSrc > a.end || a.id === inp.hideAnnotation) continue;
    const fade = Math.min(1, (inp.tSrc - a.start) / 180, (a.end - inp.tSrc) / 180);
    ctx.save();
    ctx.globalAlpha = Math.max(0, fade);
    if (a.kind === 'text') drawText(ctx, a, width, height, k);
    else drawArrow(ctx, a, zoom, rect, k, v);
    ctx.restore();
  }

  // ---- second track (picture-in-picture / full-frame inserts) ----
  for (const o of inp.overlays ?? []) drawOverlay(ctx, o, width, height, k);

  // ---- webcam (bubble / side panel / full frame, from the camera layout) ----
  if (geom && geom.cam.alpha > 0.01 && inp.webcam) {
    const g = geom.cam;
    const x = g.x * width, y = g.y * height, w = g.w * width, h = g.h * height;
    const r = g.r * Math.min(w, h);
    const framed = !chromaClear && g.w < 0.98;
    ctx.save();
    ctx.globalAlpha = g.alpha;
    if (framed) {
      ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowBlur = 24 * k; ctx.shadowOffsetY = 8 * k;
      roundRectPath(ctx, x, y, w, h, r); ctx.fillStyle = '#111'; ctx.fill();
      ctx.shadowColor = 'transparent';
    }
    if (!chromaClear || g.w < 0.98) { roundRectPath(ctx, x, y, w, h, r); ctx.clip(); }
    const s = chromaClear && g.w >= 0.98 ? Math.min(w / inp.webcamW, h / inp.webcamH) : Math.max(w / inp.webcamW, h / inp.webcamH);
    const dw = inp.webcamW * s, dh = inp.webcamH * s;
    const cx = x + w / 2, cy = y + h / 2;
    if (wc.mirror) { ctx.translate(cx, 0); ctx.scale(-1, 1); ctx.translate(-cx, 0); }
    // keyed camera over the full frame stands on the bottom edge
    const dy = chromaClear && g.w >= 0.98 ? height - dh : cy - dh / 2;
    ctx.drawImage(inp.webcam, cx - dw / 2, dy, dw, dh);
    ctx.restore();
    if (framed) {
      ctx.save(); ctx.globalAlpha = g.alpha;
      roundRectPath(ctx, x, y, w, h, r);
      ctx.lineWidth = 3 * k; ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.stroke();
      ctx.restore();
    }
  }

  // ---- logo watermark ----
  const br = edit.brand;
  if (br && inp.logo && inp.logoSize) {
    const lw = br.logoSize * width, lh = lw * (inp.logoSize.h / Math.max(1, inp.logoSize.w));
    const m = 24 * k;
    const x = br.logoPos.endsWith('l') ? m : width - lw - m;
    const y = br.logoPos.startsWith('t') ? m : height - lh - m;
    ctx.save(); ctx.globalAlpha = br.logoOpacity; ctx.drawImage(inp.logo, x, y, lw, lh); ctx.restore();
  }

  // ---- v1.4 split layout: webcam fills the bottom box ----
  if (splitMode && splitCamBox && inp.webcam && inp.webcamW > 0) {
    const b = splitCamBox; const cc = coverCrop(inp.webcamW, inp.webcamH, b.w, b.h);
    ctx.save(); ctx.beginPath(); ctx.rect(b.x, b.y, b.w, b.h); ctx.clip();
    if (wc.mirror) { ctx.translate(b.x + b.w / 2, 0); ctx.scale(-1, 1); ctx.translate(-(b.x + b.w / 2), 0); }
    ctx.drawImage(inp.webcam, cc.x, cc.y, cc.w, cc.h, b.x, b.y, b.w, b.h); ctx.restore();
    ctx.fillStyle = 'rgba(255,255,255,0.9)'; ctx.fillRect(0, b.y - 2 * k, width, 4 * k);
  }
  // ---- v1.4 timed effects on the composed picture ----
  if (edit.fx?.length) {
    const p = inp.track && inp.cursorMapped ? trackAt(inp.track, inp.tSrc) : null;
    applyPostFx(ctx, width, height, edit.fx, inp.tSrc, (n, w, h) => getLayer(ctx, n, w, h), p ? V2C(p.x, p.y) : null);
  }
  // ---- templates: lower thirds, callouts, title cards ----
  if (edit.templates?.length) drawTemplates(ctx, edit.templates, inp.tSrc, width, height, k);

  // ---- keystroke overlay ----
  if (fx?.keys.show && inp.keyCombos?.length) {
    const kc = comboAt(inp.keyCombos, inp.tSrc);
    if (kc) drawKeystrokes(ctx, kc.combo, kc.k, fx.keys, width, height, k);
  }

  // ---- captions ----
  const cs = edit.captionStyle;
  if (cs?.show) {
    const c = captionAt(edit.captions, inp.tSrc) ?? (cs.kinetic === 'tiktok' || cs.kinetic === 'pop' || cs.kinetic === 'bounce' ? captionAt(edit.captions, inp.tSrc + 60) : null);
    if (c) { if (cs.kinetic && cs.kinetic !== 'none') drawKineticCaption(ctx, c, cs, inp.tSrc, width, height, k); else drawCaption(ctx, c, cs, inp.tSrc, width, height, k); }
  }
  ctx.restore();
  return { zoom, rect, vp: v } as RenderResult;
}

function drawOverlay(ctx: Ctx, o: { clip: OverlayClip; source: CanvasImageSource; w: number; h: number }, width: number, height: number, k: number) {
  const c = o.clip;
  ctx.save();
  ctx.globalAlpha = c.opacity;
  if (c.mode === 'full') {
    const s = Math.max(width / o.w, height / o.h);
    ctx.fillStyle = '#000'; ctx.fillRect(0, 0, width, height);
    ctx.drawImage(o.source, (width - o.w * s) / 2, (height - o.h * s) / 2, o.w * s, o.h * s);
  } else {
    const w = c.w * width, h = w * (o.h / Math.max(1, o.w));
    const x = c.x * width - w / 2, y = c.y * height - h / 2;
    const r = (c.radius ?? 16) * k;
    ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowBlur = 24 * k; ctx.shadowOffsetY = 8 * k;
    roundRectPath(ctx, x, y, w, h, r); ctx.fillStyle = '#000'; ctx.fill();
    ctx.shadowColor = 'transparent'; ctx.clip();
    ctx.drawImage(o.source, x, y, w, h);
  }
  ctx.restore();
}

export function drawCaption(ctx: Ctx, c: Caption, st: CaptionStyle, t: number, width: number, height: number, k: number) {
  const fs = st.fontSize * k;
  ctx.save();
  ctx.font = `700 ${fs}px "${st.font}", "Noto Sans Bengali", "Segoe UI", "Nirmala UI", system-ui, sans-serif`;
  ctx.textBaseline = 'middle';
  const words = c.words?.length ? c.words : [{ start: c.start, end: c.end, text: c.text }];
  const maxW = width * 0.84;
  // wrap words into lines
  const lines: Array<typeof words> = [[]];
  for (const w of words) {
    const line = lines[lines.length - 1];
    const test = [...line, w].map((x) => x.text).join(' ');
    if (line.length && ctx.measureText(test).width > maxW) lines.push([w]); else line.push(w);
  }
  const lh = fs * 1.3, padX = fs * 0.5, padY = fs * 0.3;
  const blockH = lines.length * lh + padY * 2;
  const y0 = st.position === 'top' ? 60 * k : st.position === 'middle' ? (height - blockH) / 2 : height - blockH - 70 * k;
  const space = ctx.measureText(' ').width;
  lines.forEach((line, li) => {
    const text = line.map((x) => x.text).join(' ');
    const tw = ctx.measureText(text).width;
    const x0 = (width - tw) / 2, y = y0 + padY + lh * (li + 0.5);
    ctx.globalAlpha = st.bgOpacity;
    roundRectPath(ctx, x0 - padX, y - lh / 2 - padY * (li === 0 ? 1 : 0) * 0.4, tw + padX * 2, lh + padY * 0.4, fs * 0.3);
    ctx.fillStyle = st.bg; ctx.fill();
    ctx.globalAlpha = 1;
    let x = x0;
    for (const w of line) {
      const active = st.wordHighlight && c.words?.length && t >= w.start && t <= w.end;
      ctx.fillStyle = active ? st.highlight : st.color;
      ctx.fillText(w.text, x, y);
      x += ctx.measureText(w.text).width + space;
    }
  });
  ctx.restore();
}

/** Intro / outro title card. progress 0..1 across the card's duration. */
export function renderTitleCard(ctx: Ctx, width: number, height: number, edit: EditState, card: TitleCard, brand: BrandSettings, progress: number, logo?: CanvasImageSource | null, logoSize?: { w: number; h: number }) {
  const k = refScale(width, height);
  ctx.save();
  const g = ctx.createLinearGradient(0, 0, width, height);
  g.addColorStop(0, brand.primary); g.addColorStop(1, shade(brand.primary, -0.45));
  ctx.fillStyle = g; ctx.fillRect(0, 0, width, height);
  const rg = ctx.createRadialGradient(width * 0.8, height * 0.2, 0, width * 0.8, height * 0.2, Math.max(width, height) * 0.6);
  rg.addColorStop(0, hexA(brand.secondary, 0.35)); rg.addColorStop(1, hexA(brand.secondary, 0));
  ctx.fillStyle = rg; ctx.fillRect(0, 0, width, height);
  const fadeIn = Math.min(1, progress / 0.18), fadeOut = Math.min(1, (1 - progress) / 0.15);
  const a = Math.max(0, Math.min(fadeIn, fadeOut));
  const rise = (1 - fadeIn) * 30 * k;
  ctx.globalAlpha = a;
  ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
  const font = `"${brand.font}", "Noto Sans Bengali", "Segoe UI", "Nirmala UI", system-ui, sans-serif`;
  let ty = height / 2 - 20 * k + rise;
  if (logo && logoSize) {
    const lw = Math.min(width * 0.18, 220 * k), lh = lw * (logoSize.h / Math.max(1, logoSize.w));
    ctx.drawImage(logo, width / 2 - lw / 2, ty - lh - 70 * k, lw, lh);
  }
  ctx.fillStyle = '#ffffff';
  ctx.font = `800 ${Math.round(84 * k)}px ${font}`;
  ctx.fillText(card.title, width / 2, ty, width * 0.9);
  ctx.fillStyle = brand.secondary;
  ctx.fillRect(width / 2 - 60 * k, ty + 62 * k, 120 * k, 6 * k);
  ctx.fillStyle = 'rgba(255,255,255,0.9)';
  ctx.font = `500 ${Math.round(40 * k)}px ${font}`;
  ctx.fillText(card.subtitle, width / 2, ty + 120 * k, width * 0.9);
  ctx.restore();
  void edit;
}

function shade(hex: string, amt: number) {
  const m = /^#?([0-9a-f]{6})/i.exec(hex); if (!m) return hex;
  const n = parseInt(m[1], 16); const f = (c: number) => Math.max(0, Math.min(255, Math.round(c + (amt < 0 ? c * amt : (255 - c) * amt))));
  return `rgb(${f(n >> 16)},${f((n >> 8) & 255)},${f(n & 255)})`;
}
function hexA(hex: string, a: number) {
  const m = /^#?([0-9a-f]{6})/i.exec(hex); if (!m) return `rgba(255,255,255,${a})`;
  const n = parseInt(m[1], 16); return `rgba(${n >> 16},${(n >> 8) & 255},${n & 255},${a})`;
}

function drawBlur(ctx: Ctx, inp: RenderInput, a0: Annotation, zoom: ZoomState, rect: Rect, vp: VP) {
  if (!inp.frame) return;
  let a = a0;
  if (a0.track?.length) { const b = trackBoxAt(a0.track, inp.tSrc); if (b) a = { ...a0, x: b.x, y: b.y, w: b.w, h: b.h }; }
  const p0 = videoToCanvas(zoom, rect, a.x, a.y, vp);
  const p1 = videoToCanvas(zoom, rect, a.x + a.w, a.y + a.h, vp);
  const x = Math.min(p0.x, p1.x), y = Math.min(p0.y, p1.y), w = Math.abs(p1.x - p0.x), h = Math.abs(p1.y - p0.y);
  if (w < 2 || h < 2) return;
  const strength = a.strength ?? 0.6;
  // source rect in video pixels
  const sx = a.x * inp.videoW, sy = a.y * inp.videoH, sw = a.w * inp.videoW, sh = a.h * inp.videoH;
  ctx.save();
  roundRectPath(ctx, x, y, w, h, Math.min(w, h) * 0.08);
  ctx.clip();
  if (a.blurMode === 'pixelate') {
    const block = 4 + strength * 28;
    const tw = Math.max(1, Math.round(w / block)), th = Math.max(1, Math.round(h / block));
    const sc = getScratch(ctx, tw, th);
    const sctx = sc.getContext('2d') as Ctx;
    sctx.imageSmoothingEnabled = true;
    sctx.clearRect(0, 0, tw, th);
    sctx.drawImage(inp.frame, sx, sy, sw, sh, 0, 0, tw, th);
    ctx.imageSmoothingEnabled = false;
    ctx.drawImage(sc, 0, 0, tw, th, x, y, w, h);
  } else {
    const px = (4 + strength * 26) * (w / Math.max(1, sw)) ;
    ctx.filter = `blur(${px.toFixed(1)}px)`;
    const m = px * 2; // overscan to avoid soft edges
    const mxv = (m / w) * sw, myv = (m / h) * sh;
    ctx.drawImage(inp.frame, sx - mxv, sy - myv, sw + 2 * mxv, sh + 2 * myv, x - m, y - m, w + 2 * m, h + 2 * m);
    ctx.filter = 'none';
  }
  ctx.restore();
}

/** Text callouts live in output-canvas space (x,y normalized to the frame), so zooming never pushes them off screen. */
function drawText(ctx: Ctx, a: Annotation, width: number, height: number, k: number) {
  const p = { x: a.x * width, y: a.y * height };
  const fs = (a.fontSize ?? 42) * k;
  ctx.font = `700 ${fs}px "Segoe UI Variable Display", "Noto Sans Bengali", "Segoe UI", "Nirmala UI", system-ui, sans-serif`;
  ctx.textBaseline = 'middle';
  const lines = (a.text || '').split('\n');
  const lw = Math.max(...lines.map((l) => ctx.measureText(l).width), fs);
  const lh = fs * 1.25;
  const padX = fs * 0.55, padY = fs * 0.35;
  const w = lw + padX * 2, h = lines.length * lh + padY * 2;
  ctx.shadowColor = 'rgba(0,0,0,0.35)';
  ctx.shadowBlur = 18 * k;
  ctx.shadowOffsetY = 6 * k;
  roundRectPath(ctx, p.x, p.y, w, h, fs * 0.45);
  ctx.fillStyle = a.color;
  ctx.fill();
  ctx.shadowColor = 'transparent';
  ctx.fillStyle = contrastText(a.color);
  lines.forEach((l, i) => ctx.fillText(l, p.x + padX, p.y + padY + lh * (i + 0.5)));
}

function drawArrow(ctx: Ctx, a: Annotation, zoom: ZoomState, rect: Rect, k: number, vp: VP) {
  const p0 = videoToCanvas(zoom, rect, a.x, a.y, vp);
  const p1 = videoToCanvas(zoom, rect, a.x2 ?? a.x + 0.1, a.y2 ?? a.y + 0.1, vp);
  const lw = 9 * k * Math.sqrt(zoom.scale);
  const ang = Math.atan2(p1.y - p0.y, p1.x - p0.x);
  const head = lw * 3.2;
  const bx = p1.x - Math.cos(ang) * head * 0.8, by = p1.y - Math.sin(ang) * head * 0.8;
  const path = (c: Ctx) => {
    c.beginPath(); c.moveTo(p0.x, p0.y); c.lineTo(bx, by); c.stroke();
    c.beginPath();
    c.moveTo(p1.x, p1.y);
    c.lineTo(p1.x - Math.cos(ang - 0.45) * head, p1.y - Math.sin(ang - 0.45) * head);
    c.lineTo(p1.x - Math.cos(ang + 0.45) * head, p1.y - Math.sin(ang + 0.45) * head);
    c.closePath(); c.fill(); c.stroke();
  };
  ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 10 * k; ctx.shadowOffsetY = 4 * k;
  ctx.strokeStyle = '#ffffff'; ctx.fillStyle = '#ffffff'; ctx.lineWidth = lw + 5 * k;
  path(ctx);
  ctx.shadowColor = 'transparent';
  ctx.strokeStyle = a.color; ctx.fillStyle = a.color; ctx.lineWidth = lw;
  path(ctx);
}

function contrastText(hex: string) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex);
  if (!m) return '#fff';
  const [r, g, b] = [m[1], m[2], m[3]].map((x) => parseInt(x, 16));
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#14142b' : '#ffffff';
}

/** Bounding box (canvas px) of a text annotation, for hit-testing in the editor. */
export function textBox(ctx: Ctx, a: Annotation, width: number, height: number, k: number) {
  const fs = (a.fontSize ?? 42) * k;
  ctx.save();
  ctx.font = `700 ${fs}px "Segoe UI Variable Display", "Noto Sans Bengali", "Segoe UI", "Nirmala UI", system-ui, sans-serif`;
  const lines = (a.text || '').split('\n');
  const lw = Math.max(...lines.map((l) => ctx.measureText(l).width), fs);
  ctx.restore();
  return { x: a.x * width, y: a.y * height, w: lw + fs * 1.1, h: lines.length * fs * 1.25 + fs * 0.7 };
}
