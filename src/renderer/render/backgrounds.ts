// v1.4 procedural backgrounds (see core/backgrounds.ts): drawn with canvas gradients, paths and a tiny grain tile.
import { type BgDef, meshPoints, rng } from '../../core/backgrounds';
import { gradientLine } from '../../core/gradients';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
function rgba(hex: string, a: number) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex); if (!m) return hex;
  return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${a})`;
}
let grainTile: OffscreenCanvas | HTMLCanvasElement | null = null;
function grain() {
  if (grainTile) return grainTile;
  const S = 128;
  const c: any = typeof OffscreenCanvas !== 'undefined' ? new OffscreenCanvas(S, S) : Object.assign(document.createElement('canvas'), { width: S, height: S });
  const g = c.getContext('2d'); const img = g.createImageData(S, S); const r = rng(1234);
  for (let i = 0; i < S * S; i++) { const v = Math.floor(r() * 255); img.data[i * 4] = v; img.data[i * 4 + 1] = v; img.data[i * 4 + 2] = v; img.data[i * 4 + 3] = 38; }
  g.putImageData(img, 0, 0); grainTile = c; return c;
}
export function drawGrain(ctx: Ctx, w: number, h: number, alpha = 0.5) {
  const p = ctx.createPattern(grain() as any, 'repeat'); if (!p) return;
  ctx.save(); ctx.globalAlpha = alpha; ctx.globalCompositeOperation = 'overlay'; ctx.fillStyle = p; ctx.fillRect(0, 0, w, h); ctx.restore();
}
function blobs(ctx: Ctx, w: number, h: number, d: BgDef, t: number, alpha: number, count = d.colors.length + 2) {
  const pts = meshPoints(d.seed, count, t, !!d.animated); const M = Math.max(w, h);
  pts.forEach((p, i) => {
    const c = d.colors[i % d.colors.length];
    const g = ctx.createRadialGradient(p.x * w, p.y * h, 0, p.x * w, p.y * h, p.r * M);
    g.addColorStop(0, rgba(c, alpha)); g.addColorStop(1, rgba(c, 0));
    ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  });
}
export function drawPresetBg(ctx: Ctx, w: number, h: number, d: BgDef, t = 0) {
  const M = Math.max(w, h), S = Math.min(w, h), anim = !!d.animated, sec = t / 1000;
  ctx.save();
  ctx.fillStyle = d.base; ctx.fillRect(0, 0, w, h);
  switch (d.kind) {
    case 'mesh': blobs(ctx, w, h, d, t, 0.95, d.colors.length + 1); break;
    case 'pastel': blobs(ctx, w, h, d, t, 0.85); ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(0, 0, w, h); break;
    case 'grain': {
      const l = gradientLine(150, w, h); const g = ctx.createLinearGradient(l.x0, l.y0, l.x1, l.y1);
      d.colors.forEach((c, i) => g.addColorStop(i / (d.colors.length - 1), c)); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
      blobs(ctx, w, h, { ...d, colors: [d.colors[0]] }, t, 0.6, 2); drawGrain(ctx, w, h, 0.9); break;
    }
    case 'aurora': {
      ctx.globalCompositeOperation = 'lighter';
      d.colors.forEach((c, i) => {
        const ph = i * 1.7 + (anim ? sec * 0.35 : 0);
        ctx.beginPath(); ctx.moveTo(0, h);
        for (let x = 0; x <= w; x += w / 40) { const y = h * (0.35 + 0.12 * i) + Math.sin(x / w * 4 + ph) * h * 0.1 + Math.sin(x / w * 9 + ph * 1.3) * h * 0.03; ctx.lineTo(x, y); }
        ctx.lineTo(w, h); ctx.closePath();
        const g = ctx.createLinearGradient(0, h * 0.15, 0, h); g.addColorStop(0, rgba(c, 0)); g.addColorStop(0.35, rgba(c, 0.55)); g.addColorStop(1, rgba(c, 0));
        ctx.fillStyle = g; ctx.filter = `blur(${Math.round(S * 0.03)}px)`; ctx.fill(); ctx.filter = 'none';
      });
      ctx.globalCompositeOperation = 'source-over';
      const r = rng(d.seed); ctx.fillStyle = 'rgba(255,255,255,0.7)';
      for (let i = 0; i < 80; i++) { const x = r() * w, y = r() * h * 0.5, s = r() * S * 0.002 + 0.5; ctx.globalAlpha = 0.3 + 0.7 * Math.abs(Math.sin(i + (anim ? sec : 0))); ctx.fillRect(x, y, s, s); }
      ctx.globalAlpha = 1; break;
    }
    case 'blobs': {
      const pts = meshPoints(d.seed, 5, t, anim);
      pts.forEach((p, i) => { ctx.beginPath(); ctx.arc(p.x * w, p.y * h, p.r * S * 0.55, 0, Math.PI * 2); ctx.fillStyle = d.colors[i % d.colors.length]; ctx.filter = `blur(${Math.round(S * 0.08)}px)`; ctx.fill(); });
      ctx.filter = 'none';
      // frosted sheet
      ctx.fillStyle = d.base.startsWith('#0') ? 'rgba(10,10,30,0.18)' : 'rgba(255,255,255,0.22)'; ctx.fillRect(0, 0, w, h);
      drawGrain(ctx, w, h, 0.35); break;
    }
    case 'neon': {
      const pulse = anim ? 0.75 + 0.25 * Math.sin(sec * 1.6) : 1;
      if (d.variant === 'grid' || d.variant === 'sun') {
        if (d.variant === 'sun') { const g = ctx.createLinearGradient(0, h * 0.2, 0, h * 0.6); g.addColorStop(0, d.colors[0]); g.addColorStop(1, d.colors[1]); ctx.fillStyle = g; ctx.beginPath(); ctx.arc(w / 2, h * 0.55, S * 0.28, Math.PI, 0); ctx.fill(); ctx.fillStyle = d.base; for (let i = 0; i < 6; i++) ctx.fillRect(w / 2 - S * 0.3, h * 0.42 + i * S * 0.025, S * 0.6, S * 0.006 + i * 1.2); }
        ctx.strokeStyle = rgba(d.colors[d.variant === 'sun' ? 2 : 1], 0.55 * pulse); ctx.lineWidth = Math.max(1, S * 0.002); ctx.shadowColor = d.colors[1]; ctx.shadowBlur = S * 0.01;
        const hz = h * 0.55; for (let i = 0; i <= 14; i++) { const y = hz + (h - hz) * Math.pow(i / 14, 2); ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); }
        for (let i = -12; i <= 12; i++) { ctx.beginPath(); ctx.moveTo(w / 2 + i * w * 0.02, hz); ctx.lineTo(w / 2 + i * w * 0.16, h); ctx.stroke(); }
        ctx.shadowBlur = 0;
      } else if (d.variant === 'lines') {
        ctx.lineWidth = S * 0.004; d.colors.forEach((c, i) => { ctx.strokeStyle = c; ctx.shadowColor = c; ctx.shadowBlur = S * 0.02 * pulse; ctx.beginPath(); ctx.moveTo(-w * 0.1, h * (0.3 + i * 0.2)); ctx.bezierCurveTo(w * 0.3, h * (0.1 + i * 0.25), w * 0.6, h * (0.7 - i * 0.1), w * 1.1, h * (0.4 + i * 0.15)); ctx.stroke(); }); ctx.shadowBlur = 0;
      } else { blobs(ctx, w, h, d, t, 0.55 * pulse, 4); }
      break;
    }
    case 'shapes': {
      const r = rng(d.seed);
      if (d.variant === 'waves') {
        d.colors.forEach((c, i) => { ctx.beginPath(); ctx.moveTo(0, h); const yb = h * (0.35 + i * 0.16), ph = i + (anim ? sec * 0.4 : 0); for (let x = 0; x <= w; x += w / 30) ctx.lineTo(x, yb + Math.sin(x / w * 5 + ph) * h * 0.04); ctx.lineTo(w, h); ctx.closePath(); ctx.fillStyle = c; ctx.fill(); });
      } else if (d.variant === 'circles') {
        ctx.lineWidth = S * 0.01; d.colors.forEach((c, i) => { ctx.strokeStyle = rgba(c, 0.8); ctx.beginPath(); ctx.arc(w * (0.25 + i * 0.25), h * (0.3 + (i % 2) * 0.4), S * (0.18 + i * 0.05), 0, Math.PI * 2); ctx.stroke(); ctx.fillStyle = rgba(c, 0.25); ctx.beginPath(); ctx.arc(w * (0.75 - i * 0.2), h * (0.75 - i * 0.2), S * 0.08, 0, Math.PI * 2); ctx.fill(); });
      } else {
        for (let i = 0; i < 46; i++) {
          const c = d.colors[i % d.colors.length], x = r() * w, y = r() * h, s = S * (0.01 + r() * 0.03), k = Math.floor(r() * 4), rot = r() * 6;
          ctx.save(); ctx.translate(x, y); ctx.rotate(rot); ctx.fillStyle = rgba(c, d.variant === 'memphis' ? 0.9 : 0.55); ctx.strokeStyle = c; ctx.lineWidth = s * 0.25;
          if (k === 0) { ctx.beginPath(); ctx.arc(0, 0, s, 0, Math.PI * 2); ctx.fill(); }
          else if (k === 1) ctx.fillRect(-s, -s * 0.4, s * 2, s * 0.8);
          else if (k === 2) { ctx.beginPath(); ctx.moveTo(0, -s); ctx.lineTo(s, s); ctx.lineTo(-s, s); ctx.closePath(); ctx.fill(); }
          else { ctx.beginPath(); ctx.moveTo(-s * 1.5, 0); for (let j = 0; j < 4; j++) ctx.quadraticCurveTo(-s * 1.5 + s * (j + 0.5) * 0.75, j % 2 ? s : -s, -s * 1.5 + s * (j + 1) * 0.75, 0); ctx.stroke(); }
          ctx.restore();
        }
      }
      break;
    }
    case 'pattern': {
      const c = d.colors[0], c2 = d.colors[1] ?? c, u = S * 0.045;
      ctx.fillStyle = c; ctx.strokeStyle = c; ctx.lineWidth = Math.max(1, u * 0.06);
      if (d.variant === 'dots') { for (let y = u / 2; y < h; y += u) for (let x = u / 2; x < w; x += u) { ctx.beginPath(); ctx.arc(x, y, u * 0.09, 0, Math.PI * 2); ctx.fill(); } }
      else if (d.variant === 'grid') { for (let x = 0; x < w; x += u) { ctx.globalAlpha = Math.round(x / u) % 5 ? 0.45 : 0.9; ctx.beginPath(); ctx.moveTo(x, 0); ctx.lineTo(x, h); ctx.stroke(); } for (let y = 0; y < h; y += u) { ctx.globalAlpha = Math.round(y / u) % 5 ? 0.45 : 0.9; ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(w, y); ctx.stroke(); } ctx.globalAlpha = 1; ctx.strokeStyle = c2; }
      else if (d.variant === 'diag') { ctx.lineWidth = u * 0.35; for (let x = -h; x < w; x += u) { ctx.beginPath(); ctx.moveTo(x, h); ctx.lineTo(x + h, 0); ctx.stroke(); } }
      else if (d.variant === 'hex') { const r = u * 0.6; for (let y = 0, row = 0; y < h + r; y += r * 1.5, row++) for (let x = row % 2 ? r * 0.866 : 0; x < w + r; x += r * 1.732) { ctx.beginPath(); for (let k = 0; k < 6; k++) { const a = Math.PI / 3 * k + Math.PI / 6; ctx.lineTo(x + Math.cos(a) * r, y + Math.sin(a) * r); } ctx.closePath(); ctx.stroke(); } }
      else if (d.variant === 'tri') { for (let y = 0, row = 0; y < h; y += u, row++) for (let x = (row % 2) * u / 2 - u; x < w; x += u) { ctx.fillStyle = (Math.round(x / u) + row) % 3 ? c : c2; ctx.beginPath(); ctx.moveTo(x, y + u); ctx.lineTo(x + u / 2, y); ctx.lineTo(x + u, y + u); ctx.closePath(); ctx.fill(); } }
      else if (d.variant === 'checker') { for (let y = 0; y < h; y += u) for (let x = 0; x < w; x += u) if ((Math.round(x / u) + Math.round(y / u)) % 2) ctx.fillRect(x, y, u, u); }
      else if (d.variant === 'wavy') { for (let y = u / 2; y < h; y += u * 0.8) { ctx.beginPath(); for (let x = 0; x <= w; x += u / 4) ctx.lineTo(x, y + Math.sin(x / u * 2) * u * 0.18); ctx.stroke(); } }
      break;
    }
  }
  ctx.restore();
}
export function drawCustomBg(ctx: Ctx, w: number, h: number, stops: string[], angle = 135, radial = false) {
  const st = stops.length >= 2 ? stops : [stops[0] ?? '#5b4bd6', '#ff8a3d'];
  let g: CanvasGradient;
  if (radial) g = ctx.createRadialGradient(w * 0.3, h * 0.3, 0, w * 0.3, h * 0.3, Math.max(w, h) * 1.05);
  else { const l = gradientLine(angle, w, h); g = ctx.createLinearGradient(l.x0, l.y0, l.x1, l.y1); }
  st.forEach((c, i) => g.addColorStop(i / (st.length - 1), c));
  ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
}
/** Blur of the user's own video frame as the background (cover + blur + slight darken). */
export function drawVideoBlurBg(ctx: Ctx, w: number, h: number, frame: CanvasImageSource | null, vw: number, vh: number, blur = 0.5) {
  ctx.fillStyle = '#111'; ctx.fillRect(0, 0, w, h);
  if (!frame || !vw) return;
  const s = Math.max(w / vw, h / vh) * 1.12;
  ctx.save(); ctx.filter = `blur(${Math.round(Math.min(w, h) * 0.02 + blur * Math.min(w, h) * 0.05)}px) brightness(0.72) saturate(1.2)`;
  ctx.drawImage(frame, (w - vw * s) / 2, (h - vh * s) / 2, vw * s, vh * s); ctx.restore();
}
