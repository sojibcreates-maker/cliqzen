// Scrolling screenshot stitching (pure): find how far the content moved between two captures.
/** Per-row signatures: mean luminance of a few column bands (robust to small noise). */
export function rowSignatures(px: Uint8ClampedArray, w: number, h: number, bands = 8): Float32Array {
  const sig = new Float32Array(h * bands);
  const bw = Math.max(1, Math.floor(w / bands));
  for (let y = 0; y < h; y++) {
    for (let b = 0; b < bands; b++) {
      let s = 0, n = 0;
      for (let x = b * bw; x < Math.min(w, (b + 1) * bw); x += 2) { const i = (y * w + x) * 4; s += px[i] * 0.299 + px[i + 1] * 0.587 + px[i + 2] * 0.114; n++; }
      sig[y * bands + b] = n ? s / n : 0;
    }
  }
  return sig;
}
/**
 * Scroll offset (rows) between capture A and the next capture B: B's row r shows A's row r + offset.
 * Ignores `fixedTop` / `fixedBottom` rows (sticky headers / footers). Returns { offset, error }; offset 0 = no movement.
 */
export function findScrollOffset(a: Float32Array, b: Float32Array, h: number, bands = 8, fixedTop = 0, fixedBottom = 0, minOverlap = 40) {
  const lo = fixedTop, hi = h - fixedBottom;
  let best = { offset: 0, error: Infinity };
  for (let off = 0; off <= hi - lo - minOverlap; off++) {
    let err = 0, n = 0;
    for (let r = lo; r + off < hi; r += 2) {
      for (let k = 0; k < bands; k++) { err += Math.abs(b[r * bands + k] - a[(r + off) * bands + k]); n++; }
    }
    const e = n ? err / n : Infinity;
    if (e < best.error - 1e-6) best = { offset: off, error: e };
  }
  return best;
}
/** Total stitched height and the source row ranges to copy from each capture. */
export function stitchPlan(h: number, offsets: number[], fixedTop = 0, fixedBottom = 0) {
  // capture 0 contributes rows [0, h - fixedBottom); capture i contributes its last `offsets[i-1]` content rows
  const parts: Array<{ index: number; srcY: number; height: number; dstY: number }> = [];
  let y = 0;
  parts.push({ index: 0, srcY: 0, height: h - fixedBottom, dstY: 0 }); y = h - fixedBottom;
  offsets.forEach((off, i) => { if (off <= 0) return; parts.push({ index: i + 1, srcY: h - fixedBottom - off, height: off, dstY: y }); y += off; });
  if (fixedBottom > 0) parts.push({ index: offsets.length, srcY: h - fixedBottom, height: fixedBottom, dstY: y });
  void fixedTop;
  return { height: y + fixedBottom, parts };
}
