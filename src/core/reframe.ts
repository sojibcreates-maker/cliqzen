import type { ZoomState } from './zoom';
import { clamp } from './spring';

/**
 * Shorts reframe: a viewport (normalized source rect) with the output's aspect ratio that follows
 * the zoom focus when zoomed, otherwise the (smoothed) cursor, clamped inside the frame.
 */
export function reframeViewport(videoAspect: number, outAspect: number, z: ZoomState, follow: { x: number; y: number } | null) {
  // width of the crop in normalized source units at scale 1
  let w = Math.min(1, outAspect / videoAspect), h = Math.min(1, videoAspect / outAspect);
  w /= z.scale; h /= z.scale;
  const fx = z.amount > 0.05 ? z.cx : follow?.x ?? 0.5;
  const fy = z.amount > 0.05 ? z.cy : follow?.y ?? 0.5;
  const x = clamp(fx - w / 2, 0, 1 - w), y = clamp(fy - h / 2, 0, 1 - h);
  return { x, y, w, h };
}
