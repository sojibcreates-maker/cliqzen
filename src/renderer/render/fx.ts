// v1.3 drawing: spotlight, keystroke caps, device frames, kinetic captions. Shared by preview and export.
import type { Caption, CaptionStyle, DeviceFrame, EffectSettings } from '../../core/types';
import type { DeviceLayout, KeyCombo } from '../../core/effects';
import { kineticState, chunkWords, chunkAt, bigText } from '../../core/kinetic';
import { synthWords } from '../../core/transcript';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;
export const FONT_STACK = '"Noto Sans Bengali", "Segoe UI", "Nirmala UI", Inter, system-ui, sans-serif';

export function rr(ctx: Ctx, x: number, y: number, w: number, h: number, r: number) {
  const q = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath(); ctx.moveTo(x + q, y); ctx.arcTo(x + w, y, x + w, y + h, q); ctx.arcTo(x + w, y + h, x, y + h, q); ctx.arcTo(x, y + h, x, y, q); ctx.arcTo(x, y, x + w, y, q); ctx.closePath();
}

// ---------------- spotlight ----------------
export function drawSpotlight(ctx: Ctx, w: number, h: number, cx: number, cy: number, radius: number, dim: number, softness: number, k: number) {
  if (k <= 0 || dim <= 0) return;
  const inner = radius * Math.max(0.05, 1 - Math.max(0.05, softness));
  const g = ctx.createRadialGradient(cx, cy, inner, cx, cy, radius);
  const a = Math.max(0, Math.min(0.95, dim)) * k;
  g.addColorStop(0, 'rgba(8,6,20,0)');
  g.addColorStop(1, `rgba(8,6,20,${a})`);
  ctx.save();
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, w, h);
  ctx.restore();
}

// ---------------- keystroke overlay ----------------
const KEY_THEMES = {
  dark: { cap: '#1c1a3d', capEdge: '#0e0d22', text: '#ffffff', plus: 'rgba(255,255,255,0.7)', panel: 'rgba(20,18,40,0.55)' },
  light: { cap: '#ffffff', capEdge: '#d9cfbd', text: '#1c1a3d', plus: 'rgba(28,26,61,0.6)', panel: 'rgba(255,250,240,0.6)' },
  accent: { cap: '#ffb020', capEdge: '#c97800', text: '#3a2000', plus: 'rgba(255,255,255,0.85)', panel: 'rgba(28,26,61,0.5)' },
};
export function drawKeystrokes(ctx: Ctx, combo: KeyCombo, k: number, st: EffectSettings['keys'], w: number, h: number, scale: number) {
  const th = KEY_THEMES[st.style] ?? KEY_THEMES.dark;
  const fs = 34 * scale * st.size;
  const padX = fs * 0.55, capH = fs * 1.7, gap = fs * 0.45, radius = fs * 0.32;
  ctx.save();
  ctx.font = `700 ${fs}px Inter, ${FONT_STACK}`;
  ctx.textBaseline = 'middle'; ctx.textAlign = 'center';
  const parts = combo.shortcut ? combo.keys : [combo.label];
  const widths = parts.map((p) => Math.max(capH, ctx.measureText(p).width + padX * 2));
  const plusW = combo.shortcut ? ctx.measureText('+').width + gap * 2 : 0;
  const total = widths.reduce((a, b) => a + b, 0) + plusW * Math.max(0, parts.length - 1);
  const m = 46 * scale;
  let x0 = (w - total) / 2;
  let y0 = st.position === 'top' ? m + fs * 0.6 : h - m - capH - fs * 0.6;
  if (st.position === 'bottomLeft') x0 = m;
  if (st.position === 'bottomRight') x0 = w - m - total;
  const rise = (1 - k) * 18 * scale;
  ctx.globalAlpha = Math.max(0, Math.min(1, k));
  y0 += st.position === 'top' ? -rise : rise;
  // soft panel behind the caps
  rr(ctx, x0 - fs * 0.5, y0 - fs * 0.45, total + fs, capH + fs * 0.9 + fs * 0.12, fs * 0.6);
  ctx.fillStyle = th.panel; ctx.fill();
  let x = x0;
  parts.forEach((p, i) => {
    const cw = widths[i];
    // key cap: darker base for depth, then the face
    rr(ctx, x, y0 + fs * 0.12, cw, capH, radius); ctx.fillStyle = th.capEdge; ctx.fill();
    rr(ctx, x, y0, cw, capH, radius); ctx.fillStyle = th.cap; ctx.fill();
    ctx.fillStyle = th.text; ctx.fillText(p, x + cw / 2, y0 + capH / 2 + fs * 0.02);
    x += cw;
    if (combo.shortcut && i < parts.length - 1) { ctx.fillStyle = th.plus; ctx.fillText('+', x + plusW / 2, y0 + capH / 2); x += plusW; }
  });
  ctx.restore();
}

