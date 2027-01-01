// Speech/silence analysis on a coarse RMS envelope (one value per `hopMs`).

export interface Envelope { hopMs: number; rms: Float32Array }

export function envelopeFromSamples(samples: Float32Array, sampleRate: number, hopMs = 20): Envelope {
  const hop = Math.max(1, Math.round((sampleRate * hopMs) / 1000));
  const n = Math.ceil(samples.length / hop);
  const rms = new Float32Array(n);
  for (let i = 0; i < n; i++) {
    let s = 0; const a = i * hop, b = Math.min(samples.length, a + hop);
    for (let j = a; j < b; j++) s += samples[j] * samples[j];
    rms[i] = Math.sqrt(s / Math.max(1, b - a));
  }
  return { hopMs, rms };
}

const toDb = (v: number) => 20 * Math.log10(Math.max(1e-6, v));

/** Adaptive threshold: noise floor (10th percentile) + margin, clamped. */
export function speechThresholdDb(env: Envelope, marginDb = 12) {
  const vals = Array.from(env.rms).map(toDb).sort((a, b) => a - b);
  if (!vals.length) return -45;
  const floor = vals[Math.floor(vals.length * 0.1)];
  return Math.max(-60, Math.min(-25, floor + marginDb));
}

/** Silent ranges (ms) longer than minMs, shrunk by padMs on both sides so speech edges stay. */
export function silenceRanges(env: Envelope, opts: { thresholdDb?: number; minMs?: number; padMs?: number } = {}) {
  const th = opts.thresholdDb ?? speechThresholdDb(env);
  const minMs = opts.minMs ?? 800, padMs = opts.padMs ?? 150;
  const out: Array<{ start: number; end: number }> = [];
  let runStart = -1;
  const n = env.rms.length;
  for (let i = 0; i <= n; i++) {
    const silent = i < n && toDb(env.rms[i]) < th;
    if (silent && runStart < 0) runStart = i;
    if (!silent && runStart >= 0) {
      const a = runStart * env.hopMs, b = i * env.hopMs;
      if (b - a >= minMs) {
        const s = runStart === 0 ? 0 : a + padMs;
        const e = i === n ? b : b - padMs;
        if (e - s > 50) out.push({ start: s, end: e });
      }
      runStart = -1;
    }
  }
  return out;
}

/** Speech activity (0/1) smoothed with attack/release, sampled per hop. */
export function speechActivity(env: Envelope, thresholdDb?: number, holdMs = 300) {
  const th = thresholdDb ?? speechThresholdDb(env);
  const holdHops = Math.round(holdMs / env.hopMs);
  const act = new Uint8Array(env.rms.length);
  let hold = 0;
  for (let i = 0; i < env.rms.length; i++) {
    if (toDb(env.rms[i]) >= th) hold = holdHops; else hold = Math.max(0, hold - 1);
    act[i] = hold > 0 ? 1 : 0;
  }
  return act;
}

/** Ducking gain curve for music: 1 when quiet, (1-amount) under speech, with smooth ramps. */
export function duckingGains(activity: Uint8Array, hopMs: number, amount = 0.7, rampMs = 250, start = 1) {
  const g = new Float32Array(activity.length);
  const step = hopMs / rampMs;
  let cur = start;
  for (let i = 0; i < activity.length; i++) {
    const target = activity[i] ? 1 - amount : 1;
    cur = cur < target ? Math.min(target, cur + step) : Math.max(target, cur - step);
    g[i] = cur;
  }
  return g;
}
