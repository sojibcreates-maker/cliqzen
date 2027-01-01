// v1.4 — procedural background library: every background is generated in code from a few colours + a seed
// (mesh gradients, aurora, glass blobs, grain, pastel, neon, abstract shapes, geometric patterns, animated).
// No bitmaps, no copied wallpapers. Drawing lives in renderer/render/backgrounds.ts.
export type BgKind = 'mesh' | 'aurora' | 'blobs' | 'grain' | 'pastel' | 'neon' | 'shapes' | 'pattern';
export type BgCat = 'mesh' | 'aurora' | 'glass' | 'grain' | 'pastel' | 'neon' | 'abstract' | 'pattern' | 'animated';
export interface BgDef { id: string; name: string; bn: string; cat: BgCat; kind: BgKind; colors: string[]; base: string; seed: number; animated?: boolean; variant?: string }

export const BG_CATS: Array<{ id: BgCat | 'all' | 'fav'; name: string; bn: string }> = [
  { id: 'all', name: 'All', bn: 'সব' }, { id: 'fav', name: 'Favourites', bn: 'প্রিয়' }, { id: 'mesh', name: 'Mesh', bn: 'মেশ' },
  { id: 'aurora', name: 'Aurora', bn: 'অরোরা' }, { id: 'glass', name: 'Glass', bn: 'গ্লাস' }, { id: 'grain', name: 'Grain', bn: 'গ্রেইন' },
  { id: 'pastel', name: 'Pastel', bn: 'প্যাস্টেল' }, { id: 'neon', name: 'Neon dark', bn: 'নিয়ন' }, { id: 'abstract', name: 'Abstract', bn: 'অ্যাবস্ট্রাক্ট' },
  { id: 'pattern', name: 'Patterns', bn: 'প্যাটার্ন' }, { id: 'animated', name: 'Animated', bn: 'অ্যানিমেটেড' },
];

let seedN = 11;
const B = (id: string, name: string, bn: string, cat: BgCat, kind: BgKind, base: string, colors: string[], extra: Partial<BgDef> = {}): BgDef =>
  ({ id, name, bn, cat, kind, base, colors, seed: (seedN = (seedN * 48271) % 2147483647), ...extra });

