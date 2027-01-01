// v1.4 timed effects (core/fx14.ts) applied to the composed frame — preview and export share this code.
import type { FxItem } from '../../core/types';
import { activeFx, fxEnvelope, gradeFilter, shakeOffset, glitchSlices } from '../../core/fx14';
import { drawGrain } from './backgrounds';
import { drawBurst } from './cursorArt14';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type AnyCanvas = HTMLCanvasElement | OffscreenCanvas;
export type LayerFn = (name: string, w: number, h: number) => AnyCanvas;

function snapshot(ctx: Ctx, layer: LayerFn, W: number, H: number, name = 'fxsnap') {
  const c = layer(name, W, H); const g = c.getContext('2d') as Ctx;
  g.globalCompositeOperation = 'copy'; g.filter = 'none'; g.globalAlpha = 1; g.drawImage(ctx.canvas as any, 0, 0); g.globalCompositeOperation = 'source-over';
  return c;
}
function channel(src: AnyCanvas, layer: LayerFn, W: number, H: number, color: string, name: string) {
  const c = layer(name, W, H); const g = c.getContext('2d') as Ctx;
  g.globalCompositeOperation = 'copy'; g.drawImage(src as any, 0, 0); g.globalCompositeOperation = 'multiply'; g.fillStyle = color; g.fillRect(0, 0, W, H);
  g.globalCompositeOperation = 'destination-in'; g.drawImage(src as any, 0, 0); g.globalCompositeOperation = 'source-over';
  return c;
}
function rgbSplit(ctx: Ctx, layer: LayerFn, W: number, H: number, d: number) {
  const snap = snapshot(ctx, layer, W, H);
  const r = channel(snap, layer, W, H, '#ff0000', 'fxr'), gb = channel(snap, layer, W, H, '#00ffff', 'fxgb');
  ctx.save(); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H);
  ctx.globalCompositeOperation = 'lighter'; ctx.drawImage(r as any, -d, 0); ctx.drawImage(gb as any, d, 0); ctx.restore();
}
export function applyPostFx(ctx: Ctx, W: number, H: number, items: FxItem[] | undefined, t: number, layer: LayerFn, cursor: { x: number; y: number } | null) {
  const list = activeFx(items, t); if (!list.length) return;
  const S = Math.min(W, H);
  for (const it of list) {
    const k = fxEnvelope(it, t) * Math.max(0, Math.min(1, it.intensity ?? 0.8));
    if (k <= 0.001) continue;
    const id = it.effectId, age = t - it.start, seed = it.start % 9973;
    ctx.save();
    try {
      if (id.startsWith('grade-') || id === 'old-film') {
        const snap = snapshot(ctx, layer, W, H); ctx.filter = gradeFilter(id, k); ctx.globalCompositeOperation = 'copy'; ctx.drawImage(snap as any, 0, 0); ctx.filter = 'none'; ctx.globalCompositeOperation = 'source-over';
        if (id === 'old-film') { drawGrain(ctx, W, H, 0.8 * k); ctx.globalAlpha = 0.25 * k; ctx.strokeStyle = '#fff8e0'; ctx.lineWidth = 1; const x = ((seed * 37 + Math.floor(t / 90) * 131) % W); ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x + 6, H); ctx.stroke(); ctx.globalAlpha = 0.08 * k * (Math.floor(t / 60) % 2); ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, H); }
      } else if (id === 'film-grain') drawGrain(ctx, W, H, 1.1 * k);
      else if (id === 'vhs') {
        rgbSplit(ctx, layer, W, H, S * 0.004 * k);
        ctx.globalAlpha = 0.18 * k; ctx.fillStyle = '#000'; for (let y = 0; y < H; y += 4) ctx.fillRect(0, y, W, 1.5);
        const by = ((t / 14) % (H + 80)) - 40; ctx.globalAlpha = 0.25 * k; ctx.fillStyle = '#fff'; ctx.fillRect(0, by, W, 6 + S * 0.01);
        drawGrain(ctx, W, H, 0.6 * k);
      } else if (id === 'light-leak') {
        const ph = age / 1000; const x = W * (0.15 + 0.7 * ((Math.sin(ph * 0.7) + 1) / 2)), y = H * 0.2;
        const g = ctx.createRadialGradient(x, y, 0, x, y, S * 0.9); g.addColorStop(0, `rgba(255,170,80,${0.65 * k})`); g.addColorStop(0.45, `rgba(255,80,120,${0.3 * k})`); g.addColorStop(1, 'rgba(255,80,120,0)');
        ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      } else if (id === 'scanlines') { ctx.globalAlpha = 0.22 * k; ctx.fillStyle = '#000'; for (let y = 0; y < H; y += 3) ctx.fillRect(0, y, W, 1); }
      else if (id === 'bloom') { const snap = snapshot(ctx, layer, W, H); ctx.filter = `blur(${Math.round(S * 0.015)}px) brightness(1.2)`; ctx.globalCompositeOperation = 'screen'; ctx.globalAlpha = 0.55 * k; ctx.drawImage(snap as any, 0, 0); }
      else if (id === 'glitch') {
        const snap = snapshot(ctx, layer, W, H);
        for (const s of glitchSlices(seed, t, k)) { const y = s.y * H, h = s.h * H; ctx.drawImage(snap as any, 0, y, W, h, s.dx * W, y, W, h); }
        if (Math.floor(t / 80) % 3 === 0) rgbSplit(ctx, layer, W, H, S * 0.01 * k);
      } else if (id === 'rgb-split') rgbSplit(ctx, layer, W, H, S * 0.012 * k);
      else if (id === 'pixelate') {
        const snap = snapshot(ctx, layer, W, H); const f = Math.max(8, Math.round(6 + 50 * k)); const sw = Math.max(2, Math.round(W / f)), sh = Math.max(2, Math.round(H / f));
        const small = layer('fxpix', sw, sh); const g = small.getContext('2d') as Ctx; g.imageSmoothingEnabled = true; g.drawImage(snap as any, 0, 0, sw, sh);
        ctx.imageSmoothingEnabled = false; ctx.globalCompositeOperation = 'copy'; ctx.drawImage(small as any, 0, 0, W, H); ctx.imageSmoothingEnabled = true;
      } else if (id.startsWith('duotone')) {
        const snap = snapshot(ctx, layer, W, H); ctx.globalAlpha = k; ctx.filter = 'grayscale(1) contrast(1.25)'; ctx.drawImage(snap as any, 0, 0); ctx.filter = 'none';
        ctx.globalCompositeOperation = 'multiply'; ctx.fillStyle = it.color ?? '#5b4bd6'; ctx.fillRect(0, 0, W, H);
        ctx.globalCompositeOperation = 'screen'; ctx.fillStyle = 'rgba(40,20,60,0.35)'; ctx.fillRect(0, 0, W, H);
      } else if (id === 'zoom-blur') {
        const snap = snapshot(ctx, layer, W, H); const cx = cursor?.x ?? W / 2, cy = cursor?.y ?? H / 2;
        for (let i = 1; i <= 6; i++) { const sc = 1 + 0.018 * i * k; ctx.globalAlpha = 0.16; ctx.setTransform(sc, 0, 0, sc, cx * (1 - sc), cy * (1 - sc)); ctx.drawImage(snap as any, 0, 0); }
      } else if (id === 'motion-blur') { const snap = snapshot(ctx, layer, W, H); for (let i = -3; i <= 3; i++) { ctx.globalAlpha = 0.14; ctx.drawImage(snap as any, i * S * 0.006 * k, 0); } }
      else if (id === 'shake') {
        const snap = snapshot(ctx, layer, W, H); const o = shakeOffset(seed, t, k);
        ctx.translate(W / 2 + o.x * S, H / 2 + o.y * S); ctx.rotate((o.rot * Math.PI) / 180); ctx.scale(1.04, 1.04); ctx.drawImage(snap as any, -W / 2, -H / 2);
      } else if (id === 'flash') { ctx.globalAlpha = Math.max(0, 1 - age / Math.max(1, it.end - it.start)) * k; ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H); }
      else if (id === 'bars-cinema' || id === 'bars-wide') {
        const target = id === 'bars-wide' ? 2.39 : 2.0; const visH = Math.min(H, W / target); const bar = ((H - visH) / 2 + (id === 'bars-cinema' ? H * 0.02 : 0)) * k;
        ctx.fillStyle = '#000'; ctx.fillRect(0, 0, W, bar); ctx.fillRect(0, H - bar, W, bar);
      } else if (id === 'vignette') {
        const g = ctx.createRadialGradient(W / 2, H / 2, S * 0.35, W / 2, H / 2, Math.hypot(W, H) * 0.6); g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${0.75 * k})`); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      } else if (id.endsWith('-burst') || id === 'confetti') {
        const kind = id === 'confetti' ? 'confetti' : id === 'emoji-burst' ? 'emoji' : id === 'hearts-burst' ? 'hearts' : 'stars';
        drawBurst(ctx, kind, W / 2, H * 0.42, S * 0.25, age, seed); drawBurst(ctx, kind, W * 0.3, H * 0.5, S * 0.18, age - 180, seed + 1); drawBurst(ctx, kind, W * 0.7, H * 0.5, S * 0.18, age - 320, seed + 2);
      } else if (id.startsWith('spot-')) {
        const cx = cursor?.x ?? W / 2, cy = cursor?.y ?? H / 2; const r = S * (id === 'spot-tunnel' ? 0.12 : 0.2);
        const g = ctx.createRadialGradient(cx, cy, r * (id === 'spot-hard' ? 0.98 : 0.5), cx, cy, r * (id === 'spot-hard' ? 1.0 : id === 'spot-tunnel' ? 2.6 : 1.8));
        g.addColorStop(0, 'rgba(0,0,0,0)'); g.addColorStop(1, `rgba(0,0,0,${(id === 'spot-tunnel' ? 0.9 : 0.65) * k})`); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      } else if (id === 'magnifier') {
        const snap = snapshot(ctx, layer, W, H); const cx = cursor?.x ?? W / 2, cy = cursor?.y ?? H / 2; const r = S * 0.13 * (0.6 + 0.4 * k), z = 1 + 1.2 * k;
        ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.save(); ctx.clip(); ctx.setTransform(z, 0, 0, z, cx * (1 - z), cy * (1 - z)); ctx.drawImage(snap as any, 0, 0); ctx.restore();
        ctx.lineWidth = S * 0.006; ctx.strokeStyle = '#ffffff'; ctx.shadowColor = 'rgba(0,0,0,0.4)'; ctx.shadowBlur = S * 0.02; ctx.beginPath(); ctx.arc(cx, cy, r, 0, Math.PI * 2); ctx.stroke();
      }
    } finally { ctx.restore(); }
  }
}
