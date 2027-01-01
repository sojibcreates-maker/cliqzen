// v1.4 template art (core/templates14.ts): 30 drawing styles × colour sets, editable text / colours.
import type { TemplateItem } from '../../core/types';
import { template14ById } from '../../core/templates14';
import { rr, FONT_STACK } from './fx';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
type Anim = { kin: number; kout: number; k: number; life: number };
const ease = (k: number) => 1 - Math.pow(1 - Math.max(0, Math.min(1, k)), 3);
const back = (k: number) => { const c = 1.7; k = Math.max(0, Math.min(1, k)); return 1 + (c + 1) * Math.pow(k - 1, 3) + c * Math.pow(k - 1, 2); };
const font = (w: number, px: number) => `${w} ${px}px Inter, ${FONT_STACK}`;
function contrast(hex: string) { const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex); if (!m) return '#fff'; const [r, g, b] = [m[1], m[2], m[3]].map((x) => parseInt(x, 16)); return (r * 299 + g * 587 + b * 114) / 1000 > 150 ? '#14142b' : '#ffffff'; }
function alpha(hex: string, a: number) { const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex); if (!m) return `rgba(0,0,0,${a})`; return `rgba(${parseInt(m[1], 16)},${parseInt(m[2], 16)},${parseInt(m[3], 16)},${a})`; }
const sh = (ctx: Ctx, s: number, a = 0.3) => { ctx.shadowColor = `rgba(10,6,30,${a})`; ctx.shadowBlur = 24 * s; ctx.shadowOffsetY = 8 * s; };
const nosh = (ctx: Ctx) => { ctx.shadowColor = 'transparent'; ctx.shadowBlur = 0; ctx.shadowOffsetY = 0; };
const tw = (ctx: Ctx, t: string, f: string) => { ctx.font = f; return ctx.measureText(t).width; };

