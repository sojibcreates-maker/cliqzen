// v1.4 — tinyasr (github.com/dkaraush/tinyasr, Apache-2.0) output → Cliqzen caption words; model catalogue.
import type { CaptionWord } from './types';

export interface TinyWord { text: string; start: number; end: number; join?: boolean }
/** Which model file recognizes a language (models at huggingface.co/TelegramMessenger/TinyASR/models/). */
export const TINY_MODELS: Array<{ file: string; langs: string[]; mb: number }> = [
  { file: 'bn.tzf', langs: ['bn'], mb: 34.2 },
  { file: 'en-es-it-pt.tzf', langs: ['en', 'es', 'it', 'pt'], mb: 30.7 },
  { file: 'hi-mr-ur.tzf', langs: ['hi', 'mr', 'ur'], mb: 30.4 },
  { file: 'ar.tzf', langs: ['ar'], mb: 29.8 },
  { file: 'fr-de.tzf', langs: ['fr', 'de'], mb: 30.8 },
  { file: 'en-ru-uk.tzf', langs: ['ru', 'uk'], mb: 31.9 },
  { file: 'zh.tzf', langs: ['zh'], mb: 35.5 },
  { file: 'ja.tzf', langs: ['ja'], mb: 37.0 },
  { file: 'ko.tzf', langs: ['ko'], mb: 36.0 },
  { file: 'id-ms.tzf', langs: ['id', 'ms'], mb: 29.9 },
  { file: 'tr-az.tzf', langs: ['tr', 'az'], mb: 29.9 },
  { file: 'vi.tzf', langs: ['vi'], mb: 35.1 },
  { file: 'ta-te-kn-ml.tzf', langs: ['ta', 'te', 'kn', 'ml'], mb: 37.0 },
  { file: 'gu-bn-pa-si-or-as.tzf', langs: ['gu', 'pa', 'si', 'or', 'as'], mb: 36.5 },
  { file: 'fa.tzf', langs: ['fa'], mb: 34.2 },
  { file: 'th-lo.tzf', langs: ['th', 'lo'], mb: 35.1 },
];
export const modelForLang = (lang: string) => TINY_MODELS.find((m) => m.langs.includes(lang.toLowerCase().split('-')[0])) ?? null;
/** Languages tinylid may choose between in "auto": the ones with a model in the catalogue. */
export const LID_CANDIDATES = 'bn,en,hi,ur,ar,es,fr,de,pt,it,ru,uk,zh,ja,ko,id,ms,tr,vi,ta,te,fa,th';
export const HF_MODEL_URL = (file: string) => `https://huggingface.co/TelegramMessenger/TinyASR/resolve/main/models/${file}.gz`;

/** tinyasr words (seconds) → caption words (ms, + offset). Drops paragraph words ("\n"), glues join=true pieces. */
export function tinyToWords(words: TinyWord[], offsetMs = 0): CaptionWord[] {
  const out: CaptionWord[] = [];
  for (const w of words) {
    if (!w || typeof w.text !== 'string') continue;
    const text = w.text.replace(/\s+/g, ' ').trim();
    if (!text) continue;
    const start = Math.round(w.start * 1000) + offsetMs, end = Math.max(Math.round(w.end * 1000) + offsetMs, start + 1);
    if (w.join && out.length) { const p = out[out.length - 1]; p.text += text; p.end = Math.max(p.end, end); continue; }
    // punctuation-only tokens attach to the previous word
    if (/^[\p{P}।॥]+$/u.test(text) && out.length) { const p = out[out.length - 1]; p.text += text; p.end = Math.max(p.end, end); continue; }
    out.push({ start, end, text });
  }
  // keep time order and give zero-length words a minimum span (tinyasr marks short words with ~40 ms)
  out.sort((a, b) => a.start - b.start);
  for (let i = 0; i < out.length; i++) {
    const next = out[i + 1]?.start ?? Infinity;
    if (out[i].end - out[i].start < 120) out[i].end = Math.min(next, out[i].start + 120);
  }
  return out;
}
/** Parse the JSON strings tinyasr_file_next returns (arrays of words) into one list. */
export function parseTinyChunks(chunks: string[]): TinyWord[] {
  const out: TinyWord[] = [];
  for (const c of chunks) { try { const a = JSON.parse(c); if (Array.isArray(a)) out.push(...a); } catch { /* skip */ } }
  return out;
}
/** Silence ranges (source ms) from VAD-segmented word timestamps: gaps longer than minMs, padded. */
export function gapsFromWords(words: CaptionWord[], durationMs: number, minMs = 800, padMs = 150) {
  const out: Array<{ start: number; end: number }> = [];
  let prev = 0;
  for (const w of [...words].sort((a, b) => a.start - b.start)) {
    if (w.start - prev >= minMs) out.push({ start: prev === 0 ? 0 : prev + padMs, end: w.start - padMs });
    prev = Math.max(prev, w.end);
  }
  if (durationMs - prev >= minMs) out.push({ start: prev + padMs, end: durationMs });
  return out.filter((r) => r.end - r.start > 50);
}
/** 16-bit PCM mono WAV → Float32 samples (data chunk search, any header layout). */
export function wavToFloat32(buf: Uint8Array): { pcm: Float32Array; rate: number } {
  const dv = new DataView(buf.buffer, buf.byteOffset, buf.byteLength);
  let off = 12, rate = 16000, bits = 16, ch = 1;
  while (off + 8 <= buf.length) {
    const id = String.fromCharCode(buf[off], buf[off + 1], buf[off + 2], buf[off + 3]); const size = dv.getUint32(off + 4, true);
    if (id === 'fmt ') { ch = dv.getUint16(off + 10, true); rate = dv.getUint32(off + 12, true); bits = dv.getUint16(off + 22, true); }
    if (id === 'data') {
      const n = Math.floor(Math.min(size, buf.length - off - 8) / (bits / 8) / ch); const pcm = new Float32Array(n);
      for (let i = 0; i < n; i++) pcm[i] = bits === 16 ? dv.getInt16(off + 8 + i * 2 * ch, true) / 32768 : dv.getFloat32(off + 8 + i * 4 * ch, true);
      return { pcm, rate };
    }
    off += 8 + size + (size & 1);
  }
  return { pcm: new Float32Array(0), rate };
}
