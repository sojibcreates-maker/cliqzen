// v1.4 — "Convert to TikTok / Reels / Shorts": reframe a whole project to a vertical (or square / 4:5) canvas.
// Pure layout math; the compositor draws it, the exporter picks the size from look.aspect.
import type { EditState, VerticalMode, VerticalSettings } from './types';
import { clamp } from './spring';

export const VERTICAL_ASPECTS = { '9:16': 9 / 16, '1:1': 1, '4:5': 4 / 5 } as const;
export const VERTICAL_MODES: Array<{ id: VerticalMode; name: string; bn: string }> = [
  { id: 'follow', name: 'Smart crop · follows the cursor', bn: 'স্মার্ট ক্রপ · কার্সর অনুসরণ' },
  { id: 'blur', name: 'Fit + blurred background', bn: 'ফিট + ঝাপসা ব্যাকগ্রাউন্ড' },
  { id: 'wallpaper', name: 'Fit + gradient / wallpaper', bn: 'ফিট + গ্রেডিয়েন্ট / ওয়ালপেপার' },
  { id: 'split', name: 'Split · screen top, webcam bottom', bn: 'স্প্লিট · উপরে স্ক্রিন, নিচে ক্যামেরা' },
];

export const defaultVertical = (): VerticalSettings => ({ enabled: true, aspect: '9:16', mode: 'follow', zoom: 1, split: 0.62, safeZones: true, platform: 'tiktok' });

/** Apply the conversion to a project (keeps the previous aspect so it can be undone / turned off). */
export function convertToVertical(edit: EditState, v: Partial<VerticalSettings> = {}): EditState {
  const prev = edit.vertical?.enabled ? edit.vertical : null;
  const vs: VerticalSettings = { ...defaultVertical(), ...(edit.vertical ?? {}), ...v, enabled: true, prevAspect: prev?.prevAspect ?? edit.look.aspect, prevPadding: prev?.prevPadding ?? edit.look.padding };
  const padding = vs.mode === 'blur' || vs.mode === 'wallpaper' ? 0.04 : edit.look.padding;
  return { ...edit, vertical: vs, look: { ...edit.look, aspect: vs.aspect, padding } };
}
export function revertVertical(edit: EditState): EditState {
  const v = edit.vertical; if (!v) return edit;
  return { ...edit, vertical: { ...v, enabled: false }, look: { ...edit.look, aspect: v.prevAspect ?? '16:9', padding: v.prevPadding ?? edit.look.padding } };
}

export interface NRect { x: number; y: number; w: number; h: number }
/**
 * Smart follow crop: a normalized source viewport with the output aspect that centres on `focus`,
 * tightened by `zoom` (>= 1) and clamped inside the frame.
 */
export function followCrop(videoAspect: number, outAspect: number, focus: { x: number; y: number } | null, zoom = 1): NRect {
  let w = Math.min(1, outAspect / videoAspect), h = Math.min(1, videoAspect / outAspect);
  const z = Math.max(1, zoom); w /= z; h /= z;
  const fx = focus?.x ?? 0.5, fy = focus?.y ?? 0.5;
  return { x: clamp(fx - w / 2, 0, 1 - w), y: clamp(fy - h / 2, 0, 1 - h), w, h };
}
/** Critically damped follow of the crop centre (per frame), so the crop glides instead of jumping. */
export function easeFocus(prev: { x: number; y: number } | null, target: { x: number; y: number }, dtMs: number, tauMs = 280) {
  if (!prev) return target;
  const a = 1 - Math.exp(-Math.max(0, dtMs) / tauMs);
  return { x: prev.x + (target.x - prev.x) * a, y: prev.y + (target.y - prev.y) * a };
}
/** Split layout: normalized output boxes for the screen (top) and the webcam (bottom). */
export function splitBoxes(split: number) {
  const s = clamp(split, 0.35, 0.8);
  return { screen: { x: 0, y: 0, w: 1, h: s }, cam: { x: 0, y: s, w: 1, h: 1 - s } };
}
/** Cover-crop of a source (sw x sh) into a box (bw x bh): source rect in px. */
export function coverCrop(sw: number, sh: number, bw: number, bh: number, fx = 0.5, fy = 0.5) {
  const sa = sw / sh, ba = bw / bh;
  let w = sw, h = sh;
  if (sa > ba) w = sh * ba; else h = sw / ba;
  return { x: clamp(fx * sw - w / 2, 0, sw - w), y: clamp(fy * sh - h / 2, 0, sh - h), w, h };
}
