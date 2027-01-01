// Auto redaction (pure): detect sensitive text in OCR results and turn detections into tracked blur regions.
export interface OcrWord { text: string; x: number; y: number; w: number; h: number; conf?: number } // normalized box
export interface OcrLine { text: string; words: OcrWord[] }
export interface Detection { kind: 'email' | 'phone' | 'card' | 'password' | 'otp'; text: string; x: number; y: number; w: number; h: number }

const BN_DIGITS = '০১২৩৪৫৬৭৮৯';
/** Bengali digits -> ASCII so phone / card patterns match Bangla UIs too. */
export const asciiDigits = (s: string) => s.replace(/[০-৯]/g, (d) => String(BN_DIGITS.indexOf(d)));

export const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/;
// international (+880 1712-345678, +1 (555) 123-4567) or Bangladeshi mobile (01712345678)
export const PHONE_RE = /(?:\+?\d{1,3}[\s.-]?)?(?:\(\d{2,4}\)[\s.-]?)?\d{3,5}[\s.-]?\d{3,4}[\s.-]?\d{0,4}/;
export const BD_MOBILE_RE = /(?:\+?88)?01[3-9]\d{8}/;
export const CARD_RE = /(?:\d[ -]?){13,19}/;
export const PASSWORD_LABEL_RE = /(pass(word|code)?|pwd|pin|পাসওয়ার্ড|পিন|গোপন)/i;
export const MASK_RE = /^[•●*·]{4,}$/;

export function luhn(num: string) {
  const d = num.replace(/\D/g, '');
  if (d.length < 13 || d.length > 19) return false;
  let sum = 0, alt = false;
  for (let i = d.length - 1; i >= 0; i--) { let n = +d[i]; if (alt) { n *= 2; if (n > 9) n -= 9; } sum += n; alt = !alt; }
  return sum % 10 === 0;
}
export function isEmail(s: string) { return EMAIL_RE.test(s); }
export function isPhone(s: string) {
  const a = asciiDigits(s).trim();
  if (BD_MOBILE_RE.test(a.replace(/[\s.-]/g, ''))) return true;
  const m = a.match(PHONE_RE); if (!m) return false;
  const digits = m[0].replace(/\D/g, '');
  // looks like a phone: 9–15 digits, has a separator or a leading +, and isn't a date/time/price
  return digits.length >= 9 && digits.length <= 15 && /[+\s().-]/.test(m[0]) && !/^\d{1,2}[./-]\d{1,2}[./-]\d{2,4}$/.test(m[0]);
}
export function isCard(s: string) { const a = asciiDigits(s); const m = a.match(CARD_RE); return !!m && luhn(m[0]); }

function unionBox(ws: OcrWord[]) {
  const x0 = Math.min(...ws.map((w) => w.x)), y0 = Math.min(...ws.map((w) => w.y));
  const x1 = Math.max(...ws.map((w) => w.x + w.w)), y1 = Math.max(...ws.map((w) => w.y + w.h));
  return { x: x0, y: y0, w: x1 - x0, h: y1 - y0 };
}

/** Find sensitive items in one frame's OCR lines. Boxes get a small margin. */
export function detectSensitive(lines: OcrLine[], margin = 0.006): Detection[] {
  const out: Detection[] = [];
  const pad = (b: { x: number; y: number; w: number; h: number }) => ({ x: Math.max(0, b.x - margin), y: Math.max(0, b.y - margin), w: b.w + margin * 2, h: b.h + margin * 2 });
  lines.forEach((line, li) => {
    const ws = line.words;
    ws.forEach((w) => { if (isEmail(w.text)) out.push({ kind: 'email', text: w.text, ...pad(w) }); else if (MASK_RE.test(w.text.trim())) out.push({ kind: 'password', text: w.text, ...pad(w) }); });
    // multi-word numbers (phones / cards are often split by spaces): slide over 1..5 word windows
    for (let i = 0; i < ws.length; i++) {
      for (let n = Math.min(5, ws.length - i); n >= 1; n--) {
        const part = ws.slice(i, i + n);
        const txt = part.map((p) => p.text).join(' ');
        const digits = asciiDigits(txt).replace(/\D/g, '');
        if (digits.length < 9) continue;
        if (isCard(txt)) { out.push({ kind: 'card', text: txt, ...pad(unionBox(part)) }); i += n - 1; break; }
        if (isPhone(txt)) { out.push({ kind: 'phone', text: txt, ...pad(unionBox(part)) }); i += n - 1; break; }
      }
    }
    // password field: a label "Password" followed by the value on the same line, or the next line
    const labelIdx = ws.findIndex((w) => PASSWORD_LABEL_RE.test(w.text));
    if (labelIdx >= 0) {
      const rest = ws.slice(labelIdx + 1).filter((w) => !/^[:：]$/.test(w.text));
      const target = rest.length ? rest : lines[li + 1]?.words ?? [];
      if (target.length) out.push({ kind: 'password', text: target.map((w) => w.text).join(' '), ...pad(unionBox(target)) });
    }
    // one-time codes: "code 123456" / "OTP: 4821"
    if (/(otp|code|কোড)/i.test(line.text)) for (const w of ws) if (/^\d{4,8}$/.test(asciiDigits(w.text))) out.push({ kind: 'otp', text: w.text, ...pad(w) });
  });
  // de-duplicate overlapping detections of the same kind
  return out.filter((d, i) => !out.some((o, j) => j < i && o.kind === d.kind && iou(o, d) > 0.5));
}

