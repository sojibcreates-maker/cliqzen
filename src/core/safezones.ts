// v1.4 — caption safe zones for vertical platforms (normalized to the 1080x1920 canvas). Approximate areas where the
// app's own UI (buttons, caption, username, top tabs) covers the video; measured from public creator guides.
export type Platform = 'tiktok' | 'reels' | 'shorts';
export interface Zone { x: number; y: number; w: number; h: number; label: string }
const px = (x: number, y: number, w: number, h: number, label: string): Zone => ({ x: x / 1080, y: y / 1920, w: w / 1080, h: h / 1920, label });
export const SAFE_ZONES: Record<Platform, { blocked: Zone[] }> = {
  tiktok: { blocked: [px(0, 0, 1080, 150, 'Top tabs'), px(940, 700, 140, 900, 'Buttons'), px(0, 1500, 1080, 420, 'Caption & sound')] },
  reels: { blocked: [px(0, 0, 1080, 220, 'Top bar'), px(950, 900, 130, 700, 'Buttons'), px(0, 1600, 1080, 320, 'Caption')] },
  shorts: { blocked: [px(0, 0, 1080, 170, 'Top'), px(940, 850, 140, 750, 'Buttons'), px(0, 1550, 1080, 370, 'Title & channel')] },
};
/** The largest clear rectangle (inside all blocked areas' complement, simple band model). */
export function safeRect(p: Platform) {
  const b = SAFE_ZONES[p].blocked;
  const top = Math.max(...b.filter((z) => z.y === 0 && z.w >= 1).map((z) => z.y + z.h), 0);
  const bottom = Math.min(...b.filter((z) => z.y + z.h >= 0.999 && z.w >= 1).map((z) => z.y), 1);
  const right = Math.min(...b.filter((z) => z.x + z.w >= 0.999 && z.w < 1).map((z) => z.x), 1);
  return { x: 0.04, y: top, w: right - 0.04, h: bottom - top };
}
/** Is a normalized rectangle clear of every blocked area? */
export function isSafe(p: Platform, r: { x: number; y: number; w: number; h: number }) {
  return !SAFE_ZONES[p].blocked.some((z) => r.x < z.x + z.w && r.x + r.w > z.x && r.y < z.y + z.h && r.y + r.h > z.y);
}
/** Caption y (centre, normalized) that keeps a caption of height h inside the safe band, near the bottom. */
export function safeCaptionY(p: Platform, h = 0.08) { const s = safeRect(p); return s.y + s.h - h / 2 - 0.02; }
