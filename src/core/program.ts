// The "program" is the full exported video: [intro card] + main clip (cuts/speed/freeze) + [outro card].
import type { EditState } from './types';
import { outputDuration, outToSrc } from './timeline';

export function introMs(e: EditState) { return e.brand?.intro.enabled ? Math.max(0, e.brand.intro.durationMs) : 0; }
export function outroMs(e: EditState) { return e.brand?.outro.enabled ? Math.max(0, e.brand.outro.durationMs) : 0; }
export function programDuration(e: EditState) { return introMs(e) + outputDuration(e.segments) + outroMs(e); }

export type ProgramPos =
  | { part: 'intro' | 'outro'; local: number; progress: number }
  | { part: 'main'; local: number; src: number; speed: number; freeze: boolean; index: number; clip?: string };

export function resolveProgram(e: EditState, t: number): ProgramPos {
  const ia = introMs(e), main = outputDuration(e.segments), oa = outroMs(e);
  if (t < ia) return { part: 'intro', local: t, progress: ia ? t / ia : 1 };
  if (t >= ia + main && oa > 0) { const l = t - ia - main; return { part: 'outro', local: l, progress: oa ? Math.min(1, l / oa) : 1 }; }
  const local = Math.max(0, Math.min(main, t - ia));
  const p = outToSrc(e.segments, local);
  return { part: 'main', local, src: p.src, speed: p.speed, freeze: !!p.freeze, index: p.index, clip: p.clip };
}

/** Program frame plan for export at fps. */
export function programFrames(e: EditState, fps: number) {
  const total = programDuration(e);
  const n = Math.max(1, Math.floor((total / 1000) * fps));
  const out: ProgramPos[] = new Array(n);
  for (let i = 0; i < n; i++) out[i] = resolveProgram(e, (i * 1000) / fps);
  return out;
}
