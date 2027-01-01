// Window-capture cursor mapping (pure). Windows reports window rects in physical pixels (per-monitor DPI aware);
// Electron gives the cursor in DIPs, converted to physical with screen.dipToScreenPoint before calling these.
export interface WinRect { t: number; x: number; y: number; w: number; h: number }

/** The window rect in effect at time t (rects are sampled while recording; the latest one before t wins). */
export function rectAt(rects: WinRect[] | undefined, t: number): WinRect | null {
  if (!rects?.length) return null;
  let lo = 0, hi = rects.length - 1;
  if (t <= rects[0].t) return rects[0];
  while (hi - lo > 1) { const m = (lo + hi) >> 1; if (rects[m].t <= t) lo = m; else hi = m; }
  return rects[hi].t <= t ? rects[hi] : rects[lo];
}
/** Physical screen point -> normalized coordinates inside the window (may be outside 0..1 when the cursor leaves it). */
export function mapToWindow(p: { x: number; y: number }, r: { x: number; y: number; w: number; h: number }) {
  return { x: (p.x - r.x) / Math.max(1, r.w), y: (p.y - r.y) / Math.max(1, r.h), inside: p.x >= r.x && p.y >= r.y && p.x < r.x + r.w && p.y < r.y + r.h };
}
/** DIP -> physical for one display (fallback when the OS conversion is unavailable). */
export function dipToPhysical(p: { x: number; y: number }, display: { dip: { x: number; y: number }; physical: { x: number; y: number }; scale: number }) {
  return { x: display.physical.x + (p.x - display.dip.x) * display.scale, y: display.physical.y + (p.y - display.dip.y) * display.scale };
}
/** Parse the HWND out of a desktopCapturer window source id ("window:<hwnd>:0"). */
export function hwndFromSourceId(id: string): string | null {
  const m = /^window:(\d+):/.exec(id);
  return m ? m[1] : null;
}
