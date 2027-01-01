// v1.4 cursor art: 36 designs from core/cursors.ts drawn as canvas paths in a 24-unit box (tip / hotspot aware),
// click animation styles and click bursts. Original drawings.
import { type CursorDef, type CursorShape } from '../../core/cursors';
import { burstParticles } from '../../core/fx14';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const poly = (ctx: Ctx, pts: number[][]) => { ctx.beginPath(); ctx.moveTo(pts[0][0], pts[0][1]); for (let i = 1; i < pts.length; i++) ctx.lineTo(pts[i][0], pts[i][1]); ctx.closePath(); };
function shapePath(ctx: Ctx, s: CursorShape) {
  switch (s) {
    case 'arrow': poly(ctx, [[0, 0], [0, 18.5], [4.6, 14.4], [7.6, 21.2], [10.6, 19.9], [7.7, 13.2], [13.6, 13.2]]); break;
    case 'winArrow': poly(ctx, [[0, 0], [0, 17], [4, 13.2], [6.9, 19.6], [9.5, 18.5], [6.7, 12.2], [12, 12.2]]); break;
    case 'macArrow': ctx.beginPath(); ctx.moveTo(0.6, 0.6); ctx.lineTo(0.6, 17.5); ctx.quadraticCurveTo(0.7, 18.6, 1.7, 17.8); ctx.lineTo(5.3, 14.4); ctx.lineTo(8.2, 20.6); ctx.quadraticCurveTo(8.7, 21.5, 9.6, 21.1); ctx.lineTo(11.2, 20.3); ctx.quadraticCurveTo(12, 19.8, 11.6, 19); ctx.lineTo(8.8, 12.9); ctx.lineTo(13.6, 12.9); ctx.quadraticCurveTo(14.6, 12.6, 13.9, 11.8); ctx.closePath(); break;
    case 'pixel': { ctx.beginPath(); const P = [[0, 0], [1, 0], [1, 1], [2, 1], [2, 2], [3, 2], [3, 3], [4, 3], [4, 4], [5, 4], [5, 5], [6, 5], [6, 6], [7, 6], [7, 7], [4, 7], [4, 8], [5, 8], [5, 10], [4, 10], [4, 11], [3, 11], [3, 9], [2, 9], [2, 10], [1, 10], [1, 11], [0, 11]]; poly(ctx, P.map(([x, y]) => [x * 1.9, y * 1.9])); break; }
    case 'hand': ctx.beginPath(); ctx.moveTo(6.5, 11); ctx.lineTo(6.5, 2.2); ctx.arc(8.2, 2.2, 1.7, Math.PI, 0); ctx.lineTo(9.9, 9); ctx.lineTo(9.9, 7.6); ctx.arc(11.6, 7.6, 1.7, Math.PI, 0); ctx.lineTo(13.3, 9.2); ctx.arc(15, 9, 1.7, Math.PI, 0); ctx.lineTo(16.7, 10.2); ctx.arc(18.4, 10.4, 1.7, Math.PI, 0); ctx.lineTo(20.1, 16); ctx.quadraticCurveTo(20, 22.5, 13.5, 22.5); ctx.quadraticCurveTo(8.5, 22.5, 6, 18); ctx.lineTo(3, 13.2); ctx.quadraticCurveTo(2.4, 11.4, 4.2, 11); ctx.closePath(); break;
    case 'ibeam': ctx.beginPath(); ctx.moveTo(8, 2); ctx.lineTo(11, 2); ctx.lineTo(12, 3); ctx.lineTo(13, 2); ctx.lineTo(16, 2); ctx.lineTo(16, 4); ctx.lineTo(13, 4); ctx.lineTo(13, 20); ctx.lineTo(16, 20); ctx.lineTo(16, 22); ctx.lineTo(13, 22); ctx.lineTo(12, 21); ctx.lineTo(11, 22); ctx.lineTo(8, 22); ctx.lineTo(8, 20); ctx.lineTo(11, 20); ctx.lineTo(11, 4); ctx.lineTo(8, 4); ctx.closePath(); break;
    case 'dot': ctx.beginPath(); ctx.arc(12, 12, 5, 0, Math.PI * 2); break;
    case 'ring': case 'spot': ctx.beginPath(); ctx.arc(12, 12, 8, 0, Math.PI * 2); break;
    case 'ringDot': ctx.beginPath(); ctx.arc(12, 12, 8.5, 0, Math.PI * 2); break;
    case 'pen': poly(ctx, [[0.5, 23.5], [2, 17.5], [16.5, 3], [21, 7.5], [6.5, 22]]); break;
    case 'pencil': poly(ctx, [[0.5, 23.5], [1.8, 18], [16, 3.8], [20.2, 8], [6, 22.2]]); break;
    case 'cross': ctx.beginPath(); ctx.arc(12, 12, 7, 0, Math.PI * 2); break;
    case 'star': { ctx.beginPath(); for (let i = 0; i < 10; i++) { const r = i % 2 ? 4.6 : 10.5, a = -Math.PI / 2 + i * Math.PI / 5; ctx.lineTo(12 + Math.cos(a) * r, 12 + Math.sin(a) * r); } ctx.closePath(); break; }
    case 'heart': ctx.beginPath(); ctx.moveTo(12, 20.5); ctx.bezierCurveTo(2, 14, 2.5, 5, 8, 5); ctx.bezierCurveTo(10.5, 5, 12, 7.5, 12, 7.5); ctx.bezierCurveTo(12, 7.5, 13.5, 5, 16, 5); ctx.bezierCurveTo(21.5, 5, 22, 14, 12, 20.5); ctx.closePath(); break;
    case 'mascot': poly(ctx, [[0, 0], [9, 3.5], [5.5, 5.5], [8.5, 8.5], [6.5, 10], [3.8, 7], [2.2, 10]]); break;
    case 'paw': ctx.beginPath(); ctx.ellipse(12, 15, 5.2, 4.4, 0, 0, Math.PI * 2); for (const [x, y] of [[6, 9], [10, 6], [14, 6], [18, 9]]) { ctx.moveTo(x + 2, y); ctx.arc(x, y, 2, 0, Math.PI * 2); } break;
    case 'rocket': ctx.beginPath(); ctx.moveTo(0.5, 0.5); ctx.quadraticCurveTo(13, 1.5, 15.5, 10); ctx.lineTo(10, 15.5); ctx.quadraticCurveTo(1.5, 13, 0.5, 0.5); ctx.closePath(); break;
    case 'triangle': poly(ctx, [[0, 0], [3, 13], [6, 7.5], [12, 5]]); break;
    case 'diamond': poly(ctx, [[12, 4], [20, 12], [12, 20], [4, 12]]); break;
  }
}
function extras(ctx: Ctx, d: CursorDef) {
  ctx.lineWidth = d.strokeW ?? 1.4;
  switch (d.shape) {
    case 'cross': ctx.beginPath(); ctx.moveTo(12, 1); ctx.lineTo(12, 8); ctx.moveTo(12, 16); ctx.lineTo(12, 23); ctx.moveTo(1, 12); ctx.lineTo(8, 12); ctx.moveTo(16, 12); ctx.lineTo(23, 12); ctx.stroke(); ctx.beginPath(); ctx.arc(12, 12, 1.3, 0, Math.PI * 2); ctx.fillStyle = d.stroke; ctx.fill(); break;
    case 'ringDot': ctx.beginPath(); ctx.arc(12, 12, 3, 0, Math.PI * 2); ctx.fillStyle = d.stroke; ctx.fill(); break;
    case 'pen': ctx.fillStyle = d.stroke; poly(ctx, [[0.5, 23.5], [2, 17.5], [6.5, 22]]); ctx.fill(); ctx.beginPath(); ctx.moveTo(14, 5.5); ctx.lineTo(18.5, 10); ctx.stroke(); break;
    case 'pencil': ctx.fillStyle = '#f5d0a9'; poly(ctx, [[0.5, 23.5], [1.8, 18], [6, 22.2]]); ctx.fill(); ctx.fillStyle = '#ff8fab'; poly(ctx, [[16, 3.8], [18, 1.8], [22.2, 6], [20.2, 8]]); ctx.fill(); break;
    case 'mascot': { // little camcorder riding on the arrow
      ctx.save(); ctx.translate(7, 9); ctx.fillStyle = d.fill; ctx.strokeStyle = d.stroke; ctx.lineWidth = 1.2;
      ctx.beginPath(); ctx.roundRect?.(0, 0, 11, 8, 2.2); if (!ctx.roundRect) ctx.rect(0, 0, 11, 8); ctx.fill(); ctx.stroke();
      poly(ctx, [[11, 2.5], [15.5, 0.5], [15.5, 7.5], [11, 5.5]]); ctx.fillStyle = '#ff8a3d'; ctx.fill(); ctx.stroke();
      ctx.beginPath(); ctx.arc(4, 4, 2.1, 0, Math.PI * 2); ctx.fillStyle = '#ffffff'; ctx.fill(); ctx.beginPath(); ctx.arc(4.3, 4.1, 1, 0, Math.PI * 2); ctx.fillStyle = '#1c1a3d'; ctx.fill();
      ctx.beginPath(); ctx.arc(8.2, 2.3, 0.9, 0, Math.PI * 2); ctx.fillStyle = '#ff5e7e'; ctx.fill(); ctx.restore(); break;
    }
    case 'rocket': ctx.beginPath(); ctx.arc(7, 7, 2, 0, Math.PI * 2); ctx.fillStyle = '#7dd3fc'; ctx.fill(); ctx.fillStyle = '#ff8a3d'; poly(ctx, [[12.5, 13], [17, 21], [16, 15.5], [21, 17]]); ctx.fill(); break;
    case 'star': case 'heart': ctx.beginPath(); ctx.arc(9, 9, 1.4, 0, Math.PI * 2); ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.fill(); break;
    case 'spot': ctx.beginPath(); ctx.arc(12, 12, 11.5, 0, Math.PI * 2); ctx.strokeStyle = 'rgba(255,210,77,0.35)'; ctx.stroke(); break;
  }
}
/** Draw a gallery cursor with its hotspot at (x, y); size = pixel height of the 24-unit art. */
export function drawCursor14(ctx: Ctx, d: CursorDef, x: number, y: number, size: number, press = 0, alpha = 1, color?: string) {
  const s = (size / 24) * (1 - press * 0.12);
  const [hx, hy] = d.hot ?? [0, 0];
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(x, y); ctx.scale(s, s); ctx.translate(-hx, -hy);
  ctx.lineJoin = 'round'; ctx.lineCap = 'round';
  const fill = color && (d.cat === 'bold' || d.cat === 'minimal' || d.cat === 'outline') ? color : d.fill;
  shapePath(ctx, d.shape);
  if (d.glow) { ctx.shadowColor = d.glow; ctx.shadowBlur = 10 * (size / 24); }
  else if (!d.glass) { ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 3 * (size / 24); ctx.shadowOffsetY = 1.2 * (size / 24); }
  if (d.grad) { const g = ctx.createLinearGradient(0, 0, 14, 22); g.addColorStop(0, d.grad[0]); g.addColorStop(1, d.grad[1]); ctx.fillStyle = g; }
  else ctx.fillStyle = fill;
  if (d.shape === 'paw') ctx.fill('evenodd'); else ctx.fill();
  ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0;
  if (d.glass) { ctx.save(); shapePath(ctx, d.shape); ctx.clip(); const g = ctx.createLinearGradient(0, 0, 12, 12); g.addColorStop(0, 'rgba(255,255,255,0.75)'); g.addColorStop(0.5, 'rgba(255,255,255,0.05)'); ctx.fillStyle = g; ctx.fillRect(0, 0, 24, 24); ctx.restore(); }
  ctx.lineWidth = d.strokeW ?? 1.4; ctx.strokeStyle = d.stroke;
  if (d.glow) { ctx.shadowColor = d.glow; ctx.shadowBlur = 6 * (size / 24); }
  if (d.shape !== 'pixel') { shapePath(ctx, d.shape); ctx.stroke(); } else { ctx.lineWidth = 1.2; shapePath(ctx, d.shape); ctx.stroke(); }
  ctx.shadowBlur = 0;
  extras(ctx, d);
  ctx.restore();
}
/** Custom cursor image (user's PNG/SVG); hotspot top-left. */
export function drawCursorImage(ctx: Ctx, img: CanvasImageSource & { width: number; height: number }, x: number, y: number, size: number, alpha = 1) {
  const h = size * 1.1, w = (img.width / Math.max(1, img.height)) * h;
  ctx.save(); ctx.globalAlpha *= alpha; ctx.drawImage(img, x, y, w, h); ctx.restore();
}
const easeOut = (k: number) => 1 - Math.pow(1 - k, 3);
/** v1.4 click animation styles (progress 0..1). */
export function drawClick14(ctx: Ctx, style: string, x: number, y: number, size: number, color: string, p: number) {
  const e = easeOut(p), a = 1 - p;
  ctx.save(); ctx.strokeStyle = color; ctx.fillStyle = color; ctx.lineWidth = Math.max(1.5, size * 0.09);
  switch (style) {
    case 'soft': ctx.globalAlpha = a * 0.35; ctx.beginPath(); ctx.arc(x, y, size * (0.3 + e * 0.9), 0, Math.PI * 2); ctx.fill(); break;
    case 'neon': ctx.shadowColor = color; ctx.shadowBlur = size * 0.5; ctx.globalAlpha = a; for (const k of [0.6, 1]) { ctx.beginPath(); ctx.arc(x, y, size * e * k, 0, Math.PI * 2); ctx.stroke(); } break;
    case 'square': ctx.globalAlpha = a; { const r = size * (0.2 + e * 0.8); ctx.save(); ctx.translate(x, y); ctx.rotate(e * 0.8); ctx.strokeRect(-r, -r, r * 2, r * 2); ctx.restore(); } break;
    case 'crosshair': ctx.globalAlpha = a; { const r = size * (0.3 + e * 0.7); ctx.beginPath(); for (const [dx, dy] of [[1, 0], [-1, 0], [0, 1], [0, -1]]) { ctx.moveTo(x + dx * r * 0.45, y + dy * r * 0.45); ctx.lineTo(x + dx * r, y + dy * r); } ctx.stroke(); } break;
    case 'burst': ctx.globalAlpha = a; for (let i = 0; i < 8; i++) { const ang = (i / 8) * Math.PI * 2; ctx.beginPath(); ctx.moveTo(x + Math.cos(ang) * size * (0.3 + e * 0.4), y + Math.sin(ang) * size * (0.3 + e * 0.4)); ctx.lineTo(x + Math.cos(ang) * size * (0.5 + e * 0.7), y + Math.sin(ang) * size * (0.5 + e * 0.7)); ctx.stroke(); } break;
    case 'ring': ctx.globalAlpha = a; ctx.beginPath(); ctx.arc(x, y, size * (0.25 + e * 0.75), 0, Math.PI * 2); ctx.stroke(); break;
    default: ctx.globalAlpha = a * 0.5; ctx.beginPath(); ctx.arc(x, y, size * e, 0, Math.PI * 2); ctx.fill(); ctx.globalAlpha = a; ctx.stroke(); break;
  }
  ctx.restore();
}
const EMOJI_FACES = (ctx: Ctx, s: number, hue: number) => { ctx.fillStyle = `hsl(${40 + (hue % 20)},95%,58%)`; ctx.beginPath(); ctx.arc(0, 0, s, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = '#3b2a12'; ctx.beginPath(); ctx.arc(-s * 0.35, -s * 0.2, s * 0.13, 0, Math.PI * 2); ctx.arc(s * 0.35, -s * 0.2, s * 0.13, 0, Math.PI * 2); ctx.fill(); ctx.lineWidth = s * 0.12; ctx.strokeStyle = '#3b2a12'; ctx.beginPath(); ctx.arc(0, s * 0.05, s * 0.5, 0.2 * Math.PI, 0.8 * Math.PI); ctx.stroke(); };
/** Particle burst at (x, y): confetti / hearts / stars / emoji faces; age in ms, unit = px scale. */
export function drawBurst(ctx: Ctx, kind: string, x: number, y: number, unit: number, ageMs: number, seed: number) {
  if (kind === 'none' || ageMs < 0 || ageMs > 1600) return;
  const ps = burstParticles(seed, ageMs, kind === 'emoji' ? 12 : 26);
  ctx.save();
  for (const p of ps) {
    if (p.alpha <= 0) continue;
    ctx.save(); ctx.globalAlpha = p.alpha; ctx.translate(x + p.x * unit * 4, y + p.y * unit * 4); ctx.rotate(p.rot);
    const s = unit * 0.14 * p.size;
    if (kind === 'confetti') { ctx.fillStyle = `hsl(${p.hue},85%,60%)`; ctx.fillRect(-s, -s * 0.4, s * 2, s * 0.8); }
    else if (kind === 'hearts') { ctx.scale(s / 10, s / 10); ctx.translate(-12, -12); shapePath(ctx, 'heart'); ctx.fillStyle = `hsl(${340 + (p.hue % 30)},90%,62%)`; ctx.fill(); }
    else if (kind === 'stars') { ctx.scale(s / 10, s / 10); ctx.translate(-12, -12); shapePath(ctx, 'star'); ctx.fillStyle = `hsl(${40 + (p.hue % 25)},95%,60%)`; ctx.fill(); }
    else EMOJI_FACES(ctx, s * 1.4, p.hue);
    ctx.restore();
  }
  ctx.restore();
}
