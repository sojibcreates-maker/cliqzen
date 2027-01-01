// AI co-editor: natural-language commands -> a list of edit operations, applied as one undoable change.
// Works with any OpenAI-compatible model; common commands also have a local (no key) implementation.
import type { CaptionWord, EditState } from './types';
import { removeSrcRanges, outputDuration, setSpeed, splitAt, srcToOut } from './timeline';
import { wordCutRanges, type TWord } from './transcript';
import { isFiller } from './captions';
import { newId, normalizeRegion } from './zoom';

export type AiOp =
  | { op: 'cutWords'; from: number; to: number; reason?: string }
  | { op: 'cut'; start: number; end: number; reason?: string }
  | { op: 'keepOnly'; ranges: Array<{ from: number; to: number }>; reason?: string }
  | { op: 'tighten'; maxPauseMs: number; reason?: string }
  | { op: 'zoom'; start: number; end: number; depth?: number; x?: number; y?: number; reason?: string }
  | { op: 'chapter'; at: number; title: string }
  | { op: 'speed'; start: number; end: number; speed: number; reason?: string };

export interface AiPlan { summary: string; ops: AiOp[] }

/** Request body for the model. Words are given with their index so cuts land exactly on word boundaries. */
export function aiEditPrompt(command: string, words: TWord[], durationMs: number) {
  const lines: string[] = [];
  let cur: string[] = [], capStart = 0, lastCap = '';
  const flush = () => { if (cur.length) lines.push(`[${(capStart / 1000).toFixed(1)}s] ${cur.join(' ')}`); cur = []; };
  for (const w of words) {
    if (w.capId !== lastCap) { flush(); capStart = w.start; lastCap = w.capId; }
    cur.push(`${w.i}:${w.text}`);
  }
  flush();
  return {
    messages: [
      {
        role: 'system',
        content: 'You are the editing assistant inside Cliqzen, a screen-recording editor. The user gives a command; you reply ONLY with JSON '
          + '{"summary": string, "ops": [...]} using these operations (times in milliseconds of the original recording, word numbers from the transcript):\n'
          + '{"op":"cutWords","from":n,"to":n,"reason":s} remove words n..n (inclusive)\n'
          + '{"op":"keepOnly","ranges":[{"from":n,"to":n}],"reason":s} keep only these word ranges (for highlights / shorter cuts)\n'
          + '{"op":"cut","start":ms,"end":ms,"reason":s} remove a time range\n'
          + '{"op":"tighten","maxPauseMs":ms} shorten every pause longer than ms\n'
          + '{"op":"zoom","start":ms,"end":ms,"depth":1.5-3}\n{"op":"chapter","at":ms,"title":s}\n{"op":"speed","start":ms,"end":ms,"speed":0.5-3}\n'
          + 'Mistakes are false starts, repeated phrases, filler words and abandoned sentences: keep the last good take. '
          + 'For a highlight of N seconds choose complete sentences whose total length is close to N. Keep the transcript language in titles (Bangla stays Bangla).',
      },
      { role: 'user', content: `Command: ${command}\nRecording length: ${Math.round(durationMs)} ms\nTranscript (word number:word):\n${lines.join('\n') || '(no transcript — only time-based ops are possible)'}` },
    ],
    temperature: 0.2,
  };
}

export function parseAiPlan(content: string): AiPlan {
  const m = content.match(/\{[\s\S]*\}/);
  if (!m) throw new Error('The AI reply was not JSON.');
  const j = JSON.parse(m[0]);
  const ops: AiOp[] = [];
  for (const o of Array.isArray(j.ops) ? j.ops : []) {
    const n = (v: unknown) => (typeof v === 'number' && Number.isFinite(v) ? v : typeof v === 'string' && v.trim() !== '' && Number.isFinite(+v) ? +v : NaN);
    switch (o?.op) {
      case 'cutWords': if (Number.isFinite(n(o.from)) && Number.isFinite(n(o.to))) ops.push({ op: 'cutWords', from: n(o.from), to: n(o.to), reason: o.reason }); break;
      case 'cut': if (Number.isFinite(n(o.start)) && n(o.end) > n(o.start)) ops.push({ op: 'cut', start: n(o.start), end: n(o.end), reason: o.reason }); break;
      case 'keepOnly': if (Array.isArray(o.ranges)) ops.push({ op: 'keepOnly', ranges: o.ranges.map((r: any) => ({ from: n(r.from), to: n(r.to) })).filter((r: any) => Number.isFinite(r.from) && Number.isFinite(r.to)), reason: o.reason }); break;
      case 'tighten': ops.push({ op: 'tighten', maxPauseMs: Number.isFinite(n(o.maxPauseMs)) ? n(o.maxPauseMs) : 400 }); break;
      case 'zoom': if (n(o.end) > n(o.start)) ops.push({ op: 'zoom', start: n(o.start), end: n(o.end), depth: Number.isFinite(n(o.depth)) ? n(o.depth) : 2, x: n(o.x), y: n(o.y), reason: o.reason }); break;
      case 'chapter': if (Number.isFinite(n(o.at))) ops.push({ op: 'chapter', at: n(o.at), title: String(o.title ?? 'Chapter') }); break;
      case 'speed': if (n(o.end) > n(o.start) && n(o.speed) > 0) ops.push({ op: 'speed', start: n(o.start), end: n(o.end), speed: n(o.speed), reason: o.reason }); break;
      default: break;
    }
  }
  return { summary: String(j.summary ?? ''), ops };
}