// ---------------- device frames ----------------
const DEV = {
  dark: { body: '#1d1b22', edge: '#3a3740', inner: '#0b0b0f', glare: 'rgba(255,255,255,0.06)', bar: '#2a2731', barTx: '#c9c4d6', field: '#3a3642' },
  light: { body: '#e9e5df', edge: '#c9c2b8', inner: '#0b0b0f', glare: 'rgba(255,255,255,0.35)', bar: '#f4f1ec', barTx: '#4a4560', field: '#ffffff' },
};
/** Bezel / body, drawn before the screen content. */
export function drawDeviceBack(ctx: Ctx, d: DeviceFrame, l: DeviceLayout, color: 'dark' | 'light', scale: number) {
  const c = DEV[color];
  const o = l.outer;
  ctx.save();
  ctx.shadowColor = 'rgba(10,6,30,0.35)'; ctx.shadowBlur = 50 * scale; ctx.shadowOffsetY = 18 * scale;
  if (d === 'laptop' && l.base) {
    // keyboard base: a thin slab wider than the lid with a notch for opening
    const b = l.base;
    ctx.beginPath();
    ctx.moveTo(b.x, b.y); ctx.lineTo(b.x + b.w, b.y);
    ctx.lineTo(b.x + b.w - b.h * 0.6, b.y + b.h); ctx.lineTo(b.x + b.h * 0.6, b.y + b.h); ctx.closePath();
    ctx.fillStyle = color === 'dark' ? '#2b2930' : '#d8d2c8'; ctx.fill();
  }
  rr(ctx, o.x, o.y, o.w, o.h, l.outerR);
  ctx.fillStyle = d === 'browser' ? c.bar : c.body; ctx.fill();
  ctx.restore();
  ctx.save();
  rr(ctx, o.x + 0.5, o.y + 0.5, o.w - 1, o.h - 1, l.outerR);
  ctx.lineWidth = Math.max(1, 2 * scale); ctx.strokeStyle = c.edge; ctx.stroke();
  if (d === 'laptop' && l.base) {
    const b = l.base;
    ctx.fillStyle = color === 'dark' ? '#18161c' : '#bfb7ab';
    rr(ctx, b.x + b.w * 0.42, b.y, b.w * 0.16, b.h * 0.35, b.h * 0.2); ctx.fill();
  }
  if (d === 'browser') {
    const barH = l.screen.y - o.y;
    const fs = barH * 0.3;
    // tabs strip + window buttons (Windows style: minimize, maximize, close on the right)
    ctx.fillStyle = c.field; rr(ctx, o.x + barH * 0.25, o.y + barH * 0.1, Math.min(o.w * 0.28, 320 * scale), barH * 0.38, barH * 0.12); ctx.fill();
    ctx.strokeStyle = c.barTx; ctx.lineWidth = Math.max(1, 1.6 * scale);
    const bx = o.x + o.w - barH * 0.35, by = o.y + barH * 0.28, s = barH * 0.1;
    ctx.beginPath(); ctx.moveTo(bx - s, by - s); ctx.lineTo(bx + s, by + s); ctx.moveTo(bx + s, by - s); ctx.lineTo(bx - s, by + s); ctx.stroke(); // close
    ctx.strokeRect(bx - barH * 0.5 - s, by - s, s * 2, s * 2); // maximize
    ctx.beginPath(); ctx.moveTo(bx - barH * 1.0 - s, by); ctx.lineTo(bx - barH * 1.0 + s, by); ctx.stroke(); // minimize
    // address field
    const fy = o.y + barH * 0.56, fh = barH * 0.34;
    ctx.fillStyle = c.field; rr(ctx, o.x + barH * 1.3, fy, o.w - barH * 2.6, fh, fh / 2); ctx.fill();
    // back / forward / reload glyphs
    ctx.beginPath(); const gy = fy + fh / 2, g = fh * 0.22;
    ctx.moveTo(o.x + barH * 0.35 + g, gy - g); ctx.lineTo(o.x + barH * 0.35, gy); ctx.lineTo(o.x + barH * 0.35 + g, gy + g);
    ctx.moveTo(o.x + barH * 0.75 - g, gy - g); ctx.lineTo(o.x + barH * 0.75, gy); ctx.lineTo(o.x + barH * 0.75 - g, gy + g); ctx.stroke();
    void fs;
  }
  ctx.restore();
}
/** Details drawn over the screen content: camera notch / punch hole, address text, glare. */
export function drawDeviceFront(ctx: Ctx, d: DeviceFrame, l: DeviceLayout, color: 'dark' | 'light', scale: number, url?: string) {
  const c = DEV[color], s = l.screen, o = l.outer;
  ctx.save();
  if (d === 'phone') {
    const r = Math.min(s.w, s.h) * 0.022;
    ctx.fillStyle = '#050507'; ctx.beginPath(); ctx.arc(s.x + s.w / 2, s.y + r * 2.4, r, 0, Math.PI * 2); ctx.fill();
  } else if (d === 'phoneNotch') {
    const w = s.w * 0.3, h = Math.min(s.w, s.h) * 0.045;
    ctx.fillStyle = '#050507'; rr(ctx, s.x + (s.w - w) / 2, s.y + h * 0.5, w, h, h / 2); ctx.fill();
  } else if (d === 'laptop') {
    ctx.fillStyle = '#050507'; ctx.beginPath(); ctx.arc(o.x + o.w / 2, o.y + (s.y - o.y) / 2, Math.max(1.5, (s.y - o.y) * 0.14), 0, Math.PI * 2); ctx.fill();
  } else if (d === 'tablet') {
    ctx.fillStyle = color === 'dark' ? '#050507' : '#9b948a'; ctx.beginPath(); ctx.arc(o.x + o.w / 2, o.y + (s.y - o.y) / 2, Math.max(1.5, (s.y - o.y) * 0.16), 0, Math.PI * 2); ctx.fill();
  } else if (d === 'browser' && url) {
    const barH = s.y - o.y, fy = o.y + barH * 0.56, fh = barH * 0.34;
    ctx.font = `500 ${fh * 0.52}px Inter, ${FONT_STACK}`; ctx.textBaseline = 'middle'; ctx.fillStyle = c.barTx;
    // padlock
    const lx = o.x + barH * 1.3 + fh * 0.55, ly = fy + fh / 2;
    ctx.strokeStyle = c.barTx; ctx.lineWidth = Math.max(1, 1.3 * scale);
    ctx.strokeRect(lx - fh * 0.14, ly - fh * 0.02, fh * 0.28, fh * 0.2);
    ctx.beginPath(); ctx.arc(lx, ly - fh * 0.04, fh * 0.1, Math.PI, 0); ctx.stroke();
    ctx.fillText(url, lx + fh * 0.4, ly, o.w - barH * 3.4);
  }
  if (d !== 'browser') {
    // faint glass reflection
    ctx.save(); rr(ctx, s.x, s.y, s.w, s.h, l.screenR); ctx.clip();
    const g = ctx.createLinearGradient(s.x, s.y, s.x + s.w * 0.6, s.y + s.h);
    g.addColorStop(0, c.glare); g.addColorStop(0.45, 'rgba(255,255,255,0)');
    ctx.fillStyle = g; ctx.fillRect(s.x, s.y, s.w, s.h); ctx.restore();
  }
  ctx.restore();
}