export function iou(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) {
  const x0 = Math.max(a.x, b.x), y0 = Math.max(a.y, b.y), x1 = Math.min(a.x + a.w, b.x + b.w), y1 = Math.min(a.y + a.h, b.y + b.h);
  const inter = Math.max(0, x1 - x0) * Math.max(0, y1 - y0);
  return inter / Math.max(1e-9, a.w * a.h + b.w * b.h - inter);
}

export interface RedactTrack { kind: Detection['kind']; text: string; start: number; end: number; boxes: Array<{ t: number; x: number; y: number; w: number; h: number }> }
/**
 * Link per-frame detections (sampled every `stepMs`) into tracks: same kind + similar text + nearby box.
 * A track covers half a step before its first and after its last sighting.
 */
export function buildTracks(frames: Array<{ t: number; dets: Detection[] }>, stepMs: number, maxMove = 0.25): RedactTrack[] {
  const tracks: Array<RedactTrack & { last: number }> = [];
  for (const f of [...frames].sort((a, b) => a.t - b.t)) {
    for (const d of f.dets) {
      const box = { t: f.t, x: d.x, y: d.y, w: d.w, h: d.h };
      const cand = tracks.find((tr) => tr.kind === d.kind && f.t - tr.last <= stepMs * 2.5 && similar(tr.text, d.text) && dist(tr.boxes[tr.boxes.length - 1], box) < maxMove);
      if (cand) { cand.boxes.push(box); cand.last = f.t; cand.end = f.t + stepMs / 2; }
      else tracks.push({ kind: d.kind, text: d.text, start: Math.max(0, f.t - stepMs / 2), end: f.t + stepMs / 2, boxes: [box], last: f.t });
    }
  }
  return tracks.map(({ last: _l, ...t }) => t);
}
const dist = (a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }) => Math.hypot(a.x + a.w / 2 - b.x - b.w / 2, a.y + a.h / 2 - b.y - b.h / 2);
function similar(a: string, b: string) {
  const n = (s: string) => asciiDigits(s).toLowerCase().replace(/[^a-z0-9@.]/g, '');
  const x = n(a), y = n(b);
  if (!x || !y) return true;
  if (x === y || x.includes(y) || y.includes(x)) return true;
  let same = 0; for (let i = 0; i < Math.min(x.length, y.length); i++) if (x[i] === y[i]) same++;
  return same / Math.max(x.length, y.length) > 0.6;
}
/** Box of a track at time t (linear between sightings). */
export function trackBoxAt(boxes: Array<{ t: number; x: number; y: number; w: number; h: number }>, t: number) {
  if (!boxes.length) return null;
  if (t <= boxes[0].t) return boxes[0];
  for (let i = 1; i < boxes.length; i++) {
    if (t <= boxes[i].t) {
      const a = boxes[i - 1], b = boxes[i], k = (t - a.t) / Math.max(1, b.t - a.t);
      return { t, x: a.x + (b.x - a.x) * k, y: a.y + (b.y - a.y) * k, w: a.w + (b.w - a.w) * k, h: a.h + (b.h - a.h) * k };
    }
  }
  return boxes[boxes.length - 1];
}