/** Pauses between words longer than maxPauseMs, shrunk so `keepMs` of silence remains on each side. */
export function pauseRanges(words: CaptionWord[], maxPauseMs: number, keepMs = 140): Array<{ start: number; end: number }> {
  const out: Array<{ start: number; end: number }> = [];
  for (let i = 1; i < words.length; i++) {
    const gap = words[i].start - words[i - 1].end;
    if (gap > maxPauseMs) out.push({ start: words[i - 1].end + keepMs, end: words[i].start - keepMs });
  }
  return out.filter((r) => r.end - r.start > 60);
}

/** Local "remove mistakes": filler words plus immediate repeats of 1–3 words ("I want I want to" -> "I want to"). */
export function mistakeWordIdx(words: CaptionWord[]): number[] {
  const norm = (s: string) => s.toLowerCase().replace(/[^\p{L}\p{M}\p{N}]/gu, '');
  const cut = new Set<number>();
  words.forEach((w, i) => { if (isFiller(w.text)) cut.add(i); });
  // repeats are found on the word sequence without fillers ("Hello um hello" repeats "hello")
  const seq = words.map((_, i) => i).filter((i) => !cut.has(i) && norm(words[i].text));
  for (let n = 3; n >= 1; n--) {
    for (let i = 0; i + 2 * n <= seq.length; i++) {
      let same = true;
      for (let k = 0; k < n; k++) if (norm(words[seq[i + k]].text) !== norm(words[seq[i + n + k]].text)) { same = false; break; }
      if (same) for (let k = 0; k < n; k++) cut.add(seq[i + k]); // keep the second (usually better) take
    }
  }
  return [...cut].sort((a, b) => a - b);
}

/** Local highlight: complete sentences with the most words per second until ~targetMs, kept in story order. */
export function highlightRanges(words: TWord[], targetMs: number): Array<{ from: number; to: number }> {
  const sents: Array<{ from: number; to: number; ms: number; density: number }> = [];
  let a = 0;
  words.forEach((w, i) => {
    if (w.sentenceEnd || i === words.length - 1) {
      const ms = Math.max(200, words[i].end - words[a].start);
      sents.push({ from: a, to: i, ms, density: (i - a + 1) / (ms / 1000) });
      a = i + 1;
    }
  });
  const pick: typeof sents = [];
  let total = 0;
  for (const s of [...sents].sort((x, y) => y.density - x.density)) {
    if (total + s.ms > targetMs * 1.1 && pick.length) continue;
    pick.push(s); total += s.ms;
    if (total >= targetMs * 0.9) break;
  }
  return pick.sort((x, y) => x.from - y.from).map(({ from, to }) => ({ from, to }));
}

/** Turn a typed command into a plan without AI, when the command is one of the common ones. */
export function localPlan(command: string, words: TWord[]): AiPlan | null {
  const c = command.toLowerCase();
  const num = /(\d+)\s*(s|sec|second|সেকেন্ড)/.exec(c);
  if (/(pause|silence|tighten|বিরতি|চুপ)/.test(c)) return { summary: 'Shorten pauses longer than 0.6 s', ops: [{ op: 'tighten', maxPauseMs: 600 }] };
  if (/(mistake|filler|repeat|um|ভুল|অপ্রয়োজনীয়)/.test(c)) {
    const idx = mistakeWordIdx(words);
    const ops: AiOp[] = [];
    let run: [number, number] | null = null;
    for (const i of idx) { if (run && i === run[1] + 1) run[1] = i; else { if (run) ops.push({ op: 'cutWords', from: run[0], to: run[1], reason: 'filler / repeat' }); run = [i, i]; } }
    if (run) ops.push({ op: 'cutWords', from: run[0], to: run[1], reason: 'filler / repeat' });
    return { summary: `Remove ${idx.length} filler or repeated words`, ops };
  }
  if (/(highlight|short|হাইলাইট)/.test(c) && words.length) {
    const target = (num ? +num[1] : 60) * 1000;
    return { summary: `Highlight of about ${Math.round(target / 1000)} s from the densest sentences`, ops: [{ op: 'keepOnly', ranges: highlightRanges(words, target), reason: 'highlight' }] };
  }
  return null;
}

export interface PlanPreview { removedMs: number; beforeMs: number; afterMs: number; lines: Array<{ text: string; kind: 'cut' | 'keep' | 'add' }> }

