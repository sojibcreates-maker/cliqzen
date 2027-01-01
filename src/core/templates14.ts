// v1.4 — 61 more own templates (lower thirds 15, callouts 10, title/intro 10, outros/subscribe 8, social 5,
// progress 3) + 15 transitions. Each uses a drawing "style" (renderer/render/templates14.ts) with its own colours.
import type { TemplateKind, TransitionKind } from './types';
import type { TemplateDef } from './templates';

export interface TemplateDef14 extends TemplateDef { style: string; cat: string }
const T = (id: string, kind: TemplateKind, style: string, name: string, bn: string, text: string, sub: string | undefined, color: string, accent: string, ms: number, x: number, y: number): TemplateDef14 =>
  ({ id, kind, style, cat: kind, name, bn, text, sub, color, accent, ms, x, y });
const LT = (n: number, style: string, name: string, bn: string, color: string, accent: string) => T(`x-lt${n}`, 'lower', style, name, bn, 'Bonna Rahman', 'Creator · Cliqzen', color, accent, 4000, 0.06, 0.8);
const CO = (n: number, style: string, name: string, bn: string, text: string, color: string, accent: string) => T(`x-co${n}`, 'callout', style, name, bn, text, undefined, color, accent, 3000, 0.6, 0.32);
const TI = (n: number, style: string, name: string, bn: string, color: string, accent: string, sub = 'Episode 01') => T(`x-ti${n}`, 'title', style, name, bn, 'Build it faster', sub, color, accent, 2600, 0.5, 0.5);
const OU = (n: number, style: string, name: string, bn: string, color: string, accent: string, text = 'Subscribe', sub = 'for more tutorials') => T(`x-ou${n}`, 'outro', style, name, bn, text, sub, color, accent, 4000, 0.5, 0.5);
const SO = (n: number, style: string, name: string, bn: string, color: string, accent: string, sub: string) => T(`x-so${n}`, 'social', style, name, bn, '@bonna.studio', sub, color, accent, 4000, 0.06, 0.12);
const PR = (n: number, style: string, name: string, bn: string, color: string, accent: string) => T(`x-pr${n}`, 'progress', style, name, bn, 'Step 2 of 5', undefined, color, accent, 60000, 0, 0.985);

