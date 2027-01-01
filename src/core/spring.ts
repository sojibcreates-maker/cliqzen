// Critically damped spring helpers (closed form => deterministic for seeking & export).

/** Angular frequency so that a step response settles (99.9%) in `settleMs`. */
export function omegaForSettle(settleMs: number): number {
  // (1 + x) e^-x = 0.001  =>  x ~= 9.2335
  return 9.2335 / Math.max(1, settleMs);
}

/** Step response of a critically damped spring starting at rest: 0 -> 1. */
export function springStep(elapsedMs: number, settleMs: number): number {
  if (elapsedMs <= 0) return 0;
  const w = omegaForSettle(settleMs);
  const x = w * elapsedMs;
  const v = 1 - (1 + x) * Math.exp(-x);
  return v > 0.9995 ? 1 : v;
}

/**
 * Integrate a critically damped follower toward a moving target.
 * Returns new [position, velocity]. dt in ms, omega in 1/ms.
 */
export function springFollow(pos: number, vel: number, target: number, omega: number, dt: number): [number, number] {
  const x0 = pos - target;
  const e = Math.exp(-omega * dt);
  const c = vel + omega * x0;
  const newPos = target + (x0 + c * dt) * e;
  const newVel = (c - omega * (x0 + c * dt)) * e;
  return [newPos, newVel];
}

export const clamp = (v: number, lo: number, hi: number) => (v < lo ? lo : v > hi ? hi : v);
export const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