export const isTemplate14 = (id: string) => id.startsWith('x-');
export function drawTemplate14(ctx: Ctx, it: TemplateItem, a: Anim, W: number, H: number, s: number) {
  const def = template14ById(it.templateId); const style = def?.style ?? 'slant';
  const ein = ease(a.kin), eout = ease(a.kout), k = Math.min(ein, eout);
  const X = it.x * W, Y = it.y * H, tc = it.textColor ?? contrast(it.color), sub = it.sub ?? '';
  ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  switch (style) {
    // ---------- lower thirds ----------
    case 'slant': {
      const w = Math.max(tw(ctx, it.text, font(800, 44 * s)), tw(ctx, sub, font(600, 26 * s))) + 90 * s, h = 112 * s, sk = 28 * s;
      ctx.globalAlpha = eout; sh(ctx, s); ctx.beginPath(); ctx.moveTo(X + sk, Y - h / 2); ctx.lineTo(X + sk + w * ein, Y - h / 2); ctx.lineTo(X + w * ein, Y + h / 2); ctx.lineTo(X, Y + h / 2); ctx.closePath(); ctx.fillStyle = it.color; ctx.fill(); nosh(ctx);
      ctx.fillStyle = it.accent; ctx.beginPath(); ctx.moveTo(X + sk - 18 * s, Y - h / 2); ctx.lineTo(X + sk - 4 * s, Y - h / 2); ctx.lineTo(X - 4 * s, Y + h / 2); ctx.lineTo(X - 18 * s, Y + h / 2); ctx.closePath(); ctx.fill();
      ctx.globalAlpha = k; ctx.fillStyle = tc; ctx.font = font(800, 44 * s); ctx.fillText(it.text, X + 44 * s, Y - 16 * s); ctx.fillStyle = it.accent; ctx.font = font(600, 26 * s); ctx.fillText(sub, X + 38 * s, Y + 28 * s); break;
    }
    case 'glassCard': {
      const w = Math.max(tw(ctx, it.text, font(700, 40 * s)), tw(ctx, sub, font(500, 26 * s))) + 80 * s, h = 116 * s, dy = (1 - ein) * 40 * s;
      ctx.globalAlpha = k; sh(ctx, s, 0.25); rr(ctx, X, Y - h / 2 + dy, w, h, 22 * s); ctx.fillStyle = alpha(it.color, 0.55); ctx.fill(); nosh(ctx); ctx.lineWidth = 2 * s; ctx.strokeStyle = alpha('#ffffff', 0.7); ctx.stroke();
      ctx.fillStyle = it.accent; rr(ctx, X + 22 * s, Y - 26 * s + dy, 8 * s, 52 * s, 4 * s); ctx.fill();
      ctx.fillStyle = tc; ctx.font = font(700, 40 * s); ctx.fillText(it.text, X + 46 * s, Y - 14 * s + dy); ctx.globalAlpha = k * 0.8; ctx.font = font(500, 26 * s); ctx.fillText(sub, X + 46 * s, Y + 26 * s + dy); break;
    }
    case 'neonLine': {
      const w = tw(ctx, it.text, font(700, 42 * s)) + 60 * s;
      ctx.globalAlpha = eout; ctx.strokeStyle = it.accent; ctx.lineWidth = 4 * s; ctx.shadowColor = it.accent; ctx.shadowBlur = 18 * s;
      ctx.beginPath(); ctx.moveTo(X, Y + 30 * s); ctx.lineTo(X + w * ein, Y + 30 * s); ctx.stroke(); nosh(ctx);
      ctx.globalAlpha = k; ctx.fillStyle = '#ffffff'; ctx.shadowColor = it.accent; ctx.shadowBlur = 12 * s; ctx.font = font(700, 42 * s); ctx.fillText(it.text, X, Y - 8 * s); nosh(ctx);
      ctx.fillStyle = it.accent; ctx.font = font(600, 24 * s); ctx.fillText(sub.toUpperCase(), X, Y + 62 * s); break;
    }
    case 'boxStack': {
      const w1 = tw(ctx, it.text, font(800, 40 * s)) + 40 * s, w2 = tw(ctx, sub, font(600, 26 * s)) + 32 * s;
      ctx.globalAlpha = eout; sh(ctx, s, 0.2); ctx.fillStyle = it.color; ctx.fillRect(X, Y - 60 * s, w1 * ein, 64 * s); ctx.fillStyle = it.accent; ctx.fillRect(X, Y + 4 * s, w2 * Math.max(0, ease(a.kin * 1.3 - 0.3)), 48 * s); nosh(ctx);
      ctx.globalAlpha = k; ctx.fillStyle = contrast(it.color); ctx.font = font(800, 40 * s); ctx.fillText(it.text, X + 20 * s, Y - 28 * s); ctx.fillStyle = contrast(it.accent); ctx.font = font(600, 26 * s); ctx.fillText(sub, X + 16 * s, Y + 28 * s); break;
    }
    case 'gradBar': {
      const w = Math.max(tw(ctx, it.text, font(800, 42 * s)), tw(ctx, sub, font(500, 26 * s))) + 70 * s, h = 110 * s;
      const g = ctx.createLinearGradient(X, 0, X + w, 0); g.addColorStop(0, it.color); g.addColorStop(1, it.accent);
      ctx.globalAlpha = eout; sh(ctx, s); rr(ctx, X, Y - h / 2, w * ein, h, h / 2); ctx.fillStyle = g; ctx.fill(); nosh(ctx);
      ctx.save(); rr(ctx, X, Y - h / 2, w * ein, h, h / 2); ctx.clip(); ctx.fillStyle = '#fff'; ctx.font = font(800, 42 * s); ctx.fillText(it.text, X + 40 * s, Y - 14 * s); ctx.globalAlpha = eout * 0.85; ctx.font = font(500, 26 * s); ctx.fillText(sub, X + 40 * s, Y + 26 * s); ctx.restore(); break;
    }
    case 'avatar': {
      const r = 50 * s, w = Math.max(tw(ctx, it.text, font(800, 38 * s)), tw(ctx, sub, font(500, 24 * s))) + r * 2 + 60 * s;
      ctx.globalAlpha = k; sh(ctx, s); rr(ctx, X, Y - r - 8 * s, w * ein, r * 2 + 16 * s, r + 8 * s); ctx.fillStyle = it.color; ctx.fill(); nosh(ctx);
      ctx.save(); ctx.translate(X + r + 8 * s, Y); ctx.scale(back(a.kin), back(a.kin)); ctx.beginPath(); ctx.arc(0, 0, r, 0, Math.PI * 2); ctx.fillStyle = it.accent; ctx.fill();
      ctx.fillStyle = contrast(it.accent); ctx.font = font(800, 40 * s); ctx.textAlign = 'center'; ctx.fillText(it.text.trim().charAt(0).toUpperCase(), 0, 2 * s); ctx.restore(); ctx.textAlign = 'left';
      ctx.fillStyle = tc; ctx.font = font(800, 38 * s); ctx.fillText(it.text, X + r * 2 + 34 * s, Y - 14 * s); ctx.globalAlpha = k * 0.75; ctx.font = font(500, 24 * s); ctx.fillText(sub, X + r * 2 + 34 * s, Y + 22 * s); break;
    }
    case 'ticker': {
      const h = 64 * s, y0 = H - h - 20 * s + (1 - ein) * 90 * s; ctx.globalAlpha = eout;
      ctx.fillStyle = it.color; ctx.fillRect(0, y0, 260 * s, h); ctx.fillStyle = 'rgba(12,12,24,0.88)'; ctx.fillRect(260 * s, y0, W - 260 * s, h);
      ctx.fillStyle = it.accent; ctx.font = font(900, 30 * s); ctx.fillText('LIVE', 60 * s, y0 + h / 2);
      ctx.save(); ctx.beginPath(); ctx.rect(260 * s, y0, W - 260 * s, h); ctx.clip(); ctx.fillStyle = '#fff'; ctx.font = font(600, 30 * s);
      const msg = `${it.text}  •  ${sub}  •  `; const mw = tw(ctx, msg, font(600, 30 * s)); const off = (a.life * 3 * mw) % mw; for (let x = 280 * s - off; x < W; x += mw) ctx.fillText(msg, x, y0 + h / 2); ctx.restore(); break;
    }
    case 'bracket': {
      const w = Math.max(tw(ctx, it.text, font(800, 42 * s)), tw(ctx, sub, font(500, 26 * s))) + 60 * s, h = 110 * s, b = 22 * s * ein;
      ctx.globalAlpha = k; ctx.strokeStyle = it.accent; ctx.lineWidth = 5 * s;
      ctx.beginPath(); ctx.moveTo(X + b, Y - h / 2); ctx.lineTo(X, Y - h / 2); ctx.lineTo(X, Y + h / 2); ctx.lineTo(X + b, Y + h / 2); ctx.moveTo(X + w - b, Y - h / 2); ctx.lineTo(X + w, Y - h / 2); ctx.lineTo(X + w, Y + h / 2); ctx.lineTo(X + w - b, Y + h / 2); ctx.stroke();
      ctx.fillStyle = it.color; ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 8 * s; ctx.font = font(800, 42 * s); ctx.fillText(it.text, X + 30 * s, Y - 14 * s); ctx.font = font(500, 26 * s); ctx.fillStyle = it.accent; ctx.fillText(sub, X + 30 * s, Y + 28 * s); nosh(ctx); break;
    }
    // ---------- callouts ----------
    case 'arrowNote': {
      const w = tw(ctx, it.text, font(700, 34 * s)) + 48 * s, h = 64 * s;
      ctx.globalAlpha = k; ctx.save(); ctx.translate(X, Y); ctx.scale(back(a.kin), back(a.kin)); sh(ctx, s); rr(ctx, 0, -h / 2, w, h, 16 * s); ctx.fillStyle = it.color; ctx.fill(); nosh(ctx);
      ctx.strokeStyle = it.accent; ctx.lineWidth = 5 * s; ctx.lineCap = 'round'; ctx.beginPath(); ctx.moveTo(-10 * s, 10 * s); ctx.quadraticCurveTo(-70 * s, 20 * s, -110 * s, 90 * s); ctx.stroke(); ctx.beginPath(); ctx.moveTo(-110 * s, 90 * s); ctx.lineTo(-112 * s, 62 * s); ctx.moveTo(-110 * s, 90 * s); ctx.lineTo(-86 * s, 80 * s); ctx.stroke();
      ctx.fillStyle = tc; ctx.font = font(700, 34 * s); ctx.fillText(it.text, 24 * s, 0); ctx.restore(); break;
    }
    case 'numberDot': {
      const w = tw(ctx, it.text, font(700, 32 * s)) + 110 * s, h = 70 * s;
      ctx.globalAlpha = k; ctx.save(); ctx.translate(X, Y); sh(ctx, s); rr(ctx, 0, -h / 2, w * ein, h, h / 2); ctx.fillStyle = '#ffffff'; ctx.fill(); nosh(ctx);
      ctx.beginPath(); ctx.arc(h / 2, 0, h / 2 - 6 * s, 0, Math.PI * 2); ctx.fillStyle = it.color; ctx.fill(); ctx.fillStyle = it.accent; ctx.font = font(900, 32 * s); ctx.textAlign = 'center'; ctx.fillText(String((parseInt(it.templateId.slice(-1), 10) || 1) % 9 || 1), h / 2, 2 * s); ctx.textAlign = 'left';
      ctx.fillStyle = '#14142b'; ctx.font = font(700, 32 * s); ctx.fillText(it.text, h + 14 * s, 0); ctx.restore(); break;
    }
    case 'glassTip': {
      const w = tw(ctx, it.text, font(600, 30 * s)) + 90 * s, h = 64 * s, dy = (1 - ein) * -30 * s;
      ctx.globalAlpha = k; rr(ctx, X, Y - h / 2 + dy, w, h, 18 * s); ctx.fillStyle = 'rgba(255,255,255,0.6)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 2 * s; ctx.stroke();
      ctx.beginPath(); ctx.arc(X + 34 * s, Y + dy, 14 * s, 0, Math.PI * 2); ctx.fillStyle = it.accent; ctx.fill(); ctx.fillStyle = '#fff'; ctx.font = font(900, 18 * s); ctx.textAlign = 'center'; ctx.fillText('i', X + 34 * s, Y + dy + 1 * s); ctx.textAlign = 'left';
      ctx.fillStyle = '#14142b'; ctx.font = font(600, 30 * s); ctx.fillText(it.text, X + 60 * s, Y + dy); break;
    }
    case 'neonBox': {
      const w = tw(ctx, it.text, font(700, 36 * s)) + 60 * s, h = 76 * s; const fl = a.life < 0.15 ? (Math.floor(a.life * 80) % 2) : 1;
      ctx.globalAlpha = k * fl; ctx.strokeStyle = it.accent; ctx.lineWidth = 4 * s; ctx.shadowColor = it.accent; ctx.shadowBlur = 20 * s; rr(ctx, X, Y - h / 2, w, h, 12 * s); ctx.fillStyle = alpha(it.color, 0.7); ctx.fill(); ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = font(700, 36 * s); ctx.fillText(it.text, X + 30 * s, Y); nosh(ctx); break;
    }
    case 'handDrawn': {
      const r = 80 * s; ctx.globalAlpha = eout; ctx.strokeStyle = it.accent; ctx.lineWidth = 6 * s; ctx.lineCap = 'round';
      ctx.beginPath(); const end = Math.PI * 2.15 * ein; for (let t = 0; t <= end; t += 0.08) { const rr2 = r * (1 + 0.06 * Math.sin(t * 3)); ctx.lineTo(X + Math.cos(t - 1) * rr2 * 1.3, Y + Math.sin(t - 1) * rr2); } ctx.stroke();
      ctx.globalAlpha = k; ctx.fillStyle = it.accent; ctx.font = font(800, 38 * s); ctx.shadowColor = 'rgba(0,0,0,0.35)'; ctx.shadowBlur = 6 * s; ctx.fillText(it.text, X + r * 1.45, Y - r * 0.9); nosh(ctx); break;
    }
    case 'emojiPop': {
      ctx.globalAlpha = eout; ctx.save(); ctx.translate(X, Y); ctx.rotate(-0.12); ctx.scale(back(a.kin), back(a.kin));
      const w = tw(ctx, it.text, font(900, 54 * s)) + 60 * s, h = 96 * s; ctx.beginPath(); for (let i = 0; i < 24; i++) { const rr2 = i % 2 ? 0.86 : 1, ang = (i / 24) * Math.PI * 2; ctx.lineTo(Math.cos(ang) * w * 0.62 * rr2, Math.sin(ang) * h * 0.75 * rr2); } ctx.closePath();
      sh(ctx, s); ctx.fillStyle = it.color; ctx.fill(); nosh(ctx); ctx.fillStyle = it.accent; ctx.font = font(900, 54 * s); ctx.textAlign = 'center'; ctx.fillText(it.text, 0, 4 * s); ctx.restore(); ctx.textAlign = 'left'; break;
    }
    // ---------- titles / intros (full screen) ----------
    case 'bigType': case 'gradTitle': case 'neonTitle': case 'glassTitle': case 'episode': case 'typeOn': case 'circleReveal': {
      const cx = W / 2, cy = H / 2; ctx.globalAlpha = eout; ctx.textAlign = 'center';
      if (style === 'circleReveal') { ctx.beginPath(); ctx.arc(cx, cy, Math.hypot(W, H) * 0.55 * ein, 0, Math.PI * 2); ctx.fillStyle = it.color; ctx.fill(); }
      else if (style === 'gradTitle') { const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, it.color); g.addColorStop(1, it.accent); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H); }
      else if (style === 'glassTitle') { ctx.fillStyle = it.color; ctx.fillRect(0, 0, W, H); ctx.fillStyle = alpha(it.accent, 0.5); ctx.filter = `blur(${Math.round(60 * s)}px)`; ctx.beginPath(); ctx.arc(W * 0.3, H * 0.35, 260 * s, 0, Math.PI * 2); ctx.fill(); ctx.fillStyle = alpha('#ff8a3d', 0.45); ctx.beginPath(); ctx.arc(W * 0.7, H * 0.65, 240 * s, 0, Math.PI * 2); ctx.fill(); ctx.filter = 'none'; rr(ctx, cx - 520 * s, cy - 170 * s, 1040 * s, 340 * s, 40 * s); ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.fill(); ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 2 * s; ctx.stroke(); }
      else { ctx.fillStyle = it.color; ctx.fillRect(0, 0, W, H); }
      const tcol = style === 'glassTitle' ? '#14142b' : style === 'gradTitle' ? '#ffffff' : contrast(it.color);
      const rise = (1 - ein) * 50 * s; ctx.globalAlpha = k;
      if (style === 'neonTitle') { ctx.fillStyle = '#fff'; ctx.shadowColor = it.accent; ctx.shadowBlur = 30 * s; ctx.font = font(900, 96 * s); ctx.fillText(it.text, cx, cy - 20 * s + rise); ctx.strokeStyle = it.accent; ctx.lineWidth = 3 * s; ctx.strokeText(it.text, cx, cy - 20 * s + rise); nosh(ctx); ctx.fillStyle = it.accent; ctx.font = font(600, 36 * s); ctx.fillText(sub, cx, cy + 70 * s); }
      else if (style === 'episode') { ctx.fillStyle = it.accent; rr(ctx, cx - 90 * s, cy - 150 * s + rise, 180 * s, 60 * s, 30 * s); ctx.fill(); ctx.fillStyle = contrast(it.accent); ctx.font = font(800, 30 * s); ctx.fillText(sub, cx, cy - 120 * s + rise); ctx.fillStyle = tcol; ctx.font = font(900, 90 * s); ctx.fillText(it.text, cx, cy + 10 * s + rise); }
      else if (style === 'typeOn') { const n = Math.floor(sub.length * Math.min(1, a.life * 2.2)); ctx.textAlign = 'left'; ctx.font = font(600, 54 * s); const full = tw(ctx, sub, font(600, 54 * s)); ctx.fillStyle = it.accent; ctx.font = `600 ${54 * s}px "JetBrains Mono", monospace`; ctx.fillText(sub.slice(0, n) + (Math.floor(a.life * 12) % 2 ? '▌' : ' '), cx - full / 2, cy - 40 * s); ctx.fillStyle = '#fff'; ctx.font = font(800, 60 * s); ctx.textAlign = 'center'; ctx.globalAlpha = k * Math.min(1, Math.max(0, a.life * 3 - 1)); ctx.fillText(it.text, cx, cy + 60 * s); }
      else { const big = style === 'bigType' ? 130 : 96; ctx.fillStyle = tcol; ctx.font = font(900, big * s); ctx.fillText(it.text, cx, cy - 20 * s + rise); ctx.fillStyle = style === 'bigType' ? it.accent : alpha(tcol, 0.85); ctx.font = font(600, 38 * s); ctx.fillText(sub, cx, cy + big * 0.55 * s + 20 * s + rise); if (style === 'bigType') { ctx.fillStyle = it.accent; ctx.fillRect(cx - 120 * s * ein, cy - big * 0.75 * s - 10 * s, 240 * s * ein, 10 * s); } }
      ctx.textAlign = 'left'; break;
    }
    // ---------- outros / CTA ----------
    case 'subscribe': {
      const w = tw(ctx, it.text.toUpperCase(), font(800, 40 * s)) + 120 * s, h = 90 * s, cx = X - w / 2; ctx.globalAlpha = eout;
      ctx.save(); ctx.translate(X, Y); ctx.scale(back(a.kin), back(a.kin)); ctx.translate(-X, -Y);
      const pressed = a.life > 0.45 && a.life < 0.55; const clicked = a.life > 0.5;
      sh(ctx, s); rr(ctx, cx, Y - h / 2, w, h, 14 * s); ctx.fillStyle = clicked ? '#9ca3af' : it.accent; ctx.fill(); nosh(ctx);
      ctx.fillStyle = '#fff'; ctx.font = font(800, 40 * s); ctx.textAlign = 'center'; ctx.fillText(clicked ? 'SUBSCRIBED' : it.text.toUpperCase(), X, Y + (pressed ? 3 * s : 0)); ctx.textAlign = 'left';
      ctx.fillStyle = contrast(it.color) === '#14142b' ? '#ffffff' : '#ffffff'; ctx.font = font(500, 28 * s); ctx.textAlign = 'center'; ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 6 * s; ctx.fillText(sub, X, Y + h * 0.95); nosh(ctx); ctx.textAlign = 'left';
      // little cursor that clicks the button
      const p = Math.min(1, a.life / 0.45); ctx.fillStyle = '#fff'; ctx.strokeStyle = '#111'; ctx.lineWidth = 2 * s; const mx = X + w * 0.7 * (1 - p) + 20 * s, my = Y + 120 * s * (1 - p) + 10 * s;
      ctx.beginPath(); ctx.moveTo(mx, my); ctx.lineTo(mx, my + 34 * s); ctx.lineTo(mx + 9 * s, my + 26 * s); ctx.lineTo(mx + 16 * s, my + 40 * s); ctx.lineTo(mx + 22 * s, my + 37 * s); ctx.lineTo(mx + 15 * s, my + 24 * s); ctx.lineTo(mx + 26 * s, my + 24 * s); ctx.closePath(); ctx.fill(); ctx.stroke(); ctx.restore(); break;
    }
    case 'endCard': {
      ctx.globalAlpha = eout; ctx.fillStyle = it.color; ctx.fillRect(0, 0, W, H); ctx.textAlign = 'center'; ctx.globalAlpha = k; const rise = (1 - ein) * 40 * s;
      ctx.fillStyle = contrast(it.color); ctx.font = font(900, 84 * s); ctx.fillText(it.text, W / 2, H * 0.3 + rise); ctx.fillStyle = it.accent; ctx.font = font(600, 34 * s); ctx.fillText(sub, W / 2, H * 0.3 + 70 * s + rise);
      for (let i = 0; i < 2; i++) { const bx = W / 2 + (i ? 40 * s : -600 * s), by = H * 0.48; ctx.globalAlpha = k * ease(a.kin * 1.4 - 0.2 - i * 0.2); rr(ctx, bx, by, 560 * s, 315 * s, 22 * s); ctx.fillStyle = alpha(contrast(it.color), 0.12); ctx.fill(); ctx.strokeStyle = it.accent; ctx.lineWidth = 3 * s; ctx.stroke(); ctx.fillStyle = contrast(it.color); ctx.font = font(700, 30 * s); ctx.fillText(i ? 'Best video' : 'Next video', bx + 280 * s, by + 158 * s); }
      ctx.textAlign = 'left'; break;
    }
    case 'likeBell': {
      const cx = X, cy = Y; ctx.globalAlpha = eout; const items = [['👍', 'Like'], ['🔔', 'Bell'], ['↗', 'Share']] as const;
      for (let i = 0; i < 3; i++) { const e = back(a.kin * 1.5 - i * 0.2); const bx = cx + (i - 1) * 170 * s; ctx.save(); ctx.translate(bx, cy); ctx.scale(Math.max(0, e), Math.max(0, e)); sh(ctx, s); ctx.beginPath(); ctx.arc(0, 0, 62 * s, 0, Math.PI * 2); ctx.fillStyle = i === 1 && a.life > 0.5 ? it.accent : it.color; ctx.fill(); nosh(ctx); ctx.strokeStyle = it.accent; ctx.lineWidth = 4 * s; ctx.stroke();
        ctx.fillStyle = i === 1 && a.life > 0.5 ? contrast(it.accent) : it.accent; ctx.lineWidth = 5 * s; ctx.strokeStyle = ctx.fillStyle as string;
        if (i === 0) { ctx.fillRect(-26 * s, -4 * s, 12 * s, 30 * s); rr(ctx, -10 * s, -6 * s, 36 * s, 32 * s, 6 * s); ctx.fill(); ctx.beginPath(); ctx.moveTo(-8 * s, -6 * s); ctx.lineTo(4 * s, -30 * s); ctx.lineTo(12 * s, -26 * s); ctx.lineTo(8 * s, -6 * s); ctx.fill(); }
        else if (i === 1) { ctx.beginPath(); ctx.moveTo(-24 * s, 16 * s); ctx.quadraticCurveTo(-20 * s, -28 * s, 0, -28 * s); ctx.quadraticCurveTo(20 * s, -28 * s, 24 * s, 16 * s); ctx.closePath(); ctx.fill(); ctx.beginPath(); ctx.arc(0, 22 * s, 6 * s, 0, Math.PI * 2); ctx.fill(); }
        else { ctx.beginPath(); ctx.moveTo(-18 * s, 18 * s); ctx.lineTo(18 * s, -18 * s); ctx.moveTo(0, -18 * s); ctx.lineTo(18 * s, -18 * s); ctx.lineTo(18 * s, 0); ctx.stroke(); }
        ctx.restore(); void items; }
      ctx.globalAlpha = k; ctx.textAlign = 'center'; ctx.fillStyle = '#fff'; ctx.shadowColor = 'rgba(0,0,0,0.5)'; ctx.shadowBlur = 8 * s; ctx.font = font(800, 40 * s); ctx.fillText(it.text, cx, cy + 120 * s); ctx.font = font(500, 26 * s); ctx.fillText(sub, cx, cy + 162 * s); nosh(ctx); ctx.textAlign = 'left'; break;
    }
    case 'followCta': {
      const w = Math.max(tw(ctx, it.text, font(900, 52 * s)), tw(ctx, sub, font(600, 30 * s))) + 100 * s, h = 170 * s; ctx.globalAlpha = eout;
      ctx.save(); ctx.translate(X, Y); ctx.rotate(-0.04); ctx.scale(back(a.kin), back(a.kin)); sh(ctx, s); rr(ctx, -w / 2, -h / 2, w, h, 30 * s); ctx.fillStyle = it.color; ctx.fill(); nosh(ctx);
      ctx.fillStyle = it.accent; ctx.textAlign = 'center'; ctx.font = font(900, 52 * s); ctx.fillText(it.text, 0, -20 * s); ctx.font = font(600, 30 * s); ctx.globalAlpha = eout * 0.85; ctx.fillText(sub, 0, 40 * s); ctx.restore(); ctx.textAlign = 'left'; break;
    }
    // ---------- social handles ----------
    case 'handle': case 'handleStack': {
      const label = sub; const w = tw(ctx, it.text, font(700, 34 * s)) + (style === 'handleStack' ? tw(ctx, label, font(500, 22 * s)) * 0 : 0) + 120 * s, h = 76 * s;
      ctx.globalAlpha = k; const dx = (1 - ein) * -80 * s; sh(ctx, s, 0.25); rr(ctx, X + dx, Y - h / 2, Math.max(w, tw(ctx, label, font(500, 22 * s)) + 110 * s), h, h / 2); ctx.fillStyle = it.color; ctx.fill(); nosh(ctx);
      ctx.beginPath(); ctx.arc(X + dx + h / 2, Y, h / 2 - 8 * s, 0, Math.PI * 2); ctx.fillStyle = it.accent; ctx.fill();
      ctx.fillStyle = '#fff'; ctx.font = font(900, 24 * s); ctx.textAlign = 'center'; const glyph = /YouTube/.test(label) && style === 'handle' ? '▶' : /TikTok/.test(label) && style === 'handle' ? '♪' : /Instagram/.test(label) && style === 'handle' ? '◎' : /Facebook/.test(label) && style === 'handle' ? 'f' : '@'; ctx.fillText(glyph, X + dx + h / 2, Y + 1 * s); ctx.textAlign = 'left';
      ctx.fillStyle = contrast(it.color); ctx.font = font(700, 30 * s); ctx.fillText(it.text, X + dx + h + 6 * s, Y - 10 * s); ctx.globalAlpha = k * 0.7; ctx.font = font(500, 20 * s); ctx.fillText(label, X + dx + h + 6 * s, Y + 18 * s); break;
    }
    // ---------- progress bars (life = progress) ----------
    case 'progressBar': case 'progressGlow': {
      const h = 14 * s, y = Y * H / H; ctx.globalAlpha = k; ctx.fillStyle = alpha(it.color, 0.5); ctx.fillRect(0, y * 1 - h, W, h);
      if (style === 'progressGlow') { ctx.shadowColor = it.accent; ctx.shadowBlur = 16 * s; }
      ctx.fillStyle = it.accent; ctx.fillRect(0, y - h, W * a.life, h); nosh(ctx); ctx.beginPath(); ctx.arc(W * a.life, y - h / 2, h, 0, Math.PI * 2); ctx.fill(); break;
    }
    case 'progressSteps': {
      const n = 5, gap = 120 * s, x0 = W / 2 - gap * (n - 1) / 2, y = Y - 30 * s, cur = Math.floor(a.life * n); ctx.globalAlpha = k;
      ctx.strokeStyle = alpha(it.color, 0.7); ctx.lineWidth = 6 * s; ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x0 + gap * (n - 1), y); ctx.stroke(); ctx.strokeStyle = it.accent; ctx.beginPath(); ctx.moveTo(x0, y); ctx.lineTo(x0 + gap * (n - 1) * a.life, y); ctx.stroke();
      for (let i = 0; i < n; i++) { ctx.beginPath(); ctx.arc(x0 + i * gap, y, 16 * s, 0, Math.PI * 2); ctx.fillStyle = i <= cur ? it.accent : it.color; ctx.fill(); ctx.strokeStyle = it.accent; ctx.lineWidth = 3 * s; ctx.stroke(); }
      break;
    }
  }
}