// ---------------- kinetic captions ----------------
const tiktokCache = new WeakMap<object, ReturnType<typeof chunkWords>>();
export function drawKineticCaption(ctx: Ctx, c: Caption, st: CaptionStyle, t: number, width: number, height: number, k: number) {
  const style = st.kinetic ?? 'none';
  const words = c.words?.length ? c.words : synthWords(c);
  const baseFs = st.fontSize * k * (style === 'tiktok' ? 1.55 : 1);
  ctx.save();
  ctx.textBaseline = 'middle'; ctx.textAlign = 'left';
  const font = (fs: number) => `800 ${fs}px "${st.font}", ${FONT_STACK}`;
  ctx.font = font(baseFs);
  let shown = words;
  if (style === 'tiktok') {
    let ch = tiktokCache.get(c);
    if (!ch) { ch = chunkWords(words); tiktokCache.set(c, ch); }
    const cur = chunkAt(ch, t); if (!cur) { ctx.restore(); return; }
    shown = cur;
  }
  const label = (w: { text: string }) => (style === 'tiktok' ? bigText(w.text) : w.text);
  const maxW = width * (style === 'tiktok' ? 0.8 : 0.84);
  // heavy outlines (TikTok style) need a wider gap so words don't run together
  const space = Math.max(ctx.measureText(' ').width, baseFs * 0.28) * (style === 'tiktok' ? 1.45 : 1);
  const lines: Array<typeof shown> = [[]];
  let lw = 0;
  for (const w of shown) {
    const ww = ctx.measureText(label(w)).width;
    if (lines[lines.length - 1].length && lw + space + ww > maxW) { lines.push([w]); lw = ww; } else { lines[lines.length - 1].push(w); lw += (lw ? space : 0) + ww; }
  }
  const lh = baseFs * 1.32;
  const blockH = lines.length * lh;
  const y0 = style === 'tiktok' ? height * 0.62 - blockH / 2 : st.position === 'top' ? 60 * k + baseFs * 0.3 : st.position === 'middle' ? (height - blockH) / 2 : height - blockH - 80 * k;
  // background panel for non-TikTok styles (TikTok uses a heavy outline instead)
  if (style !== 'tiktok' && st.bgOpacity > 0) {
    const widest = Math.max(...lines.map((l) => l.reduce((a, w) => a + ctx.measureText(label(w)).width, 0) + space * (l.length - 1)));
    ctx.globalAlpha = st.bgOpacity;
    rr(ctx, (width - widest) / 2 - baseFs * 0.5, y0 - baseFs * 0.28, widest + baseFs, blockH + baseFs * 0.56, baseFs * 0.3);
    ctx.fillStyle = st.bg; ctx.fill(); ctx.globalAlpha = 1;
  }
  lines.forEach((line, li) => {
    // lay the line out with each word at its animated scale, so a popping word pushes its neighbours aside
    const states = line.map((w) => kineticState(style, w, t));
    const widths = line.map((w) => ctx.measureText(label(w)).width);
    const total = widths.reduce((a, ww, i) => a + ww * Math.max(1, states[i].scale), 0) + space * (line.length - 1);
    let x = (width - total) / 2;
    const y = y0 + lh * (li + 0.5);
    line.forEach((w, i) => {
      const s = states[i];
      const txt = label(w);
      const ww = widths[i];
      const slot = ww * Math.max(1, s.scale);
      if (s.visible) {
        ctx.save();
        ctx.globalAlpha = s.alpha;
        const cx = x + slot / 2;
        ctx.translate(cx, y + s.dy * baseFs);
        ctx.scale(s.scale, s.scale);
        ctx.translate(-cx, -y);
        const tx = cx - ww / 2;
        if (style === 'tiktok') {
          ctx.lineJoin = 'round'; ctx.lineWidth = baseFs * 0.16; ctx.strokeStyle = '#0d0b1f';
          ctx.strokeText(txt, tx, y);
          ctx.fillStyle = s.active ? st.highlight : st.color;
          ctx.fillText(txt, tx, y);
        } else if (style === 'karaoke') {
          ctx.fillStyle = st.color; ctx.fillText(txt, tx, y);
          if (s.fill > 0) { ctx.save(); ctx.beginPath(); ctx.rect(tx, y - lh / 2, ww * s.fill, lh); ctx.clip(); ctx.fillStyle = st.highlight; ctx.fillText(txt, tx, y); ctx.restore(); }
        } else {
          ctx.fillStyle = s.active && st.wordHighlight ? st.highlight : st.color;
          ctx.fillText(txt, tx, y);
        }
        ctx.restore();
      }
      x += slot + space;
    });
  });
  ctx.restore();
}
