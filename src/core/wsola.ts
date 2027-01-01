// Pitch-preserving time stretch (WSOLA — Waveform-similarity OverLap-Add).
//
// Pure DSP, no dependencies. `speed > 1` makes the audio shorter
// (duration / speed), `speed < 1` makes it longer, pitch is preserved
// (unlike playbackRate, which shifts pitch by the same factor).
//
// Method: Hann-windowed frames are overlap-added at a fixed synthesis hop
// (frame / 4). Each frame is taken from near its nominal analysis position
// (synthPos * speed, so overall timing never drifts) but shifted within a
// search tolerance to the offset whose head best matches — by normalized
// cross-correlation on a mono mix — the natural continuation of the
// previous frame. The same offset is used for every channel, so stereo
// image / inter-channel phase is preserved. The overlap-add is normalized
// by the accumulated window envelope, so amplitude is preserved even at
// the edges (first sample excepted: the Hann window is 0 there).
//
// Parameters (at 48 kHz): frame 2048 (~43 ms), synthesis hop 512,
// correlation length 1024, search tolerance up to frame / 2 = 1024.
// The tolerance is additionally capped at 0.85 * |analysisHop - synthHop|:
// with a larger tolerance the search could pick the previous frame's exact
// natural continuation (correlation 1.0), which advances the content by
// only one synthesis hop per frame — i.e. no stretch at all, just the
// start of the input truncated (speed > 1) or running off the end
// (speed < 1). The cap keeps the search range clear of that degenerate
// offset while still allowing ~±9 ms of alignment search at 2x / 0.5x.
//
// Search cost: coarse-to-fine. A coarse pass steps over candidates
// (step 2–4) correlating every second sample, then a fine pass checks
// ±coarseStep at full resolution. For a 10 s stereo window that is on the
// order of 50M multiply-adds worst case — well under a second in JS, and
// silence skips the search entirely.

/**
 * Time-stretch `channels` by `speed` without changing pitch.
 * Returns new arrays of length round(inputLength / speed); the input is
 * not modified. All channels must have the same length (the shortest is
 * used if they differ). Throws on a non-positive or non-finite speed.
 */
