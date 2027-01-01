// Built-in template library (original Cliqzen designs): 10 lower thirds, 10 callouts, 10 title cards, 10 transitions.
import type { TemplateItem, TemplateKind, TransitionKind } from './types';
import { newId } from './zoom';
import { TEMPLATES14 } from './templates14';

export interface TemplateDef { id: string; kind: TemplateKind; name: string; bn: string; text: string; sub?: string; color: string; accent: string; ms: number; x: number; y: number }

const LT = (id: string, name: string, bn: string, color: string, accent: string): TemplateDef => ({ id, kind: 'lower', name, bn, text: 'Bonna Rahman', sub: 'Product designer', color, accent, ms: 4000, x: 0.06, y: 0.8 });
const CO = (id: string, name: string, bn: string, text: string, color: string, accent: string): TemplateDef => ({ id, kind: 'callout', name, bn, text, color, accent, ms: 3000, x: 0.62, y: 0.3 });
const TC = (id: string, name: string, bn: string, color: string, accent: string, sub = 'Step-by-step demo'): TemplateDef => ({ id, kind: 'title', name, bn, text: 'Getting started', sub, color, accent, ms: 2500, x: 0.5, y: 0.5 });

export const TEMPLATES: TemplateDef[] = [
  LT('lt-bar', 'Accent bar', 'অ্যাকসেন্ট বার', '#1c1a3d', '#ffb020'),
  LT('lt-pill', 'Pill', 'পিল', '#5b4bd6', '#ffd24d'),
  LT('lt-glass', 'Frosted', 'ফ্রস্টেড', '#ffffff', '#5b4bd6'),
  LT('lt-split', 'Two-tone', 'দুই রঙা', '#ff8a3d', '#1c1a3d'),
  LT('lt-underline', 'Underline', 'আন্ডারলাইন', '#ffffff', '#ff8a3d'),
  LT('lt-tag', 'Tag on top', 'উপরে ট্যাগ', '#14142b', '#3ddc97'),
  LT('lt-gradient', 'Sunrise', 'সূর্যোদয়', '#ffb020', '#ff5e7e'),
  LT('lt-outline', 'Outline', 'আউটলাইন', '#ffffff', '#ffffff'),
  LT('lt-stack', 'Stacked', 'স্তূপ', '#1c1a3d', '#ffd24d'),
  LT('lt-minimal', 'Minimal', 'মিনিমাল', '#ffffff', '#ffc94a'),
  CO('co-bubble', 'Speech bubble', 'কথার বাবল', 'Click here!', '#ffffff', '#5b4bd6'),
  CO('co-badge', 'Step badge', 'ধাপ ব্যাজ', 'Open Settings', '#5b4bd6', '#ffd24d'),
  CO('co-pointer', 'Pointer box', 'পয়েন্টার বক্স', 'This button saves', '#1c1a3d', '#ff8a3d'),
  CO('co-sticky', 'Sticky note', 'স্টিকি নোট', 'Remember this', '#ffe57a', '#e0a800'),
  CO('co-ring', 'Pulse ring', 'পালস রিং', 'Look here', '#ff8a3d', '#ffffff'),
  CO('co-tip', 'Pro tip', 'প্রো টিপ', 'Tip: use Ctrl+S', '#eef8f2', '#16a36a'),
  CO('co-warning', 'Warning', 'সতর্কতা', 'Careful!', '#fff1e6', '#e8590c'),
  CO('co-check', 'Done', 'সম্পন্ন', 'Saved', '#e9fbf2', '#16a36a'),
  CO('co-key', 'Key cap', 'কী-ক্যাপ', 'Ctrl + K', '#ffffff', '#1c1a3d'),
  CO('co-new', 'New burst', 'নতুন', 'NEW', '#ff5e7e', '#ffd24d'),
  TC('tc-center', 'Centered', 'মাঝখানে', '#1c1a3d', '#ffb020'),
  TC('tc-split', 'Split panel', 'দুই প্যানেল', '#5b4bd6', '#ffd24d'),
  TC('tc-bold', 'Bold type', 'বোল্ড', '#ff8a3d', '#1c1a3d'),
  TC('tc-gradient', 'Indigo glow', 'ইন্ডিগো আভা', '#3b2fb0', '#ff9a2e'),
  TC('tc-chapter', 'Chapter number', 'অধ্যায় নম্বর', '#14142b', '#ffc94a', 'Chapter 1'),
  TC('tc-frame', 'Framed', 'ফ্রেমে', '#faf6ef', '#5b4bd6'),
  TC('tc-stripe', 'Stripes', 'স্ট্রাইপ', '#1c1a3d', '#ff8a3d'),
  TC('tc-minimal', 'Minimal', 'মিনিমাল', '#ffffff', '#1c1a3d'),
  TC('tc-quote', 'Quote', 'উক্তি', '#24203f', '#ffd24d', '— Bonna'),
  TC('tc-blocks', 'Colour blocks', 'রঙের ব্লক', '#ffd24d', '#5b4bd6'),
];

export const TRANSITIONS: Array<{ id: TransitionKind; name: string; bn: string }> = [
  { id: 'fade', name: 'Fade through black', bn: 'কালোয় ফেড' },
  { id: 'dipWhite', name: 'Dip to white', bn: 'সাদায় ডিপ' },
  { id: 'slideLeft', name: 'Slide left', bn: 'বামে স্লাইড' },
  { id: 'slideRight', name: 'Slide right', bn: 'ডানে স্লাইড' },
  { id: 'slideUp', name: 'Slide up', bn: 'উপরে স্লাইড' },
  { id: 'zoomIn', name: 'Zoom in', bn: 'জুম ইন' },
  { id: 'zoomOut', name: 'Zoom out', bn: 'জুম আউট' },
  { id: 'blur', name: 'Blur', bn: 'ঝাপসা' },
  { id: 'wipe', name: 'Wipe', bn: 'ওয়াইপ' },
  { id: 'spin', name: 'Spin', bn: 'ঘূর্ণি' },
];

export const templateById = (id: string): TemplateDef | undefined => TEMPLATES.find((t) => t.id === id) ?? TEMPLATES14.find((t) => t.id === id);

/** New timeline item from a template at source time `at`. */
export function makeTemplateItem(def: TemplateDef, at: number, durationMs: number): TemplateItem {
  return { id: newId('tpl'), kind: def.kind, templateId: def.id, start: Math.round(at), end: Math.round(Math.min(durationMs, at + def.ms)), x: def.x, y: def.y, text: def.text, sub: def.sub, color: def.color, accent: def.accent };
}

export const TPL_IN_MS = 450, TPL_OUT_MS = 350;
/** In/out animation progress for a template item at source time t. */
export function templateAnim(item: Pick<TemplateItem, 'start' | 'end'>, t: number) {
  if (t < item.start || t > item.end) return null;
  const kin = Math.min(1, (t - item.start) / TPL_IN_MS);
  const kout = Math.min(1, (item.end - t) / TPL_OUT_MS);
  return { kin, kout, k: Math.min(kin, kout), life: (t - item.start) / Math.max(1, item.end - item.start) };
}
