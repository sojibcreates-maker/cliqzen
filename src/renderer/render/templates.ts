// Template art (lower thirds, callouts, title cards) drawn in code — original Cliqzen designs, editable text/colours.
import type { TemplateItem } from '../../core/types';
import { templateAnim } from '../../core/templates';
import { rr, FONT_STACK } from './fx';
import { isTemplate14, drawTemplate14 } from './templates14';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
const ease = (k: number) => 1 - Math.pow(1 - Math.max(0, Math.min(1, k)), 3);
const font = (w: number, px: number) => `${w} ${px}px Inter, ${FONT_STACK}`;
function contrast(hex: string) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex); if (!m) return '#fff';
  const [r, g, b] = [m[1], m[2], m[3]].map((x) => parseInt(x, 16));
  return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#14142b' : '#ffffff';
}
function alpha(hex: string, a: number) {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex); if (!m) return `rgba(0,0,0,${a})`;
  return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${a})`;
}
const shadow = (ctx: Ctx, s: number, a = 0.3) => { ctx.shadowColor = `rgba(10,6,30,${a})`; ctx.shadowBlur = 24 * s; ctx.shadowOffsetY = 8 * s; };
const noShadow = (ctx: Ctx) => { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0; };

/** Draw every template item visible at source time t. */
export function drawTemplates(ctx: Ctx, items: TemplateItem[] | undefined, t: number, W: number, H: number, s: number) {
  for (const it of items ?? []) {
    const a = templateAnim(it, t);
    if (!a) continue;
    ctx.save();
    try { if (isTemplate14(it.templateId)) drawTemplate14(ctx, it, a, W, H, s); else drawTemplate(ctx, it, a, W, H, s); } finally { ctx.restore(); }
  }
}

export function drawTemplate(ctx: Ctx, it: TemplateItem, a: { kin: number; kout: number; k: number; life: number }, W: number, H: number, s: number) {
  const ein = ease(a.kin), eout = ease(a.kout), k = Math.min(ein, eout);
  const X = it.x * W, Y = it.y * H;
  const tc = it.textColor ?? contrast(it.color);
  ctx.textBaseline = 'middle';
  switch (it.templateId) {
    // ---------------- lower thirds ----------------
    case 'lt-bar': {
      ctx.globalAlpha = eout;
      ctx.font = font(800, 44 * s); const w1 = ctx.measureText(it.text).width;
      ctx.font = font(500, 28 * s); const w2 = ctx.measureText(it.sub ?? '').width;
      const w = Math.max(w1, w2) + 70 * s, h = 120 * s;
      shadow(ctx, s); rr(ctx, X, Y - h / 2, w * ein, h, 14 * s); ctx.fillStyle = it.color; ctx.fill(); noShadow(ctx);
      ctx.fillStyle = it.accent; ctx.fillRect(X, Y - h / 2, 10 * s, h);
      ctx.save(); rr(ctx, X, Y - h / 2, w * ein, h, 14 * s); ctx.clip();
      ctx.fillStyle = tc; ctx.font = font(800, 44 * s); ctx.fillText(it.text, X + 34 * s, Y - 18 * s);
      ctx.globalAlpha = eout * 0.8; ctx.font = font(500, 28 * s); ctx.fillText(it.sub ?? '', X + 34 * s, Y + 26 * s); ctx.restore();
      break;
    }
    case 'lt-pill': {
      ctx.globalAlpha = k;
      ctx.font = font(800, 40 * s); const w1 = ctx.measureText(it.text).width;
      ctx.font = font(600, 26 * s); const w2 = ctx.measureText(it.sub ?? '').width;
      const h = 84 * s, dx = (1 - ein) * -60 * s;
      shadow(ctx, s); rr(ctx, X + dx, Y - h / 2, w1 + 70 * s, h, h / 2); ctx.fillStyle = it.color; ctx.fill(); noShadow(ctx);
      ctx.fillStyle = it.accent; ctx.beginPath(); ctx.arc(X + dx + h / 2, Y, h * 0.22, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = tc; ctx.font = font(800, 40 * s); ctx.fillText(it.text, X + dx + h * 0.85, Y);
      if (it.sub) { rr(ctx, X + dx + 20 * s, Y + h / 2 + 8 * s, w2 + 36 * s, 46 * s, 23 * s); ctx.fillStyle = it.accent; ctx.fill(); ctx.fillStyle = contrast(it.accent); ctx.font = font(600, 26 * s); ctx.fillText(it.sub, X + dx + 38 * s, Y + h / 2 + 31 * s); }
      break;
    }
    case 'lt-glass': {
      ctx.globalAlpha = k;
      ctx.font = font(800, 42 * s); const w1 = ctx.measureText(it.text).width;
      const w = w1 + 90 * s, h = 124 * s, dy = (1 - ein) * 30 * s;
      shadow(ctx, s, 0.18); rr(ctx, X, Y - h / 2 + dy, w, h, 24 * s); ctx.fillStyle = alpha(it.color, 0.78); ctx.fill(); noShadow(ctx);
      ctx.strokeStyle = 'rgba(255,255,255,0.8)'; ctx.lineWidth = 2 * s; ctx.stroke();
      ctx.fillStyle = it.accent; rr(ctx, X + 30 * s, Y - 30 * s + dy, 8 * s, 60 * s, 4 * s); ctx.fill();
      ctx.fillStyle = contrast(it.color); ctx.font = font(800, 42 * s); ctx.fillText(it.text, X + 56 * s, Y - 16 * s + dy);
      ctx.globalAlpha = k * 0.75; ctx.font = font(500, 26 * s); ctx.fillText(it.sub ?? '', X + 56 * s, Y + 26 * s + dy);
      break;
    }
    case 'lt-split': {
      ctx.globalAlpha = eout;
      ctx.font = font(800, 42 * s); const w1 = ctx.measureText(it.text).width + 60 * s;
      ctx.font = font(600, 28 * s); const w2 = ctx.measureText(it.sub ?? '').width + 50 * s;
      const h = 70 * s;
      shadow(ctx, s); ctx.fillStyle = it.color; ctx.fillRect(X, Y - h, w1 * ein, h);
      ctx.fillStyle = it.accent; ctx.fillRect(X, Y, w2 * ease(a.kin * 1.3 - 0.3), h * 0.8); noShadow(ctx);
      ctx.save(); ctx.beginPath(); ctx.rect(X, Y - h, w1 * ein, h); ctx.clip(); ctx.fillStyle = tc; ctx.font = font(800, 42 * s); ctx.fillText(it.text, X + 30 * s, Y - h / 2); ctx.restore();
      ctx.save(); ctx.beginPath(); ctx.rect(X, Y, w2 * ease(a.kin * 1.3 - 0.3), h * 0.8); ctx.clip(); ctx.fillStyle = contrast(it.accent); ctx.font = font(600, 28 * s); ctx.fillText(it.sub ?? '', X + 25 * s, Y + h * 0.4); ctx.restore();
      break;
    }
    case 'lt-underline': {
      ctx.globalAlpha = eout;
      ctx.font = font(800, 48 * s); const w1 = ctx.measureText(it.text).width;
      ctx.fillStyle = tc === '#14142b' ? it.color : it.color; ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 14 * s;
      ctx.fillStyle = it.color; ctx.fillText(it.text, X, Y - 20 * s); noShadow(ctx);
      ctx.fillStyle = it.accent; rr(ctx, X, Y + 14 * s, w1 * ein, 8 * s, 4 * s); ctx.fill();
      ctx.globalAlpha = eout * ease(a.kin * 1.5 - 0.5); ctx.font = font(600, 28 * s); ctx.fillStyle = it.color; ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 10 * s;
      ctx.fillText(it.sub ?? '', X, Y + 50 * s);
      break;
    }
    case 'lt-tag': {
      ctx.globalAlpha = k;
      ctx.font = font(800, 44 * s); const w1 = ctx.measureText(it.text).width;
      ctx.font = font(700, 22 * s); const w2 = ctx.measureText((it.sub ?? '').toUpperCase()).width;
      const dx = (1 - ein) * -40 * s;
      rr(ctx, X + dx, Y - 74 * s, w2 + 30 * s, 38 * s, 8 * s); ctx.fillStyle = it.accent; ctx.fill();
      ctx.fillStyle = contrast(it.accent); ctx.fillText((it.sub ?? '').toUpperCase(), X + dx + 15 * s, Y - 55 * s);
      shadow(ctx, s); rr(ctx, X + dx, Y - 28 * s, w1 + 50 * s, 76 * s, 12 * s); ctx.fillStyle = it.color; ctx.fill(); noShadow(ctx);
      ctx.fillStyle = tc; ctx.font = font(800, 44 * s); ctx.fillText(it.text, X + dx + 25 * s, Y + 10 * s);
      break;
    }
    case 'lt-gradient': {
      ctx.globalAlpha = eout;
      ctx.font = font(800, 44 * s); const w1 = ctx.measureText(it.text).width;
      const w = (w1 + 80 * s) * ein, h = 116 * s;
      const g = ctx.createLinearGradient(X, 0, X + w1 + 80 * s, 0); g.addColorStop(0, it.color); g.addColorStop(1, it.accent);
      shadow(ctx, s); rr(ctx, X, Y - h / 2, w, h, 20 * s); ctx.fillStyle = g; ctx.fill(); noShadow(ctx);
      ctx.save(); rr(ctx, X, Y - h / 2, w, h, 20 * s); ctx.clip();
      ctx.fillStyle = '#ffffff'; ctx.font = font(800, 44 * s); ctx.fillText(it.text, X + 40 * s, Y - 16 * s);
      ctx.globalAlpha = eout * 0.85; ctx.font = font(500, 26 * s); ctx.fillText(it.sub ?? '', X + 40 * s, Y + 26 * s); ctx.restore();
      break;
    }
    case 'lt-outline': {
      ctx.globalAlpha = k;
      ctx.font = font(800, 42 * s); const w1 = ctx.measureText(it.text).width;
      const w = w1 + 70 * s, h = 116 * s;
      ctx.fillStyle = 'rgba(10,8,25,0.35)'; rr(ctx, X, Y - h / 2, w, h, 16 * s); ctx.fill();
      ctx.strokeStyle = it.accent; ctx.lineWidth = 3 * s; ctx.setLineDash([w * 2 * ein + 1, 9999]); rr(ctx, X, Y - h / 2, w, h, 16 * s); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = it.color; ctx.font = font(800, 42 * s); ctx.fillText(it.text, X + 35 * s, Y - 16 * s);
      ctx.globalAlpha = k * 0.8; ctx.font = font(500, 26 * s); ctx.fillText(it.sub ?? '', X + 35 * s, Y + 26 * s);
      break;
    }
    case 'lt-stack': {
      ctx.globalAlpha = eout;
      ctx.font = font(800, 42 * s); const w1 = ctx.measureText(it.text).width + 50 * s;
      ctx.font = font(600, 26 * s); const w2 = ctx.measureText(it.sub ?? '').width + 40 * s;
      const k2 = ease(a.kin * 1.4 - 0.4);
      shadow(ctx, s); ctx.fillStyle = it.color; ctx.fillRect(X + (1 - ein) * -80 * s, Y - 70 * s, w1, 70 * s);
      ctx.fillStyle = it.accent; ctx.fillRect(X + 24 * s + (1 - k2) * -80 * s, Y, w2, 50 * s); noShadow(ctx);
      ctx.fillStyle = tc; ctx.font = font(800, 42 * s); ctx.fillText(it.text, X + 25 * s + (1 - ein) * -80 * s, Y - 35 * s);
      ctx.globalAlpha = eout * k2; ctx.fillStyle = contrast(it.accent); ctx.font = font(600, 26 * s); ctx.fillText(it.sub ?? '', X + 44 * s + (1 - k2) * -80 * s, Y + 25 * s);
      break;
    }
    case 'lt-minimal': {
      ctx.globalAlpha = k;
      ctx.fillStyle = it.accent; ctx.beginPath(); ctx.arc(X + 10 * s, Y - 18 * s, 9 * s * ein, 0, Math.PI * 2); ctx.fill();
      ctx.shadowColor = 'rgba(0,0,0,0.55)'; ctx.shadowBlur = 12 * s;
      ctx.fillStyle = it.color; ctx.font = font(700, 40 * s); ctx.fillText(it.text, X + 32 * s, Y - 18 * s);
      ctx.globalAlpha = k * 0.85; ctx.font = font(500, 26 * s); ctx.fillText(it.sub ?? '', X + 32 * s, Y + 22 * s);
      break;
    }
    // ---------------- callouts ----------------
    case 'co-bubble': {
      ctx.globalAlpha = eout; ctx.font = font(700, 36 * s); const w = ctx.measureText(it.text).width + 56 * s, h = 76 * s;
      const sc = 0.6 + 0.4 * ein; ctx.translate(X, Y); ctx.scale(sc, sc); ctx.translate(-X, -Y);
      shadow(ctx, s); rr(ctx, X, Y - h / 2, w, h, 22 * s); ctx.fillStyle = it.color; ctx.fill();
      ctx.beginPath(); ctx.moveTo(X + 34 * s, Y + h / 2 - 2); ctx.lineTo(X + 22 * s, Y + h / 2 + 26 * s); ctx.lineTo(X + 64 * s, Y + h / 2 - 2); ctx.fill(); noShadow(ctx);
      ctx.strokeStyle = it.accent; ctx.lineWidth = 3 * s; rr(ctx, X, Y - h / 2, w, h, 22 * s); ctx.stroke();
      ctx.fillStyle = contrast(it.color); ctx.fillText(it.text, X + 28 * s, Y);
      break;
    }
    case 'co-badge': {
      ctx.globalAlpha = eout; ctx.font = font(700, 34 * s); const w = ctx.measureText(it.text).width + 110 * s, h = 76 * s;
      shadow(ctx, s); rr(ctx, X, Y - h / 2, w * ein, h, h / 2); ctx.fillStyle = it.color; ctx.fill(); noShadow(ctx);
      ctx.fillStyle = it.accent; ctx.beginPath(); ctx.arc(X + h / 2, Y, h * 0.36, 0, Math.PI * 2); ctx.fill();
      ctx.fillStyle = contrast(it.accent); ctx.font = font(800, 32 * s); ctx.textAlign = 'center'; ctx.fillText(it.sub || '1', X + h / 2, Y + 1); ctx.textAlign = 'left';
      ctx.save(); rr(ctx, X, Y - h / 2, w * ein, h, h / 2); ctx.clip(); ctx.fillStyle = contrast(it.color); ctx.font = font(700, 34 * s); ctx.fillText(it.text, X + h * 0.95, Y); ctx.restore();
      break;
    }
    case 'co-pointer': {
      ctx.globalAlpha = k; ctx.font = font(700, 32 * s); const w = ctx.measureText(it.text).width + 50 * s, h = 70 * s, dx = (1 - ein) * 30 * s;
      shadow(ctx, s); rr(ctx, X + 40 * s + dx, Y - h / 2, w, h, 14 * s); ctx.fillStyle = it.color; ctx.fill();
      ctx.beginPath(); ctx.moveTo(X + dx, Y); ctx.lineTo(X + 44 * s + dx, Y - 16 * s); ctx.lineTo(X + 44 * s + dx, Y + 16 * s); ctx.fill(); noShadow(ctx);
      ctx.fillStyle = it.accent; ctx.fillRect(X + 40 * s + dx, Y + h / 2 - 6 * s, w * ein, 6 * s);
      ctx.fillStyle = contrast(it.color); ctx.fillText(it.text, X + 65 * s + dx, Y - 2 * s);
      break;
    }
    case 'co-sticky': {
      ctx.globalAlpha = k; ctx.font = font(700, 34 * s); const w = Math.max(260 * s, ctx.measureText(it.text).width + 60 * s), h = 170 * s;
      ctx.translate(X + w / 2, Y); ctx.rotate((-3 + (1 - ein) * -8) * Math.PI / 180); ctx.translate(-(X + w / 2), -Y);
      shadow(ctx, s, 0.25); ctx.fillStyle = it.color; ctx.fillRect(X, Y - h / 2, w, h); noShadow(ctx);
      ctx.fillStyle = alpha(it.accent, 0.35); ctx.fillRect(X + w / 2 - 50 * s, Y - h / 2 - 14 * s, 100 * s, 30 * s); // tape
      ctx.fillStyle = '#3a2f00'; ctx.fillText(it.text, X + 30 * s, Y);
      break;
    }
    case 'co-ring': {
      const pulse = (a.life * 3) % 1;
      ctx.globalAlpha = k;
      ctx.strokeStyle = it.color; ctx.lineWidth = 6 * s; ctx.beginPath(); ctx.arc(X, Y, 46 * s * ein, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = k * (1 - pulse); ctx.beginPath(); ctx.arc(X, Y, (46 + 50 * pulse) * s, 0, Math.PI * 2); ctx.stroke();
      ctx.globalAlpha = k; ctx.font = font(700, 30 * s); const w = ctx.measureText(it.text).width + 40 * s;
      shadow(ctx, s); rr(ctx, X + 64 * s, Y - 26 * s, w, 52 * s, 26 * s); ctx.fillStyle = it.color; ctx.fill(); noShadow(ctx);
      ctx.fillStyle = contrast(it.color); ctx.fillText(it.text, X + 84 * s, Y);
      break;
    }
    case 'co-tip': case 'co-warning': case 'co-check': {
      ctx.globalAlpha = k; ctx.font = font(700, 32 * s); const w = ctx.measureText(it.text).width + 120 * s, h = 84 * s, dy = (1 - ein) * 24 * s;
      shadow(ctx, s, 0.2); rr(ctx, X, Y - h / 2 + dy, w, h, 18 * s); ctx.fillStyle = it.color; ctx.fill(); noShadow(ctx);
      ctx.strokeStyle = it.accent; ctx.lineWidth = 2.5 * s; ctx.stroke();
      const ix = X + 44 * s, iy = Y + dy;
      ctx.fillStyle = it.accent; ctx.beginPath(); ctx.arc(ix, iy, 22 * s, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = '#ffffff'; ctx.lineWidth = 4 * s; ctx.lineCap = 'round'; ctx.beginPath();
      if (it.templateId === 'co-check') { ctx.moveTo(ix - 9 * s, iy); ctx.lineTo(ix - 2 * s, iy + 8 * s); ctx.lineTo(ix + 10 * s, iy - 8 * s); }
      else if (it.templateId === 'co-warning') { ctx.moveTo(ix, iy - 11 * s); ctx.lineTo(ix, iy + 3 * s); ctx.moveTo(ix, iy + 10 * s); ctx.lineTo(ix, iy + 10.5 * s); }
      else { ctx.arc(ix, iy - 3 * s, 8 * s, Math.PI * 0.8, Math.PI * 2.2); ctx.moveTo(ix - 4 * s, iy + 11 * s); ctx.lineTo(ix + 4 * s, iy + 11 * s); }
      ctx.stroke();
      ctx.fillStyle = '#1c1a3d'; ctx.fillText(it.text, X + 80 * s, Y + dy);
      break;
    }
    case 'co-key': {
      ctx.globalAlpha = k; ctx.font = font(700, 40 * s); const w = ctx.measureText(it.text).width + 60 * s, h = 84 * s, dy = (1 - ein) * -20 * s;
      rr(ctx, X, Y - h / 2 + 8 * s + dy, w, h, 16 * s); ctx.fillStyle = it.accent; ctx.fill();
      shadow(ctx, s, 0.15); rr(ctx, X, Y - h / 2 + dy, w, h, 16 * s); ctx.fillStyle = it.color; ctx.fill(); noShadow(ctx);
      ctx.strokeStyle = it.accent; ctx.lineWidth = 2.5 * s; ctx.stroke();
      ctx.fillStyle = contrast(it.color); ctx.textAlign = 'center'; ctx.fillText(it.text, X + w / 2, Y + dy); ctx.textAlign = 'left';
      break;
    }
    case 'co-new': {
      ctx.globalAlpha = eout; const r = 70 * s * (0.4 + 0.6 * ease(a.kin * 1.2)), n = 14;
      ctx.translate(X, Y); ctx.rotate((a.life * 30 - 12) * Math.PI / 180);
      shadow(ctx, s); ctx.beginPath();
      for (let i = 0; i < n * 2; i++) { const ang = (i / (n * 2)) * Math.PI * 2, rad = i % 2 ? r * 0.78 : r; ctx.lineTo(Math.cos(ang) * rad, Math.sin(ang) * rad); }
      ctx.closePath(); ctx.fillStyle = it.color; ctx.fill(); noShadow(ctx);
      ctx.strokeStyle = it.accent; ctx.lineWidth = 4 * s; ctx.stroke();
      ctx.fillStyle = contrast(it.color); ctx.font = font(900, 34 * s * (r / (70 * s))); ctx.textAlign = 'center'; ctx.fillText(it.text, 0, 2 * s);
      break;
    }
    // ---------------- title cards (full screen) ----------------
    default:
      drawTitleCardTpl(ctx, it, a, W, H, s, ein, eout);
  }
}

function drawTitleCardTpl(ctx: Ctx, it: TemplateItem, a: { kin: number; kout: number; life: number }, W: number, H: number, s: number, ein: number, eout: number) {
  const bgA = Math.min(1, a.kin * 2.2, a.kout * 2.2);
  ctx.globalAlpha = bgA;
  const tc = it.textColor ?? contrast(it.color);
  const cx = W / 2, cy = H / 2;
  const title = (px: number, y: number, color = tc, weight = 800) => { ctx.font = font(weight, px * s); ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.fillText(it.text, cx, y, W * 0.86); };
  const sub = (px: number, y: number, color = tc) => { ctx.font = font(500, px * s); ctx.fillStyle = color; ctx.textAlign = 'center'; ctx.fillText(it.sub ?? '', cx, y, W * 0.86); };
  const rise = (1 - ein) * 40 * s;
  switch (it.templateId) {
    case 'tc-split': {
      ctx.fillStyle = it.color; ctx.fillRect(0, 0, W * 0.5 * ein + W * 0.5 * (1 - eout) * 0, H);
      ctx.fillStyle = it.accent; ctx.fillRect(W - W * 0.5 * ein, 0, W * 0.5 * ein, H);
      ctx.globalAlpha = Math.min(ein, eout);
      ctx.font = font(800, 76 * s); ctx.fillStyle = contrast(it.color); ctx.textAlign = 'right'; ctx.fillText(it.text, W * 0.47, cy, W * 0.44);
      ctx.font = font(600, 40 * s); ctx.fillStyle = contrast(it.accent); ctx.textAlign = 'left'; ctx.fillText(it.sub ?? '', W * 0.53, cy, W * 0.42);
      break;
    }
    case 'tc-bold': {
      ctx.fillStyle = it.color; ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = Math.min(ein, eout); const sc = 1.3 - 0.3 * ein; ctx.translate(cx, cy); ctx.scale(sc, sc); ctx.translate(-cx, -cy);
      title(130, cy - 20 * s, contrast(it.color), 900);
      ctx.fillStyle = it.accent; ctx.fillRect(cx - 160 * s, cy + 60 * s, 320 * s, 14 * s);
      sub(40, cy + 120 * s, contrast(it.color));
      break;
    }
    case 'tc-gradient': {
      const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, it.color); g.addColorStop(1, '#14142b'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
      const rg = ctx.createRadialGradient(W * 0.75, H * 0.25, 0, W * 0.75, H * 0.25, Math.max(W, H) * 0.6); rg.addColorStop(0, alpha(it.accent, 0.55)); rg.addColorStop(1, alpha(it.accent, 0));
      ctx.fillStyle = rg; ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = Math.min(ein, eout); title(88, cy - 20 * s + rise, '#ffffff'); sub(38, cy + 60 * s + rise, 'rgba(255,255,255,0.85)');
      break;
    }
    case 'tc-chapter': {
      ctx.fillStyle = it.color; ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = Math.min(ein, eout);
      ctx.font = font(800, 30 * s); ctx.fillStyle = it.accent; ctx.textAlign = 'center'; ctx.fillText((it.sub ?? 'Chapter').toUpperCase(), cx, cy - 80 * s + rise);
      ctx.fillStyle = it.accent; ctx.fillRect(cx - 40 * s * ein, cy - 50 * s, 80 * s * ein, 5 * s);
      title(84, cy + 20 * s + rise, contrast(it.color));
      break;
    }
    case 'tc-frame': {
      ctx.fillStyle = it.color; ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = Math.min(ein, eout); const m = 60 * s;
      ctx.strokeStyle = it.accent; ctx.lineWidth = 6 * s; ctx.setLineDash([(W + H) * 2 * ein, 99999]); ctx.strokeRect(m, m, W - m * 2, H - m * 2); ctx.setLineDash([]);
      title(80, cy - 16 * s, it.accent); sub(36, cy + 60 * s, contrast(it.color));
      break;
    }
    case 'tc-stripe': {
      ctx.fillStyle = it.color; ctx.fillRect(0, 0, W, H);
      ctx.save(); ctx.translate(cx, cy); ctx.rotate(-0.35);
      for (let i = -8; i <= 8; i++) { ctx.fillStyle = i % 2 ? alpha(it.accent, 0.9) : alpha(it.accent, 0.0); ctx.fillRect(i * 80 * s - W, -H * 1.5 + (1 - ein) * H, 40 * s, H * 3); }
      ctx.restore();
      ctx.globalAlpha = Math.min(ein, eout);
      ctx.font = font(800, 84 * s); const tw = ctx.measureText(it.text).width;
      ctx.fillStyle = it.color; rr(ctx, cx - tw / 2 - 40 * s, cy - 80 * s, tw + 80 * s, 200 * s, 24 * s); ctx.fill();
      title(84, cy - 10 * s, contrast(it.color)); sub(36, cy + 70 * s, it.accent);
      break;
    }
    case 'tc-minimal': {
      ctx.fillStyle = it.color; ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = Math.min(ein, eout);
      ctx.font = font(600, 72 * s); ctx.fillStyle = it.accent; ctx.textAlign = 'center';
      const full = it.text, n = Math.ceil(full.length * Math.min(1, a.kin * 1.4));
      ctx.fillText(full.slice(0, n), cx, cy - 10 * s, W * 0.86);
      sub(32, cy + 60 * s, alpha(it.accent, 0.65));
      break;
    }
    case 'tc-quote': {
      ctx.fillStyle = it.color; ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = Math.min(ein, eout);
      ctx.font = font(900, 260 * s); ctx.fillStyle = alpha(it.accent, 0.25); ctx.textAlign = 'center'; ctx.fillText('“', cx, cy - 130 * s);
      ctx.font = `italic 700 ${64 * s}px Georgia, ${FONT_STACK}`; ctx.fillStyle = contrast(it.color); ctx.fillText(it.text, cx, cy + rise, W * 0.8);
      ctx.font = font(600, 34 * s); ctx.fillStyle = it.accent; ctx.fillText(it.sub ?? '', cx, cy + 80 * s + rise, W * 0.8);
      break;
    }
    case 'tc-blocks': {
      ctx.fillStyle = it.color; ctx.fillRect(0, 0, W, H);
      const cols = ['#ff8a3d', it.accent, '#3ddc97', '#ff5e7e'];
      cols.forEach((c, i) => { const kk = ease(a.kin * 1.6 - i * 0.15); ctx.fillStyle = c; ctx.fillRect(W * 0.08 + i * 70 * s, H * 0.18, 50 * s, (H * 0.64) * kk); });
      ctx.globalAlpha = Math.min(ein, eout);
      ctx.font = font(900, 84 * s); ctx.fillStyle = contrast(it.color); ctx.textAlign = 'left'; ctx.fillText(it.text, W * 0.08 + 320 * s, cy - 20 * s, W * 0.6);
      ctx.font = font(600, 36 * s); ctx.fillStyle = it.accent === it.color ? '#1c1a3d' : it.accent; ctx.fillText(it.sub ?? '', W * 0.08 + 320 * s, cy + 56 * s, W * 0.6);
      break;
    }
    case 'tc-center':
    default: {
      ctx.fillStyle = it.color; ctx.fillRect(0, 0, W, H);
      ctx.globalAlpha = Math.min(ein, eout);
      title(86, cy - 20 * s + rise, contrast(it.color));
      ctx.fillStyle = it.accent; ctx.fillRect(cx - 70 * s * ein, cy + 46 * s, 140 * s * ein, 7 * s);
      sub(38, cy + 104 * s + rise, alpha(contrast(it.color), 0.85));
    }
  }
}
