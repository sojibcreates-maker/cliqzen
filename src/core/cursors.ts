// v1.4 — cursor gallery: 36 own-drawn cursor designs (canvas paths, see renderer/render/cursorArt14.ts) plus
// pointer / hand / I-beam states, idle auto-hide, motion trail and click-animation styles. No cursor packs copied.
export type CursorShape = 'arrow' | 'winArrow' | 'macArrow' | 'pixel' | 'hand' | 'ibeam' | 'dot' | 'ring' | 'ringDot' | 'spot' | 'pen' | 'pencil' | 'cross' | 'star' | 'heart' | 'mascot' | 'paw' | 'rocket' | 'triangle' | 'diamond';
export type CursorCat = 'classic' | 'outline' | 'bold' | 'glow' | 'gradient' | 'glass' | 'cute' | 'tools' | 'minimal';
export interface CursorDef { id: string; name: string; bn: string; cat: CursorCat; shape: CursorShape; fill: string; stroke: string; strokeW?: number; glow?: string; grad?: [string, string]; glass?: boolean; hot?: [number, number]; trail?: boolean }

const C = (id: string, name: string, bn: string, cat: CursorCat, shape: CursorShape, fill: string, stroke: string, x: Partial<CursorDef> = {}): CursorDef => ({ id, name, bn, cat, shape, fill, stroke, ...x });
export const CURSOR_CATS: Array<{ id: CursorCat | 'all'; name: string; bn: string }> = [
  { id: 'all', name: 'All', bn: 'সব' }, { id: 'classic', name: 'Classic', bn: 'ক্লাসিক' }, { id: 'outline', name: 'Outline', bn: 'আউটলাইন' }, { id: 'bold', name: 'Bold', bn: 'বোল্ড' },
  { id: 'glow', name: 'Glow', bn: 'আভা' }, { id: 'gradient', name: 'Gradient', bn: 'গ্রেডিয়েন্ট' }, { id: 'glass', name: 'Glass', bn: 'গ্লাস' }, { id: 'cute', name: 'Cute', bn: 'কিউট' },
  { id: 'tools', name: 'Tools', bn: 'টুলস' }, { id: 'minimal', name: 'Minimal', bn: 'মিনিমাল' },
];
export const CURSORS: CursorDef[] = [
  C('mac-clean', 'Clean arrow (mac-like)', 'ক্লিন অ্যারো (ম্যাক ধাঁচ)', 'classic', 'macArrow', '#111114', '#ffffff', { strokeW: 1.6 }),
  C('mac-light', 'Clean arrow light', 'ক্লিন অ্যারো সাদা', 'classic', 'macArrow', '#ffffff', '#111114', { strokeW: 1.2 }),
  C('win-white', 'Windows 11-style white', 'উইন্ডোজ ১১ ধাঁচ সাদা', 'classic', 'winArrow', '#ffffff', '#000000', { strokeW: 1.1 }),
  C('win-black', 'Windows 11-style black', 'উইন্ডোজ ১১ ধাঁচ কালো', 'classic', 'winArrow', '#000000', '#ffffff', { strokeW: 1.1 }),
  C('outline-white', 'White outline', 'সাদা আউটলাইন', 'outline', 'arrow', 'rgba(0,0,0,0)', '#ffffff', { strokeW: 2 }),
  C('outline-black', 'Black outline', 'কালো আউটলাইন', 'outline', 'arrow', 'rgba(255,255,255,0.85)', '#111114', { strokeW: 2 }),
  C('outline-orange', 'Orange outline', 'কমলা আউটলাইন', 'outline', 'macArrow', '#fff7ea', '#ff8a3d', { strokeW: 2.2 }),
  C('big-contrast', 'Big high-contrast', 'বড় হাই-কনট্রাস্ট', 'bold', 'winArrow', '#ffe14d', '#000000', { strokeW: 2.4 }),
  C('bold-purple', 'Bold purple', 'বোল্ড বেগুনি', 'bold', 'macArrow', '#5b4bd6', '#ffffff', { strokeW: 2.4 }),
  C('bold-red', 'Bold red', 'বোল্ড লাল', 'bold', 'arrow', '#e5484d', '#ffffff', { strokeW: 2.4 }),
  C('neon-cyan', 'Neon cyan', 'নিয়ন সায়ান', 'glow', 'macArrow', '#0b0b16', '#00f5d4', { strokeW: 1.8, glow: '#00f5d4' }),
  C('neon-pink', 'Neon pink', 'নিয়ন গোলাপি', 'glow', 'macArrow', '#0b0b16', '#ff2bd6', { strokeW: 1.8, glow: '#ff2bd6' }),
  C('neon-lime', 'Neon lime', 'নিয়ন লাইম', 'glow', 'arrow', '#0b0b16', '#b6ff00', { strokeW: 1.8, glow: '#b6ff00' }),
  C('grad-sunrise', 'Sunrise gradient', 'সূর্যোদয় গ্রেডিয়েন্ট', 'gradient', 'macArrow', '#ff8a3d', '#ffffff', { grad: ['#ffc94a', '#ff5e7e'], strokeW: 1.6 }),
  C('grad-indigo', 'Indigo gradient', 'ইন্ডিগো গ্রেডিয়েন্ট', 'gradient', 'macArrow', '#5b4bd6', '#ffffff', { grad: ['#8a54d8', '#3b82f6'], strokeW: 1.6 }),
  C('grad-ocean', 'Ocean gradient', 'সাগর গ্রেডিয়েন্ট', 'gradient', 'winArrow', '#0ea5e9', '#ffffff', { grad: ['#22d3ee', '#4338ca'], strokeW: 1.6 }),
  C('glass', 'Frosted glass', 'ফ্রস্টেড গ্লাস', 'glass', 'macArrow', 'rgba(255,255,255,0.45)', 'rgba(255,255,255,0.95)', { glass: true, strokeW: 1.4 }),
  C('glass-dark', 'Smoky glass', 'ধোঁয়াটে গ্লাস', 'glass', 'macArrow', 'rgba(20,20,43,0.5)', 'rgba(255,255,255,0.8)', { glass: true, strokeW: 1.4 }),
  C('cute-hand', 'Cartoon hand', 'কার্টুন হাত', 'cute', 'hand', '#ffffff', '#1c1a3d', { strokeW: 1.6, hot: [8, 1] }),
  C('cute-star', 'Star', 'তারা', 'cute', 'star', '#ffc94a', '#b45309', { strokeW: 1.4, hot: [12, 12] }),
  C('cute-heart', 'Heart', 'হৃদয়', 'cute', 'heart', '#ff5e7e', '#ffffff', { strokeW: 1.6, hot: [12, 12] }),
  C('mascot', 'Cliqzen camcorder', 'ক্লিকজেন ক্যামকর্ডার', 'cute', 'mascot', '#5b4bd6', '#ffffff', { strokeW: 1.4, hot: [2, 2] }),
  C('cute-paw', 'Paw', 'থাবা', 'cute', 'paw', '#ff8a3d', '#ffffff', { strokeW: 1.2, hot: [12, 12] }),
  C('cute-rocket', 'Rocket', 'রকেট', 'cute', 'rocket', '#ffffff', '#5b4bd6', { strokeW: 1.4, hot: [2, 2] }),
  C('pen', 'Pen', 'কলম', 'tools', 'pen', '#1c1a3d', '#ffc94a', { strokeW: 1.2, hot: [1, 23] }),
  C('pencil', 'Pencil', 'পেন্সিল', 'tools', 'pencil', '#ffc94a', '#1c1a3d', { strokeW: 1.2, hot: [1, 23] }),
  C('crosshair', 'Crosshair', 'ক্রসহেয়ার', 'tools', 'cross', '#ffffff', '#e5484d', { strokeW: 1.8, hot: [12, 12] }),
  C('pixel', 'Pixel arrow', 'পিক্সেল অ্যারো', 'tools', 'pixel', '#ffffff', '#000000', {}),
  C('ibeam', 'Text I-beam', 'টেক্সট আই-বিম', 'tools', 'ibeam', '#111114', '#ffffff', { strokeW: 1.2, hot: [12, 12] }),
  C('dot-white', 'White dot', 'সাদা বিন্দু', 'minimal', 'dot', '#ffffff', 'rgba(0,0,0,0.35)', { hot: [12, 12] }),
  C('dot-green', 'Green dot', 'সবুজ বিন্দু', 'minimal', 'dot', '#16a36a', '#ffffff', { hot: [12, 12] }),
  C('ring-white', 'Ring', 'রিং', 'minimal', 'ring', 'rgba(0,0,0,0)', '#ffffff', { strokeW: 2.2, hot: [12, 12] }),
  C('ring-dot', 'Ring + dot', 'রিং + বিন্দু', 'minimal', 'ringDot', 'rgba(255,138,61,0.12)', '#ff8a3d', { strokeW: 2, hot: [12, 12] }),
  C('ring-trail', 'Ring with trail', 'ট্রেইলসহ রিং', 'minimal', 'ring', 'rgba(255,255,255,0.15)', '#ffffff', { strokeW: 2, hot: [12, 12], trail: true }),
  C('spot-ring', 'Spotlight ring', 'স্পটলাইট রিং', 'minimal', 'spot', 'rgba(255,220,120,0.22)', '#ffd24d', { strokeW: 1.6, hot: [12, 12] }),
  C('triangle', 'Tiny triangle', 'ছোট ত্রিভুজ', 'minimal', 'triangle', '#1c1a3d', '#ffffff', { strokeW: 1.4 }),
  C('diamond', 'Diamond', 'ডায়মন্ড', 'minimal', 'diamond', '#5b4bd6', '#ffffff', { strokeW: 1.4, hot: [12, 12] }),
];
/** v1.0 ids keep working. */
export const LEGACY_CURSORS = ['arrow', 'arrowLight', 'pointer', 'dot', 'ring'];
export const cursorDef = (id: string) => CURSORS.find((c) => c.id === id) ?? null;
export function searchCursors(q: string, cat = 'all') {
  const s = q.trim().toLowerCase();
  return CURSORS.filter((c) => (cat === 'all' || c.cat === cat) && (!s || c.name.toLowerCase().includes(s) || c.bn.includes(s) || c.id.includes(s)));
}
/** Recorded system cursor type → which art state to draw. */
export type CursorState = 'pointer' | 'hand' | 'text';
export function stateForType(type: string | undefined): CursorState {
  const t = (type ?? '').toLowerCase();
  if (/hand|link|pointer-hand|grab/.test(t)) return 'hand';
  if (/ibeam|text|i-beam|vertical-text/.test(t)) return 'text';
  return 'pointer';
}
/** The art for a state: the chosen design for 'pointer'; a matching hand / I-beam in its colours otherwise. */
export function resolveState(def: CursorDef, state: CursorState): CursorDef {
  if (state === 'pointer' || def.shape === 'dot' || def.shape === 'ring' || def.shape === 'ringDot' || def.shape === 'spot') return def;
  if (state === 'hand') return { ...def, shape: 'hand', hot: [8, 1] };
  return { ...def, shape: 'ibeam', hot: [12, 12] };
}
/** Idle auto-hide: 1 while moving, fades to 0 after idleMs without movement (samples in ms, normalized x/y). */
export function idleAlpha(samples: Array<{ t: number; x: number; y: number }>, t: number, idleMs = 1500, fadeMs = 300, eps = 0.002) {
  if (!samples.length) return 1;
  // binary search the last sample <= t
  let lo = 0, hi = samples.length - 1;
  if (t < samples[0].t) return 1;
  while (lo < hi) { const m = (lo + hi + 1) >> 1; if (samples[m].t <= t) lo = m; else hi = m - 1; }
  const cur = samples[lo];
  let i = lo; while (i > 0 && Math.hypot(samples[i - 1].x - cur.x, samples[i - 1].y - cur.y) < eps) i--;
  const stillSince = samples[i].t;
  const still = t - stillSince;
  if (still <= idleMs) return 1;
  return Math.max(0, 1 - (still - idleMs) / fadeMs);
}
/** Trail sample times (ms before t) for a motion trail of strength 0..1. */
export const trailOffsets = (strength: number) => (strength <= 0 ? [] : Array.from({ length: Math.round(3 + strength * 7) }, (_, i) => (i + 1) * 14));
export const CLICK_STYLES: Array<{ id: string; name: string; bn: string }> = [
  { id: 'ripple', name: 'Ripple', bn: 'তরঙ্গ' }, { id: 'ring', name: 'Ring', bn: 'রিং' }, { id: 'soft', name: 'Soft pulse', bn: 'নরম পালস' },
  { id: 'neon', name: 'Neon double', bn: 'নিয়ন ডাবল' }, { id: 'square', name: 'Square', bn: 'চৌকো' }, { id: 'crosshair', name: 'Crosshair', bn: 'ক্রসহেয়ার' },
  { id: 'burst', name: 'Spark burst', bn: 'স্পার্ক' }, { id: 'none', name: 'None', bn: 'নেই' },
];
export const BURSTS: Array<{ id: string; name: string; bn: string }> = [
  { id: 'none', name: 'None', bn: 'নেই' }, { id: 'confetti', name: 'Confetti', bn: 'কনফেটি' }, { id: 'hearts', name: 'Hearts', bn: 'হার্ট' }, { id: 'stars', name: 'Stars', bn: 'তারা' }, { id: 'emoji', name: 'Emoji faces', bn: 'ইমোজি মুখ' },
];
