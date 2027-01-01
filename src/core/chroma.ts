// Green-screen chroma key math (pure). Works in YCbCr: distance in the chroma plane decides transparency.
export function hexToRgb(hex: string): [number, number, number] {
  const m = /^#?([0-9a-f]{2})([0-9a-f]{2})([0-9a-f]{2})/i.exec(hex);
  return m ? [parseInt(m[1], 16), parseInt(m[2], 16), parseInt(m[3], 16)] : [0, 177, 64];
}
const cb = (r: number, g: number, b: number) => -0.168736 * r - 0.331264 * g + 0.5 * b;
const cr = (r: number, g: number, b: number) => 0.5 * r - 0.418688 * g - 0.081312 * b;

export interface ChromaKey { kcb: number; kcr: number; tol: number; soft: number; spill: number; dom: 0 | 1 | 2 }
/** Precompute the key. tolerance/softness 0..1 (fraction of the max chroma distance ~180). */
export function makeKey(hex: string, tolerance: number, softness: number, spill: number): ChromaKey {
  const [r, g, b] = hexToRgb(hex);
  const dom = (g >= r && g >= b ? 1 : b >= r ? 2 : 0) as 0 | 1 | 2;
  return { kcb: cb(r, g, b), kcr: cr(r, g, b), tol: tolerance * 180, soft: Math.max(1, softness * 180), spill, dom };
}
/** Alpha (0..1) for a pixel: 0 inside the tolerance, ramping to 1 over the softness band. */
export function chromaAlpha(r: number, g: number, b: number, k: ChromaKey) {
  const d = Math.hypot(cb(r, g, b) - k.kcb, cr(r, g, b) - k.kcr);
  if (d <= k.tol) return 0;
  if (d >= k.tol + k.soft) return 1;
  return (d - k.tol) / k.soft;
}
/** Spill suppression: pull the key's dominant channel down toward the other two. Mutates rgb in place. */
export function suppressSpill(px: Uint8ClampedArray, i: number, k: ChromaKey) {
  if (k.spill <= 0) return;
  const c = [px[i], px[i + 1], px[i + 2]];
  const o = [0, 1, 2].filter((j) => j !== k.dom);
  const lim = Math.max(c[o[0]], c[o[1]]);
  if (c[k.dom] > lim) px[i + k.dom] = c[k.dom] - (c[k.dom] - lim) * k.spill;
}
/** Key a whole RGBA buffer in place. */
export function keyImage(px: Uint8ClampedArray, k: ChromaKey) {
  for (let i = 0; i < px.length; i += 4) {
    const a = chromaAlpha(px[i], px[i + 1], px[i + 2], k);
    if (a < 1) px[i + 3] = Math.round(px[i + 3] * a);
    if (a > 0) suppressSpill(px, i, k);
  }
}
