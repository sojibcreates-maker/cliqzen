// AI dubbing plan (pure): where each translated caption's speech goes on the main output timeline.
import type { Caption, Segment } from './types';
import { srcToOut } from './timeline';

export interface DubLine { capId: string; text: string; at: number; slotMs: number }
/**
 * One TTS line per caption that survived the edit. `at` is main-output ms; slotMs is the time until the next
 * line starts (so the panel can warn when generated speech runs longer than its slot). Short neighbouring
 * captions are merged so the voice doesn't sound choppy.
 */
export function dubPlan(caps: Caption[], segs: Segment[], minSlotMs = 1200): DubLine[] {
  const lines: DubLine[] = [];
  for (const c of [...caps].sort((a, b) => a.start - b.start)) {
    const a = srcToOut(segs, c.start) ?? srcToOut(segs, (c.start + c.end) / 2);
    if (a == null || !c.text.trim()) continue;
    const prev = lines[lines.length - 1];
    if (prev && a - prev.at < minSlotMs) { prev.text += ' ' + c.text.trim(); continue; }
    lines.push({ capId: c.id, text: c.text.trim(), at: Math.round(a), slotMs: 0 });
  }
  lines.forEach((l, i) => { l.slotMs = (lines[i + 1]?.at ?? l.at + 8000) - l.at; });
  return lines;
}
/** Playback rate that fits speech of `speechMs` into `slotMs` (1 = fits; capped so it stays natural). */
export const fitRate = (speechMs: number, slotMs: number, max = 1.25) => Math.min(max, Math.max(1, speechMs / Math.max(1, slotMs - 120)));