export const BACKGROUNDS: BgDef[] = [
  // mesh gradients
  B('mesh-sunset', 'Sunset mesh', 'সূর্যাস্ত মেশ', 'mesh', 'mesh', '#ff9a62', ['#ff5e7e', '#ffc94a', '#7b5cff', '#ff8a3d']),
  B('mesh-lagoon', 'Lagoon mesh', 'লেগুন মেশ', 'mesh', 'mesh', '#0ea5e9', ['#22d3ee', '#3b82f6', '#a7f3d0', '#1e40af']),
  B('mesh-berry', 'Berry mesh', 'বেরি মেশ', 'mesh', 'mesh', '#9d174d', ['#f472b6', '#7c3aed', '#fb7185', '#4c1d95']),
  B('mesh-citrus', 'Citrus mesh', 'সাইট্রাস মেশ', 'mesh', 'mesh', '#fde047', ['#a3e635', '#fb923c', '#facc15', '#f97316']),
  B('mesh-indigo', 'Indigo mesh', 'ইন্ডিগো মেশ', 'mesh', 'mesh', '#312e81', ['#6366f1', '#a855f7', '#1e3a8a', '#ff9a4d']),
  B('mesh-mint', 'Mint mesh', 'মিন্ট মেশ', 'mesh', 'mesh', '#ccfbf1', ['#5eead4', '#a5f3fc', '#bbf7d0', '#99f6e4']),
  // aurora
  B('aurora-north', 'Northern lights', 'উত্তরের আলো', 'aurora', 'aurora', '#04111f', ['#22d3ee', '#4ade80', '#a78bfa']),
  B('aurora-rose', 'Rose aurora', 'গোলাপি অরোরা', 'aurora', 'aurora', '#1a0b1f', ['#f472b6', '#fb923c', '#c084fc']),
  B('aurora-ocean', 'Ocean aurora', 'সাগর অরোরা', 'aurora', 'aurora', '#020617', ['#38bdf8', '#2dd4bf', '#6366f1']),
  B('aurora-gold', 'Golden aurora', 'সোনালি অরোরা', 'aurora', 'aurora', '#1c1407', ['#fbbf24', '#f97316', '#fde68a']),
  B('aurora-violet', 'Violet veil', 'বেগুনি পর্দা', 'aurora', 'aurora', '#0f0a24', ['#8b5cf6', '#ec4899', '#22d3ee']),
  // glassmorphism blur blobs
  B('glass-peach', 'Peach glass', 'পিচ গ্লাস', 'glass', 'blobs', '#fff1e6', ['#ffb38a', '#ff8fab', '#ffd166'], { variant: 'glass' }),
  B('glass-sky', 'Sky glass', 'আকাশ গ্লাস', 'glass', 'blobs', '#eaf4ff', ['#7dd3fc', '#a5b4fc', '#f0abfc'], { variant: 'glass' }),
  B('glass-lime', 'Lime glass', 'লাইম গ্লাস', 'glass', 'blobs', '#f4ffe8', ['#bef264', '#5eead4', '#fde047'], { variant: 'glass' }),
  B('glass-night', 'Night glass', 'রাতের গ্লাস', 'glass', 'blobs', '#0b1020', ['#6366f1', '#ec4899', '#06b6d4'], { variant: 'glass' }),
  B('glass-cream', 'Cream glass', 'ক্রিম গ্লাস', 'glass', 'blobs', '#faf6ef', ['#ffc94a', '#ff8a3d', '#c4b5fd'], { variant: 'glass' }),
  // grain / noise gradients
  B('grain-ember', 'Ember grain', 'অঙ্গার গ্রেইন', 'grain', 'grain', '#7c2d12', ['#f97316', '#1c1917', '#fbbf24']),
  B('grain-dusk', 'Dusk grain', 'গোধূলি গ্রেইন', 'grain', 'grain', '#312e81', ['#fb7185', '#6d28d9', '#1e1b4b']),
  B('grain-sand', 'Sand grain', 'বালু গ্রেইন', 'grain', 'grain', '#e7d8c1', ['#f5e6cc', '#d6b98c', '#fff7ea']),
  B('grain-forest', 'Forest grain', 'বন গ্রেইন', 'grain', 'grain', '#064e3b', ['#10b981', '#022c22', '#a3e635']),
  B('grain-steel', 'Steel grain', 'স্টিল গ্রেইন', 'grain', 'grain', '#1f2937', ['#64748b', '#0f172a', '#94a3b8']),
  // soft pastel
  B('pastel-cotton', 'Cotton candy', 'কটন ক্যান্ডি', 'pastel', 'pastel', '#fce7f3', ['#fbcfe8', '#c7d2fe', '#bae6fd']),
  B('pastel-lemon', 'Lemon cream', 'লেমন ক্রিম', 'pastel', 'pastel', '#fefce8', ['#fef08a', '#fed7aa', '#d9f99d']),
  B('pastel-lilac', 'Lilac mist', 'লাইলাক কুয়াশা', 'pastel', 'pastel', '#f5f3ff', ['#ddd6fe', '#fbcfe8', '#e0e7ff']),
  B('pastel-seafoam', 'Seafoam', 'সমুদ্রফেনা', 'pastel', 'pastel', '#ecfdf5', ['#a7f3d0', '#bae6fd', '#fef9c3']),
  B('pastel-apricot', 'Apricot', 'অ্যাপ্রিকট', 'pastel', 'pastel', '#fff7ed', ['#fed7aa', '#fecdd3', '#fde68a']),
  // dark neon
  B('neon-grid', 'Neon grid', 'নিয়ন গ্রিড', 'neon', 'neon', '#07051a', ['#ff2bd6', '#2de2ff', '#7a5cff'], { variant: 'grid' }),
  B('neon-glow', 'Neon glow', 'নিয়ন আভা', 'neon', 'neon', '#050510', ['#00f5d4', '#f15bb5', '#fee440'], { variant: 'glow' }),
  B('neon-lines', 'Neon lines', 'নিয়ন রেখা', 'neon', 'neon', '#0a0418', ['#ff4d9d', '#8b5cf6', '#22d3ee'], { variant: 'lines' }),
  B('neon-sunset', 'Synth sunset', 'সিন্থ সূর্যাস্ত', 'neon', 'neon', '#12002a', ['#ff7a18', '#ff2e97', '#6a00f4'], { variant: 'sun' }),
  B('neon-cyber', 'Cyber teal', 'সাইবার টিল', 'neon', 'neon', '#001416', ['#00ffd0', '#00a2ff', '#b6ff00'], { variant: 'glow' }),
  // abstract shapes
  B('shape-confetti', 'Soft confetti', 'নরম কনফেটি', 'abstract', 'shapes', '#fff8ec', ['#ff8a3d', '#5b4bd6', '#ffc94a', '#3ddc97'], { variant: 'confetti' }),
  B('shape-waves', 'Layered waves', 'স্তরে ঢেউ', 'abstract', 'shapes', '#1e1b4b', ['#4338ca', '#6d28d9', '#a855f7', '#f472b6'], { variant: 'waves' }),
  B('shape-circles', 'Orbit circles', 'কক্ষপথ বৃত্ত', 'abstract', 'shapes', '#0f172a', ['#f59e0b', '#ef4444', '#3b82f6'], { variant: 'circles' }),
  B('shape-dunes', 'Dunes', 'বালিয়াড়ি', 'abstract', 'shapes', '#fde68a', ['#f59e0b', '#ea580c', '#9a3412', '#fed7aa'], { variant: 'waves' }),
  B('shape-memphis', 'Memphis', 'মেমফিস', 'abstract', 'shapes', '#fdf2f8', ['#f43f5e', '#0ea5e9', '#facc15', '#111827'], { variant: 'memphis' }),
  // geometric patterns
  B('pat-dots', 'Dot grid', 'ডট গ্রিড', 'pattern', 'pattern', '#f7f3ea', ['#d8cfbf'], { variant: 'dots' }),
  B('pat-grid', 'Blueprint', 'ব্লুপ্রিন্ট', 'pattern', 'pattern', '#0b3a6e', ['#3b82c4', '#5fa0dd'], { variant: 'grid' }),
  B('pat-diag', 'Diagonal stripes', 'তির্যক ডোরা', 'pattern', 'pattern', '#fff3d6', ['#ffd78a'], { variant: 'diag' }),
  B('pat-hex', 'Honeycomb', 'মৌচাক', 'pattern', 'pattern', '#1c1a3d', ['#2d2a5c'], { variant: 'hex' }),
  B('pat-tri', 'Triangles', 'ত্রিভুজ', 'pattern', 'pattern', '#ecfeff', ['#a5f3fc', '#67e8f9'], { variant: 'tri' }),
  B('pat-checker', 'Soft checker', 'নরম চেক', 'pattern', 'pattern', '#f5f3ff', ['#e9e3ff'], { variant: 'checker' }),
  B('pat-waves', 'Wavy lines', 'ঢেউ রেখা', 'pattern', 'pattern', '#fff7ed', ['#fdba74'], { variant: 'wavy' }),
  // animated (slow, subtle — rendered per frame in preview and export)
  B('anim-mesh', 'Drifting mesh', 'ভাসমান মেশ', 'animated', 'mesh', '#3d3ab8', ['#8a54d8', '#ff9a4d', '#3b82f6', '#f472b6'], { animated: true }),
  B('anim-blobs', 'Floating blobs', 'ভাসমান ব্লব', 'animated', 'blobs', '#fff1e6', ['#ff8a3d', '#ffc94a', '#c4b5fd'], { animated: true, variant: 'glass' }),
  B('anim-aurora', 'Living aurora', 'জীবন্ত অরোরা', 'animated', 'aurora', '#030712', ['#22d3ee', '#a3e635', '#e879f9'], { animated: true }),
  B('anim-neon', 'Pulsing neon', 'স্পন্দিত নিয়ন', 'animated', 'neon', '#07051a', ['#ff2bd6', '#2de2ff', '#7a5cff'], { animated: true, variant: 'glow' }),
  B('anim-pastel', 'Breathing pastel', 'শ্বাস নেওয়া প্যাস্টেল', 'animated', 'pastel', '#fdf4ff', ['#f5d0fe', '#bfdbfe', '#fde68a'], { animated: true }),
  B('anim-waves', 'Rolling waves', 'গড়ানো ঢেউ', 'animated', 'shapes', '#0c1445', ['#1d4ed8', '#7c3aed', '#db2777', '#f59e0b'], { animated: true, variant: 'waves' }),
];