/** Apply the plan to the edit state. Pure — the editor commits the result as one undoable step. */
export function applyPlan(edit: EditState, plan: AiPlan, words: CaptionWord[], durationMs: number): { edit: EditState; preview: PlanPreview } {
  let e = { ...edit };
  const lines: PlanPreview['lines'] = [];
  const beforeMs = outputDuration(edit.segments);
  const cutRanges: Array<{ start: number; end: number }> = [];
  const textOf = (a: number, b: number) => words.slice(Math.max(0, a), Math.min(words.length, b + 1)).map((w) => w.text).join(' ');
  for (const op of plan.ops) {
    if (op.op === 'cutWords') {
      const a = Math.max(0, Math.min(op.from, op.to)), b = Math.min(words.length - 1, Math.max(op.from, op.to));
      if (b < a) continue;
      cutRanges.push(...wordCutRanges(words, range(a, b)));
      lines.push({ kind: 'cut', text: `“${textOf(a, b)}”${op.reason ? ' — ' + op.reason : ''}` });
    } else if (op.op === 'cut') {
      cutRanges.push({ start: Math.max(0, op.start), end: Math.min(durationMs, op.end) });
      lines.push({ kind: 'cut', text: `${fmt(op.start)} → ${fmt(op.end)}${op.reason ? ' — ' + op.reason : ''}` });
    } else if (op.op === 'keepOnly') {
      const keep = new Set<number>();
      for (const r of op.ranges) for (const i of range(Math.max(0, r.from), Math.min(words.length - 1, r.to))) keep.add(i);
      if (!keep.size) continue;
      const drop = words.map((_, i) => i).filter((i) => !keep.has(i));
      cutRanges.push(...wordCutRanges(words, drop, 80));
      // also drop silence before the first and after the last kept word
      const first = Math.min(...keep), last = Math.max(...keep);
      cutRanges.push({ start: 0, end: Math.max(0, words[first].start - 150) }, { start: words[last].end + 250, end: durationMs });
      for (const r of op.ranges) lines.push({ kind: 'keep', text: `“${textOf(r.from, r.to)}”` });
    } else if (op.op === 'tighten') {
      const p = pauseRanges(words, op.maxPauseMs);
      cutRanges.push(...p);
      lines.push({ kind: 'cut', text: `${p.length} pauses longer than ${(op.maxPauseMs / 1000).toFixed(1)} s` });
    } else if (op.op === 'zoom') {
      const z = normalizeRegion({ id: newId('zoom'), start: op.start, end: op.end, depth: Math.max(1.25, Math.min(4, op.depth ?? 2)), focus: { x: Number.isFinite(op.x!) ? op.x! : 0.5, y: Number.isFinite(op.y!) ? op.y! : 0.5 }, followCursor: !Number.isFinite(op.x!) }, durationMs);
      e = { ...e, zooms: [...e.zooms, z] };
      lines.push({ kind: 'add', text: `Zoom ${z.depth}× at ${fmt(op.start)}` });
    } else if (op.op === 'chapter') {
      e = { ...e, chapters: [...(e.chapters ?? []), { id: newId('chap'), at: Math.round(op.at), title: op.title }].sort((a, b) => a.at - b.at) };
      lines.push({ kind: 'add', text: `Chapter “${op.title}” at ${fmt(op.at)}` });
    } else if (op.op === 'speed') {
      const a = srcToOut(e.segments, op.start), b = srcToOut(e.segments, op.end);
      if (a == null || b == null) continue;
      let segs = splitAt(splitAt(e.segments, a), b);
      const mid = segs.filter((s) => !s.freeze && s.srcStart >= op.start - 1 && s.srcEnd <= op.end + 1);
      for (const s of mid) segs = setSpeed(segs, s.id, op.speed);
      e = { ...e, segments: segs };
      lines.push({ kind: 'add', text: `${op.speed}× speed ${fmt(op.start)} → ${fmt(op.end)}` });
    }
  }
  if (cutRanges.length) e = { ...e, segments: removeSrcRanges(e.segments, mergeRanges(cutRanges)) };
  const afterMs = outputDuration(e.segments);
  return { edit: e, preview: { removedMs: Math.max(0, beforeMs - afterMs), beforeMs, afterMs, lines } };
}

export function mergeRanges(rs: Array<{ start: number; end: number }>) {
  const s = rs.filter((r) => r.end > r.start).sort((a, b) => a.start - b.start);
  const out: Array<{ start: number; end: number }> = [];
  for (const r of s) { const l = out[out.length - 1]; if (l && r.start <= l.end) l.end = Math.max(l.end, r.end); else out.push({ ...r }); }
  return out;
}
const range = (a: number, b: number) => Array.from({ length: Math.max(0, b - a + 1) }, (_, i) => a + i);
const fmt = (ms: number) => { const s = Math.max(0, ms) / 1000; return `${Math.floor(s / 60)}:${(s % 60).toFixed(1).padStart(4, '0')}`; };
