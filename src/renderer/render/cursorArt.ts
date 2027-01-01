// Cliqzen's own cursor artwork, drawn with canvas paths (no bitmap assets).
import type { CursorStyle } from '../../core/types';

type Ctx = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

// Arrow outline in a 24-unit box, tip at (0,0).
const ARROW: Array<[number, number]> = [
  [0, 0], [0, 18.5], [4.6, 14.4], [7.6, 21.2], [10.6, 19.9], [7.7, 13.2], [13.6, 13.2],
];

function arrowPath(ctx: Ctx) {
  ctx.beginPath();
  ctx.moveTo(ARROW[0][0], ARROW[0][1]);
  for (let i = 1; i < ARROW.length; i++) ctx.lineTo(ARROW[i][0], ARROW[i][1]);
  ctx.closePath();
}

/** Pointer: a rounded "pin" with a tip at (0,0), tilted like an arrow. */
function pointerPath(ctx: Ctx) {
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.bezierCurveTo(2, 6, 6, 9.5, 11.5, 11);
  ctx.bezierCurveTo(16, 12.3, 16.5, 17.5, 12.5, 19.5);
  ctx.bezierCurveTo(8.5, 21.5, 4, 18.5, 2.5, 14);
  ctx.bezierCurveTo(1, 9.8, 0.3, 5, 0, 0);
  ctx.closePath();
}

/**
 * Draw a cursor with its hotspot at (x, y). `size` is the pixel height of the art (~24 units scaled).
 * `press` 0..1 squashes it slightly around a click.
 */
export function drawCursor(ctx: Ctx, style: CursorStyle, x: number, y: number, size: number, press = 0, alpha = 1) {
  const s = (size / 24) * (1 - press * 0.12);
  ctx.save();
  ctx.globalAlpha *= alpha;
  ctx.translate(x, y);
  ctx.scale(s, s);
  ctx.lineJoin = 'round';
  ctx.lineCap = 'round';
  switch (style) {
    case 'arrow':
    case 'arrowLight': {
      const dark = style === 'arrow';
      ctx.shadowColor = 'rgba(0,0,0,0.35)';
      ctx.shadowBlur = 3 * (1 / s) * (size / 24);
      ctx.shadowOffsetY = 1.2 * (size / 24);
      arrowPath(ctx);
      ctx.fillStyle = dark ? '#16162a' : '#ffffff';
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.lineWidth = 1.7;
      ctx.strokeStyle = dark ? '#ffffff' : '#16162a';
      ctx.stroke();
      break;
    }
    case 'pointer': {
      ctx.shadowColor = 'rgba(0,0,0,0.35)';
      ctx.shadowBlur = 4;
      ctx.shadowOffsetY = 1.2;
      pointerPath(ctx);
      const g = ctx.createLinearGradient(0, 0, 14, 20);
      g.addColorStop(0, '#6d5cf5');
      g.addColorStop(1, '#3b32b8');
      ctx.fillStyle = g;
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.lineWidth = 1.6;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(10.2, 15, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = '#ffb020';
      ctx.fill();
      break;
    }
    case 'dot': {
      ctx.shadowColor = 'rgba(0,0,0,0.3)';
      ctx.shadowBlur = 4;
      ctx.beginPath();
      ctx.arc(0, 0, 7, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(255,176,32,0.95)';
      ctx.fill();
      ctx.shadowColor = 'transparent';
      ctx.lineWidth = 2;
      ctx.strokeStyle = '#ffffff';
      ctx.stroke();
      break;
    }
    case 'ring': {
      ctx.beginPath();
      ctx.arc(0, 0, 9, 0, Math.PI * 2);
      ctx.fillStyle = 'rgba(91,75,214,0.18)';
      ctx.fill();
      ctx.lineWidth = 2.6;
      ctx.strokeStyle = '#5b4bd6';
      ctx.stroke();
      ctx.beginPath();
      ctx.arc(0, 0, 2.2, 0, Math.PI * 2);
      ctx.fillStyle = '#5b4bd6';
      ctx.fill();
      break;
    }
  }
  ctx.restore();
}

/** Click visual: expanding ripple (filled, fading) or ring (stroke). progress 0..1. */
export function drawClickEffect(ctx: Ctx, kind: 'ripple' | 'ring', x: number, y: number, radius: number, color: string, progress: number) {
  const ease = 1 - Math.pow(1 - progress, 3);
  const alpha = 1 - progress;
  ctx.save();
  if (kind === 'ripple') {
    ctx.globalAlpha *= 0.45 * alpha;
    ctx.beginPath();
    ctx.arc(x, y, radius * (0.25 + 0.75 * ease), 0, Math.PI * 2);
    ctx.fillStyle = color;
    ctx.fill();
    ctx.globalAlpha = alpha * 0.9;
    ctx.lineWidth = Math.max(1, radius * 0.08);
    ctx.strokeStyle = color;
    ctx.stroke();
  } else {
    ctx.globalAlpha *= alpha;
    ctx.beginPath();
    ctx.arc(x, y, radius * (0.35 + 0.65 * ease), 0, Math.PI * 2);
    ctx.lineWidth = Math.max(1.5, radius * 0.14 * (1 - ease * 0.6));
    ctx.strokeStyle = color;
    ctx.stroke();
  }
  ctx.restore();
}