export const bgById = (id?: string) => BACKGROUNDS.find((b) => b.id === id) ?? null;
/** Search by name (English or বাংলা), category or colour word. */
export function searchBackgrounds(q: string, cat: string = 'all', favs: string[] = []) {
  const s = q.trim().toLowerCase();
  return BACKGROUNDS.filter((b) => (cat === 'all' || (cat === 'fav' ? favs.includes(b.id) : b.cat === cat))
    && (!s || b.name.toLowerCase().includes(s) || b.bn.includes(s) || b.cat.includes(s) || b.kind.includes(s) || b.id.includes(s)));
}
/** Deterministic PRNG (mulberry32) so a background looks the same in preview and export. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => { a = (a + 0x6d2b79f5) >>> 0; let t = a; t = Math.imul(t ^ (t >>> 15), t | 1); t ^= t + Math.imul(t ^ (t >>> 7), t | 61); return ((t ^ (t >>> 14)) >>> 0) / 4294967296; };
}
/** Mesh / blob control points (normalized), gently orbiting over time when animated (t in ms). */
export function meshPoints(seed: number, n: number, tMs = 0, animated = false) {
  const r = rng(seed);
  return Array.from({ length: n }, (_, i) => {
    const x = r(), y = r(), rad = 0.35 + r() * 0.45, ph = r() * Math.PI * 2, sp = 0.6 + r() * 0.8;
    const a = animated ? (tMs / 1000) * 0.25 * sp + ph : ph;
    const d = animated ? 0.07 : 0;
    return { x: x + Math.cos(a) * d, y: y + Math.sin(a * 0.8) * d, r: rad * (animated ? 1 + 0.06 * Math.sin(a * 1.3 + i) : 1) };
  });
}
/** Time bucket used as the cache key of animated backgrounds (~15 fps redraw is plenty for slow motion). */
export const animBucket = (tMs: number) => Math.floor(tMs / 66);
/** Custom gradient builder: CSS for the swatch. */
export function customCss(stops: string[], angle = 135, radial = false) {
  const st = stops.length >= 2 ? stops : [stops[0] ?? '#5b4bd6', '#ff8a3d'];
  return radial ? `radial-gradient(circle at 30% 30%, ${st.join(', ')})` : `linear-gradient(${angle}deg, ${st.join(', ')})`;
}
