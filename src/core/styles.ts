// v1.4 — one-click style presets: background + padding + radius + shadow + cursor + caption style together.
import type { EditState, LookSettings, CursorSettings, CaptionStyle } from './types';

export interface StylePreset { id: string; name: string; bn: string; look: Partial<LookSettings>; bg: LookSettings['background']; cursor: Partial<CursorSettings>; caption: Partial<CaptionStyle>; swatch: string[] }
const bgP = (presetId: string): LookSettings['background'] => ({ type: 'preset', presetId, gradientId: 'mango-indigo', color: '#1e1b4b' });
const bgG = (gradientId: string): LookSettings['background'] => ({ type: 'gradient', gradientId, color: '#1e1b4b' });
const bgS = (color: string): LookSettings['background'] => ({ type: 'solid', gradientId: 'mango-indigo', color });

export const STYLE_PRESETS: StylePreset[] = [
  { id: 'modern-clean', name: 'Modern Clean', bn: 'মডার্ন ক্লিন', bg: bgP('mesh-mint'), look: { padding: 0.07, radius: 16, shadow: 0.45 }, cursor: { style: 'mac-clean', size: 1.5, clickStyle: 'soft', clickColor: '#5b4bd6' }, caption: { font: 'Inter', color: '#14142b', bg: '#ffffff', bgOpacity: 0.92, highlight: '#5b4bd6', kinetic: 'pop' }, swatch: ['#ccfbf1', '#5b4bd6'] },
  { id: 'glass', name: 'Glass', bn: 'গ্লাস', bg: bgP('glass-sky'), look: { padding: 0.09, radius: 26, shadow: 0.6 }, cursor: { style: 'glass', size: 1.7, clickStyle: 'ring', clickColor: '#7dd3fc' }, caption: { font: 'Inter', color: '#ffffff', bg: '#1e293b', bgOpacity: 0.45, highlight: '#7dd3fc', kinetic: 'pop' }, swatch: ['#eaf4ff', '#a5b4fc'] },
  { id: 'neon-dark', name: 'Neon Dark', bn: 'নিয়ন ডার্ক', bg: bgP('neon-glow'), look: { padding: 0.06, radius: 14, shadow: 0.9 }, cursor: { style: 'neon-cyan', size: 1.7, clickStyle: 'neon', clickColor: '#00f5d4', trail: 0.5 }, caption: { font: 'Inter', color: '#ffffff', bg: '#000000', bgOpacity: 0.6, highlight: '#f15bb5', kinetic: 'tiktok' }, swatch: ['#050510', '#00f5d4'] },
  { id: 'minimal-paper', name: 'Minimal Paper', bn: 'মিনিমাল পেপার', bg: bgP('pat-dots'), look: { padding: 0.08, radius: 10, shadow: 0.25 }, cursor: { style: 'win-black', size: 1.4, clickStyle: 'ripple', clickColor: '#1c1a3d' }, caption: { font: 'Inter', color: '#1c1a3d', bg: '#faf6ef', bgOpacity: 0.95, highlight: '#ff8a3d', kinetic: 'none' }, swatch: ['#f7f3ea', '#1c1a3d'] },
  { id: 'bold-creator', name: 'Bold Creator', bn: 'বোল্ড ক্রিয়েটর', bg: bgP('mesh-sunset'), look: { padding: 0.05, radius: 22, shadow: 0.75 }, cursor: { style: 'big-contrast', size: 2, clickStyle: 'burst', clickColor: '#ffc94a', burst: 'confetti' }, caption: { font: 'Inter', color: '#ffffff', bg: '#000000', bgOpacity: 0, highlight: '#ffd24d', kinetic: 'tiktok', fontSize: 64 }, swatch: ['#ff5e7e', '#ffc94a'] },
  { id: 'soft-pastel', name: 'Soft Pastel', bn: 'সফট প্যাস্টেল', bg: bgP('pastel-cotton'), look: { padding: 0.08, radius: 24, shadow: 0.35 }, cursor: { style: 'cute-heart', size: 1.7, clickStyle: 'soft', clickColor: '#f472b6' }, caption: { font: 'Inter', color: '#4c1d95', bg: '#ffffff', bgOpacity: 0.85, highlight: '#f472b6', kinetic: 'bounce' }, swatch: ['#fbcfe8', '#c7d2fe'] },
  { id: 'warm-studio', name: 'Warm Studio', bn: 'ওয়ার্ম স্টুডিও', bg: bgG('sunrise-pop'), look: { padding: 0.07, radius: 18, shadow: 0.6 }, cursor: { style: 'arrow', size: 1.6, clickStyle: 'ripple', clickColor: '#ffb020' }, caption: { font: 'Inter', color: '#ffffff', bg: '#1c1a3d', bgOpacity: 0.75, highlight: '#ffc94a', kinetic: 'pop' }, swatch: ['#ff8a3d', '#ffc94a'] },
  { id: 'midnight-pro', name: 'Midnight Pro', bn: 'মিডনাইট প্রো', bg: bgP('aurora-ocean'), look: { padding: 0.07, radius: 14, shadow: 0.85 }, cursor: { style: 'mac-clean', size: 1.5, clickStyle: 'ring', clickColor: '#38bdf8' }, caption: { font: 'Inter', color: '#e0f2fe', bg: '#020617', bgOpacity: 0.7, highlight: '#38bdf8', kinetic: 'karaoke' }, swatch: ['#020617', '#38bdf8'] },
  { id: 'retro-grain', name: 'Retro Grain', bn: 'রেট্রো গ্রেইন', bg: bgP('grain-ember'), look: { padding: 0.08, radius: 8, shadow: 0.7 }, cursor: { style: 'pixel', size: 1.6, clickStyle: 'square', clickColor: '#fbbf24' }, caption: { font: 'JetBrains Mono', color: '#fff7ed', bg: '#1c1917', bgOpacity: 0.8, highlight: '#fbbf24', kinetic: 'none' }, swatch: ['#7c2d12', '#fbbf24'] },
  { id: 'fresh-mint', name: 'Fresh Mint', bn: 'ফ্রেশ মিন্ট', bg: bgP('glass-lime'), look: { padding: 0.07, radius: 20, shadow: 0.4 }, cursor: { style: 'dot-green', size: 1.6, clickStyle: 'soft', clickColor: '#16a36a' }, caption: { font: 'Inter', color: '#064e3b', bg: '#ffffff', bgOpacity: 0.9, highlight: '#16a36a', kinetic: 'pop' }, swatch: ['#bef264', '#5eead4'] },
  { id: 'blueprint', name: 'Blueprint', bn: 'ব্লুপ্রিন্ট', bg: bgP('pat-grid'), look: { padding: 0.07, radius: 6, shadow: 0.5 }, cursor: { style: 'win-white', size: 1.5, clickStyle: 'crosshair', clickColor: '#ffffff' }, caption: { font: 'JetBrains Mono', color: '#ffffff', bg: '#0b3a6e', bgOpacity: 0.85, highlight: '#7dd3fc', kinetic: 'none' }, swatch: ['#0b3a6e', '#5fa0dd'] },
  { id: 'cinema', name: 'Cinema', bn: 'সিনেমা', bg: bgS('#08080c'), look: { padding: 0.03, radius: 0, shadow: 0 }, cursor: { style: 'ring-trail', size: 1.4, clickStyle: 'ring', clickColor: '#ffffff' }, caption: { font: 'Inter', color: '#ffffff', bg: '#000000', bgOpacity: 0, highlight: '#ffd24d', kinetic: 'none' }, swatch: ['#08080c', '#44444c'] },
];
export const styleById = (id: string) => STYLE_PRESETS.find((s) => s.id === id) ?? null;

/** Apply a style in one step (keeps aspect, vertical settings and everything else). */
export function applyStyle(edit: EditState, id: string): EditState {
  const s = styleById(id); if (!s) return edit;
  const cap = edit.captionStyle ? { ...edit.captionStyle, ...s.caption } : edit.captionStyle;
  return { ...edit, styleId: id, look: { ...edit.look, ...s.look, background: { ...edit.look.background, ...s.bg } }, cursor: { ...edit.cursor, ...s.cursor }, captionStyle: cap };
}