export function timeStretch(channels: Float32Array[], sampleRate: number, speed: number): Float32Array[] {
  if (!Number.isFinite(speed) || speed <= 0) throw new RangeError(`timeStretch: speed must be positive, got ${speed}`);
  if (!channels.length) return [];
  const n = Math.min(...channels.map((c) => c.length));
  if (n === 0) return channels.map(() => new Float32Array(0));
  const outLen = Math.max(1, Math.round(n / speed));
  if (Math.abs(speed - 1) < 1e-9) return channels.map((c) => c.slice(0, n));

  // Degenerate tiny input (< ~1.3 ms at 48 kHz): too short for even one
  // analysis frame; linear-interpolation resample to the right length.
  if (n < 64) {
    return channels.map((c) => {
      const out = new Float32Array(outLen);
      for (let i = 0; i < outLen; i++) {
        const pos = (i / outLen) * (n - 1);
        const lo = Math.floor(pos), frac = pos - lo;
        out[i] = c[lo] * (1 - frac) + c[Math.min(n - 1, lo + 1)] * frac;
      }
      return out;
    });
  }

  const sr = Number.isFinite(sampleRate) && sampleRate > 0 ? sampleRate : 48000;
  // Frame ~2048 @ 48 kHz, scaled by sample rate, power of two.
  let frame = Math.pow(2, Math.round(Math.log2((sr * 2048) / 48000)));
  frame = Math.max(256, Math.min(4096, frame));
  while (frame > n && frame > 64) frame /= 2;
  const synthHop = frame / 4;
  const corrLen = Math.min(frame - synthHop, Math.max(64, frame / 2));
  const tol = Math.min(frame / 2, Math.max(4, Math.floor(0.85 * Math.abs(synthHop * speed - synthHop))));

  // Mono mix for the similarity search (zero-padded so correlation reads
  // past the end are safe), tracking peak for the all-silence shortcut.
  const mono = new Float32Array(n + frame);
  let peak = 0;
  const invCh = 1 / channels.length;
  for (let i = 0; i < n; i++) {
    let s = 0;
    for (let ch = 0; ch < channels.length; ch++) s += channels[ch][i];
    s *= invCh;
    mono[i] = s;
    const a = Math.abs(s);
    if (a > peak) peak = a;
  }
  if (peak < 1e-7) return channels.map(() => new Float32Array(outLen));

  const win = new Float32Array(frame);
  for (let i = 0; i < frame; i++) win[i] = 0.5 - 0.5 * Math.cos((2 * Math.PI * i) / frame); // periodic Hann

  const outs = channels.map(() => new Float32Array(outLen + frame));
  const wsum = new Float32Array(outLen + frame);

  // Best analysis offset near `nominal` whose head matches the natural
  // continuation of the previous frame (starting at `refStart`).
  const search = (nominal: number, refStart: number): number => {
    const lo = Math.max(0, Math.ceil(nominal - tol));
    const hi = Math.min(n - 1, Math.floor(nominal + tol));
    if (hi <= lo) return Math.max(0, Math.min(n - 1, Math.round(nominal)));
    // Reference energy (full and every-second-sample for the coarse pass).
    let refE = 0, refE2 = 0;
    for (let j = 0; j < corrLen; j++) {
      const v = mono[refStart + j];
      refE += v * v;
      if ((j & 1) === 0) refE2 += v * v;
    }
    if (refE <= corrLen * 1e-12) return Math.max(lo, Math.min(hi, Math.round(nominal))); // silence: no alignment to find
    const score = (cand: number, step: number, refEnergy: number): number => {
      let dot = 0, candE = 0;
      for (let j = 0; j < corrLen; j += step) {
        const v = mono[cand + j];
        dot += v * mono[refStart + j];
        candE += v * v;
      }
      if (candE <= corrLen * 1e-12) return -2; // silent candidate never matches a non-silent reference
      // Tiny distance penalty breaks ties (periodic/DC signals) toward the nominal position.
      return dot / Math.sqrt(candE * refEnergy) - 0.001 * (Math.abs(cand - nominal) / tol);
    };
    const coarseStep = tol > 256 ? 4 : tol > 32 ? 2 : 1;
    let best = lo, bestScore = -Infinity;
    for (let cand = lo; cand <= hi; cand += coarseStep) {
      const s = score(cand, 2, refE2);
      if (s > bestScore) { bestScore = s; best = cand; }
    }
    if (coarseStep > 1) {
      const fLo = Math.max(lo, best - coarseStep), fHi = Math.min(hi, best + coarseStep);
      bestScore = -Infinity;
      for (let cand = fLo; cand <= fHi; cand++) {
        const s = score(cand, 1, refE);
        if (s > bestScore) { bestScore = s; best = cand; }
      }
    }
    return best;
  };

  let prevChosen = 0;
  for (let synthPos = 0; synthPos < outLen; synthPos += synthHop) {
    const chosen = synthPos === 0 ? 0 : search(synthPos * speed, prevChosen + synthHop);
    prevChosen = chosen;
    const avail = Math.min(frame, n - chosen);
    for (let i = 0; i < avail; i++) {
      const w = win[i];
      wsum[synthPos + i] += w;
      for (let ch = 0; ch < channels.length; ch++) outs[ch][synthPos + i] += w * channels[ch][chosen + i];
    }
  }

  return outs.map((out) => {
    const trimmed = new Float32Array(outLen);
    for (let i = 0; i < outLen; i++) {
      const d = wsum[i];
      trimmed[i] = d > 1e-9 ? out[i] / d : 0;
    }
    return trimmed;
  });
}