export const TEMPLATES14: TemplateDef14[] = [
  LT(1, 'slant', 'Slanted ribbon', 'তির্যক ফিতা', '#1c1a3d', '#ff8a3d'), LT(2, 'slant', 'Slanted violet', 'তির্যক বেগুনি', '#5b4bd6', '#ffd24d'),
  LT(3, 'glassCard', 'Glass card', 'গ্লাস কার্ড', '#ffffff', '#5b4bd6'), LT(4, 'glassCard', 'Dark glass card', 'গাঢ় গ্লাস কার্ড', '#14142b', '#3ddc97'),
  LT(5, 'neonLine', 'Neon line', 'নিয়ন লাইন', '#0b0b16', '#00f5d4'), LT(6, 'neonLine', 'Neon pink line', 'নিয়ন গোলাপি', '#0b0b16', '#ff2bd6'),
  LT(7, 'boxStack', 'Box stack', 'বক্স স্ট্যাক', '#ffc94a', '#1c1a3d'), LT(8, 'boxStack', 'Mint boxes', 'মিন্ট বক্স', '#3ddc97', '#0b3a2e'),
  LT(9, 'gradBar', 'Gradient bar', 'গ্রেডিয়েন্ট বার', '#ff5e7e', '#ffc94a'), LT(10, 'gradBar', 'Ocean bar', 'সাগর বার', '#0ea5e9', '#4338ca'),
  LT(11, 'avatar', 'Avatar badge', 'অ্যাভাটার ব্যাজ', '#ffffff', '#ff8a3d'), LT(12, 'avatar', 'Avatar dark', 'অ্যাভাটার গাঢ়', '#1c1a3d', '#ffc94a'),
  LT(13, 'ticker', 'News ticker', 'নিউজ টিকার', '#e5484d', '#ffffff'), LT(14, 'bracket', 'Brackets', 'ব্র্যাকেট', '#ffffff', '#ffc94a'), LT(15, 'bracket', 'Violet brackets', 'বেগুনি ব্র্যাকেট', '#ffffff', '#8b5cf6'),
  CO(1, 'arrowNote', 'Arrow note', 'তীর নোট', 'Click here', '#ffffff', '#ff8a3d'), CO(2, 'arrowNote', 'Dark arrow note', 'গাঢ় তীর নোট', 'Open menu', '#1c1a3d', '#ffc94a'),
  CO(3, 'numberDot', 'Number step', 'নম্বর ধাপ', 'Fill the form', '#5b4bd6', '#ffffff'), CO(4, 'numberDot', 'Orange step', 'কমলা ধাপ', 'Press Save', '#ff8a3d', '#ffffff'),
  CO(5, 'glassTip', 'Glass tip', 'গ্লাস টিপ', 'Shortcut: Ctrl+K', '#ffffff', '#0ea5e9'), CO(6, 'neonBox', 'Neon box', 'নিয়ন বক্স', 'Watch this', '#0b0b16', '#00f5d4'),
  CO(7, 'handDrawn', 'Hand-drawn circle', 'হাতে আঁকা বৃত্ত', 'Here!', '#ffffff', '#e5484d'), CO(8, 'handDrawn', 'Marker circle', 'মার্কার বৃত্ত', 'Important', '#ffffff', '#ffc94a'),
  CO(9, 'emojiPop', 'Pop label', 'পপ লেবেল', 'WOW', '#ffd24d', '#1c1a3d'), CO(10, 'emojiPop', 'Pink pop', 'গোলাপি পপ', 'NEW!', '#ff5e7e', '#ffffff'),
  TI(1, 'bigType', 'Big type', 'বড় অক্ষর', '#1c1a3d', '#ffc94a'), TI(2, 'bigType', 'Big type light', 'বড় অক্ষর সাদা', '#faf6ef', '#ff8a3d'),
  TI(3, 'gradTitle', 'Gradient title', 'গ্রেডিয়েন্ট শিরোনাম', '#5b4bd6', '#ff8a3d'), TI(4, 'gradTitle', 'Aurora title', 'অরোরা শিরোনাম', '#0ea5e9', '#a855f7'),
  TI(5, 'neonTitle', 'Neon title', 'নিয়ন শিরোনাম', '#07051a', '#ff2bd6'), TI(6, 'glassTitle', 'Glass title', 'গ্লাস শিরোনাম', '#eaf4ff', '#5b4bd6'),
  TI(7, 'episode', 'Episode card', 'এপিসোড কার্ড', '#1c1a3d', '#3ddc97', 'EP 07'), TI(8, 'episode', 'Episode warm', 'এপিসোড উষ্ণ', '#ff8a3d', '#1c1a3d', 'EP 12'),
  TI(9, 'typeOn', 'Typewriter intro', 'টাইপরাইটার ইন্ট্রো', '#0b0b16', '#b6ff00', '> npm run build'), TI(10, 'circleReveal', 'Circle reveal', 'বৃত্ত উন্মোচন', '#ffc94a', '#1c1a3d'),
  OU(1, 'subscribe', 'Subscribe button', 'সাবস্ক্রাইব বাটন', '#ffffff', '#e5484d'), OU(2, 'subscribe', 'Subscribe dark', 'সাবস্ক্রাইব গাঢ়', '#1c1a3d', '#e5484d'),
  OU(3, 'endCard', 'End card', 'এন্ড কার্ড', '#1c1a3d', '#ffc94a', 'Thanks for watching', 'See you next time'), OU(4, 'endCard', 'End card violet', 'এন্ড কার্ড বেগুনি', '#5b4bd6', '#ffffff', 'Thanks for watching', 'New video every week'),
  OU(5, 'likeBell', 'Like + bell', 'লাইক + বেল', '#ffffff', '#ff8a3d', 'Like & subscribe', 'Turn on notifications'), OU(6, 'likeBell', 'Like + bell neon', 'লাইক + বেল নিয়ন', '#0b0b16', '#00f5d4', 'Like & subscribe', 'Turn on notifications'),
  OU(7, 'followCta', 'Follow for more', 'আরো জন্য ফলো', '#ff5e7e', '#ffffff', 'Follow for more', '@bonna.studio'), OU(8, 'followCta', 'Follow mint', 'ফলো মিন্ট', '#3ddc97', '#0b3a2e', 'Follow for part 2', '@bonna.studio'),
  SO(1, 'handle', 'YouTube handle', 'ইউটিউব হ্যান্ডেল', '#ffffff', '#e5484d', 'YouTube'), SO(2, 'handle', 'TikTok handle', 'টিকটক হ্যান্ডেল', '#0b0b16', '#2de2ff', 'TikTok'),
  SO(3, 'handle', 'Instagram handle', 'ইনস্টাগ্রাম হ্যান্ডেল', '#ffffff', '#f15bb5', 'Instagram'), SO(4, 'handle', 'Facebook handle', 'ফেসবুক হ্যান্ডেল', '#ffffff', '#1877f2', 'Facebook'),
  SO(5, 'handleStack', 'All socials', 'সব সোশ্যাল', '#1c1a3d', '#ffc94a', 'YouTube · TikTok · Instagram'),
  PR(1, 'progressBar', 'Progress bar', 'প্রগ্রেস বার', '#1c1a3d', '#ff8a3d'), PR(2, 'progressSteps', 'Step dots', 'ধাপ বিন্দু', '#ffffff', '#5b4bd6'), PR(3, 'progressGlow', 'Glow bar', 'আভা বার', '#0b0b16', '#00f5d4'),
];
export const TRANSITIONS14: Array<{ id: TransitionKind; name: string; bn: string }> = [
  { id: 'whipLeft', name: 'Whip pan left', bn: 'হুইপ প্যান বামে' }, { id: 'whipRight', name: 'Whip pan right', bn: 'হুইপ প্যান ডানে' },
  { id: 'zoomThrough', name: 'Zoom through', bn: 'জুম থ্রু' }, { id: 'glitch', name: 'Glitch', bn: 'গ্লিচ' }, { id: 'ink', name: 'Ink blot', bn: 'কালির ছোপ' },
  { id: 'iris', name: 'Iris circle', bn: 'আইরিস বৃত্ত' }, { id: 'slideDown', name: 'Slide down', bn: 'নিচে স্লাইড' }, { id: 'pushLeft', name: 'Push left', bn: 'বামে পুশ' },
  { id: 'spinZoom', name: 'Spin zoom', bn: 'ঘূর্ণি জুম' }, { id: 'wipeDown', name: 'Wipe down', bn: 'নিচে ওয়াইপ' }, { id: 'wipeDiag', name: 'Diagonal wipe', bn: 'তির্যক ওয়াইপ' },
  { id: 'pixelate', name: 'Pixelate', bn: 'পিক্সেলেট' }, { id: 'flash', name: 'Flash white', bn: 'সাদা ফ্ল্যাশ' }, { id: 'rgbSplit', name: 'RGB split', bn: 'আরজিবি স্প্লিট' }, { id: 'blinds', name: 'Blinds', bn: 'ব্লাইন্ডস' },
];
export const TEMPLATE_CATS: Array<{ id: string; name: string; bn: string }> = [
  { id: 'all', name: 'All', bn: 'সব' }, { id: 'lower', name: 'Lower thirds', bn: 'লোয়ার থার্ড' }, { id: 'callout', name: 'Callouts', bn: 'কলআউট' }, { id: 'title', name: 'Titles & intros', bn: 'শিরোনাম ও ইন্ট্রো' },
  { id: 'outro', name: 'Outros & CTA', bn: 'আউট্রো ও সিটিএ' }, { id: 'social', name: 'Social handles', bn: 'সোশ্যাল হ্যান্ডেল' }, { id: 'progress', name: 'Progress bars', bn: 'প্রগ্রেস বার' }, { id: 'transition', name: 'Transitions', bn: 'ট্রানজিশন' },
];
export const template14ById = (id: string) => TEMPLATES14.find((t) => t.id === id);
/** Transition parameters for the v1.4 kinds (same shape as core/effects transitionParams, plus extras). */
export function transition14Params(kind: TransitionKind, p: number) {
  const a = Math.abs(p), vis = a * a * (3 - 2 * a), dir = p < 0 ? -1 : 1, inv = 1 - vis;
  const base = { alpha: 1, color: '#000000', dx: 0, dy: 0, scale: 1, blur: 0, rot: 0, wipe: 1, circle: -1, rgb: 0, pixel: 0, flash: 0, blinds: 0, wipeY: 1, diag: 1 };
  switch (kind) {
    case 'whipLeft': return { ...base, dx: inv * (p < 0 ? -1.1 : 1.1), blur: inv * 40 };
    case 'whipRight': return { ...base, dx: inv * (p < 0 ? 1.1 : -1.1), blur: inv * 40 };
    case 'zoomThrough': return { ...base, scale: 1 + inv * (dir < 0 ? 2.2 : 0.6), alpha: 0.3 + 0.7 * vis, blur: inv * 14 };
    case 'glitch': return { ...base, rgb: inv * 30, dx: (Math.sin(a * 90) * 0.03) * inv };
    case 'ink': return { ...base, circle: p < 0 ? vis : vis, color: '#14142b' };
    case 'iris': return { ...base, circle: vis, color: '#000000' };
    case 'slideDown': return { ...base, dy: inv * (p < 0 ? 1 : -1) };
    case 'pushLeft': return { ...base, dx: inv * (p < 0 ? -1 : 1), scale: 1 - inv * 0.08 };
    case 'spinZoom': return { ...base, rot: inv * 180 * dir, scale: 1 - inv * 0.7, alpha: 0.4 + 0.6 * vis };
    case 'wipeDown': return { ...base, wipeY: vis };
    case 'wipeDiag': return { ...base, diag: vis };
    case 'pixelate': return { ...base, pixel: inv };
    case 'flash': return { ...base, flash: inv };
    case 'rgbSplit': return { ...base, rgb: inv * 50, scale: 1 + inv * 0.05 };
    case 'blinds': return { ...base, blinds: vis };
    default: return null;
  }
}
