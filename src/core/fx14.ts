// v1.4 — timed visual effects (39): colour grades, film looks, glitch, blur, shake, bars, bursts, spotlights,
// magnifier. Pure parameters here; drawing in renderer/render/fx14.ts (canvas 2D, same path for preview + export).
import type { FxItem } from './types';
import { newId } from './zoom';
import { rng } from './backgrounds';

export type FxCat = 'grade' | 'film' | 'glitch' | 'motion' | 'frame' | 'burst' | 'focus';
export interface FxDef { id: string; name: string; bn: string; cat: FxCat; ms: number; color?: string }
const F = (id: string, name: string, bn: string, cat: FxCat, ms = 3000, color?: string): FxDef => ({ id, name, bn, cat, ms, color });
export const FX_CATS: Array<{ id: FxCat | 'all'; name: string; bn: string }> = [
  { id: 'all', name: 'All', bn: 'সব' }, { id: 'grade', name: 'Colour grades', bn: 'কালার গ্রেড' }, { id: 'film', name: 'Film', bn: 'ফিল্ম' }, { id: 'glitch', name: 'Glitch', bn: 'গ্লিচ' },
  { id: 'motion', name: 'Motion', bn: 'মোশন' }, { id: 'frame', name: 'Frame', bn: 'ফ্রেম' }, { id: 'burst', name: 'Bursts', bn: 'বার্স্ট' }, { id: 'focus', name: 'Focus', bn: 'ফোকাস' },
];
export const FX_DEFS: FxDef[] = [
  F('grade-tealorange', 'Teal & orange', 'টিল ও কমলা', 'grade'), F('grade-warm', 'Warm', 'উষ্ণ', 'grade'), F('grade-cool', 'Cool', 'শীতল', 'grade'),
  F('grade-noir', 'Noir B&W', 'নোয়ার সাদা-কালো', 'grade'), F('grade-vintage', 'Vintage', 'ভিনটেজ', 'grade'), F('grade-pastel', 'Pastel', 'প্যাস্টেল', 'grade'),
  F('grade-vivid', 'Vivid', 'উজ্জ্বল', 'grade'), F('grade-moody', 'Moody', 'মুডি', 'grade'), F('grade-sunset', 'Sunset', 'সূর্যাস্ত', 'grade'),
  F('grade-matrix', 'Matrix green', 'ম্যাট্রিক্স সবুজ', 'grade'), F('grade-faded', 'Faded film', 'ফিকে ফিল্ম', 'grade'), F('grade-bleach', 'Bleach bypass', 'ব্লিচ বাইপাস', 'grade'),
  F('film-grain', 'Film grain', 'ফিল্ম গ্রেইন', 'film'), F('vhs', 'VHS', 'ভিএইচএস', 'film'), F('light-leak', 'Light leak', 'লাইট লিক', 'film'),
  F('old-film', 'Old film', 'পুরনো ফিল্ম', 'film'), F('scanlines', 'Scanlines', 'স্ক্যানলাইন', 'film'), F('bloom', 'Bloom glow', 'ব্লুম আভা', 'film'),
  F('glitch', 'Glitch', 'গ্লিচ', 'glitch', 1200), F('rgb-split', 'RGB split', 'আরজিবি স্প্লিট', 'glitch', 1500), F('pixelate', 'Pixelate', 'পিক্সেলেট', 'glitch', 1500),
  F('duotone-indigo', 'Duotone indigo', 'ডুয়োটোন ইন্ডিগো', 'glitch', 3000, '#5b4bd6'), F('duotone-sunset', 'Duotone sunset', 'ডুয়োটোন সানসেট', 'glitch', 3000, '#ff5e7e'), F('duotone-mint', 'Duotone mint', 'ডুয়োটোন মিন্ট', 'glitch', 3000, '#16a36a'),
  F('zoom-blur', 'Zoom blur', 'জুম ব্লার', 'motion', 900), F('motion-blur', 'Motion blur', 'মোশন ব্লার', 'motion', 900), F('shake', 'Camera shake', 'ক্যামেরা কাঁপুনি', 'motion', 800),
  F('flash', 'Flash', 'ফ্ল্যাশ', 'motion', 500), F('bars-cinema', 'Cinematic bars', 'সিনেমাটিক বার', 'frame', 5000), F('bars-wide', 'Widescreen 2.39', 'ওয়াইডস্ক্রিন ২.৩৯', 'frame', 5000),
  F('vignette', 'Vignette', 'ভিনিয়েট', 'frame', 5000), F('confetti', 'Confetti burst', 'কনফেটি বার্স্ট', 'burst', 2200), F('emoji-burst', 'Emoji burst', 'ইমোজি বার্স্ট', 'burst', 2200),
  F('hearts-burst', 'Hearts burst', 'হার্ট বার্স্ট', 'burst', 2200), F('stars-burst', 'Stars burst', 'তারা বার্স্ট', 'burst', 2200), F('spot-soft', 'Soft spotlight', 'নরম স্পটলাইট', 'focus'),
  F('spot-tunnel', 'Tunnel spotlight', 'টানেল স্পটলাইট', 'focus'), F('spot-hard', 'Hard spotlight', 'শক্ত স্পটলাইট', 'focus'), F('magnifier', 'Magnifier lens', 'ম্যাগনিফায়ার লেন্স', 'focus'),
];
export const fxDef = (id: string) => FX_DEFS.find((f) => f.id === id) ?? null;
export function searchFx(q: string, cat = 'all') { const s = q.trim().toLowerCase(); return FX_DEFS.filter((f) => (cat === 'all' || f.cat === cat) && (!s || f.name.toLowerCase().includes(s) || f.bn.includes(s) || f.id.includes(s))); }
export function makeFx(effectId: string, at: number, durationMs: number): FxItem {
  const d = fxDef(effectId); const ms = d?.ms ?? 3000;
  return { id: newId('fx'), effectId, start: Math.round(at), end: Math.round(Math.min(durationMs, at + ms)), intensity: 0.8, color: d?.color };
}
/** 0..1 strength of an item at t (250 ms fade in/out; bursts and flashes are one-shot). */
export function fxEnvelope(it: Pick<FxItem, 'start' | 'end'>, t: number, fade = 250) {
  if (t < it.start || t > it.end) return 0;
  const f = Math.min(fade, (it.end - it.start) / 2);
  return Math.max(0, Math.min(1, (t - it.start) / Math.max(1, f), (it.end - t) / Math.max(1, f)));
}
export const activeFx = (items: FxItem[] | undefined, t: number) => (items ?? []).filter((i) => t >= i.start && t <= i.end);
/** CSS filter for a colour grade at strength k (0..1). */
export function gradeFilter(id: string, k: number): string {
  const L = (a: number, b: number) => +(a + (b - a) * k).toFixed(3);
  switch (id) {
    case 'grade-tealorange': return `contrast(${L(1, 1.15)}) saturate(${L(1, 1.25)}) hue-rotate(${L(0, -8)}deg)`;
    case 'grade-warm': return `sepia(${L(0, 0.25)}) saturate(${L(1, 1.2)}) brightness(${L(1, 1.04)})`;
    case 'grade-cool': return `saturate(${L(1, 0.9)}) hue-rotate(${L(0, 12)}deg) brightness(${L(1, 1.02)})`;
    case 'grade-noir': return `grayscale(${L(0, 1)}) contrast(${L(1, 1.3)})`;
    case 'grade-vintage': return `sepia(${L(0, 0.55)}) contrast(${L(1, 0.9)}) brightness(${L(1, 1.05)})`;
    case 'grade-pastel': return `saturate(${L(1, 0.7)}) brightness(${L(1, 1.1)}) contrast(${L(1, 0.88)})`;
    case 'grade-vivid': return `saturate(${L(1, 1.6)}) contrast(${L(1, 1.1)})`;
    case 'grade-moody': return `brightness(${L(1, 0.82)}) contrast(${L(1, 1.2)}) saturate(${L(1, 0.75)})`;
    case 'grade-sunset': return `sepia(${L(0, 0.35)}) saturate(${L(1, 1.5)}) hue-rotate(${L(0, -15)}deg)`;
    case 'grade-matrix': return `sepia(${L(0, 0.6)}) hue-rotate(${L(0, 60)}deg) saturate(${L(1, 1.8)}) brightness(${L(1, 0.9)})`;
    case 'grade-faded': return `contrast(${L(1, 0.75)}) brightness(${L(1, 1.12)}) saturate(${L(1, 0.8)})`;
    case 'grade-bleach': return `saturate(${L(1, 0.45)}) contrast(${L(1, 1.35)})`;
    case 'old-film': return `sepia(${L(0, 0.8)}) contrast(${L(1, 1.1)})`;
    default: return 'none';
  }
}
/** Deterministic camera-shake offset (fraction of the short side) at t. */
export function shakeOffset(seed: number, t: number, k: number) {
  const s = t / 1000;
  return { x: (Math.sin(s * 47 + seed) * 0.6 + Math.sin(s * 91 + seed * 2) * 0.4) * 0.012 * k, y: (Math.cos(s * 53 + seed) * 0.6 + Math.sin(s * 77 + seed * 3) * 0.4) * 0.012 * k, rot: Math.sin(s * 31 + seed) * 0.6 * k };
}
/** Glitch slices for a frame: horizontal bands with x offsets; deterministic for the 80 ms bucket. */
export function glitchSlices(seed: number, t: number, k: number) {
  const r = rng(seed + Math.floor(t / 80) * 7919);
  const n = 3 + Math.floor(r() * 6 * k);
  return Array.from({ length: n }, () => ({ y: r(), h: 0.01 + r() * 0.08, dx: (r() - 0.5) * 0.12 * k }));
}
/** Burst particles (confetti / emoji / hearts / stars): positions at age (ms) relative to the origin (normalized). */
export function burstParticles(seed: number, ageMs: number, n = 28) {
  const r = rng(seed); const s = ageMs / 1000;
  return Array.from({ length: n }, (_, i) => {
    const a = r() * Math.PI * 2, v = 0.25 + r() * 0.55, spin = (r() - 0.5) * 12;
    return { i, x: Math.cos(a) * v * s, y: Math.sin(a) * v * s * 0.8 + 0.6 * s * s, rot: spin * s, size: 0.6 + r() * 0.8, hue: Math.floor(r() * 360), alpha: Math.max(0, 1 - s / 1.6) };
  });
}
