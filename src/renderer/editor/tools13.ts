// v1.3 async editor actions: AI co-editor, AI dubbing, auto redaction (OCR), step-by-step guide export.
import type { Annotation, Caption, EditState, Telemetry, VoiceClip } from '../../core/types';
import { aiEditPrompt, parseAiPlan, localPlan, applyPlan, type AiPlan } from '../../core/aiedit';
import { transcriptWords } from '../../core/transcript';
import { dubPlan, fitRate } from '../../core/dub';
import { detectSensitive, buildTracks, trackBoxAt, type OcrLine, type RedactTrack } from '../../core/redact';
import { buildGuideSteps, guideHtml, guideMarkdown, guideRewritePrompt, applyRewrite, type GuideStep } from '../../core/guide';
import { outputDuration, srcToOut } from '../../core/timeline';
import { newId } from '../../core/zoom';
import { api, joinPath, dirname } from '../api';
import { translateCaptions, type Media } from './tools';
import { openFrames } from '../export/frames';
import { AudioSource } from '../export/audio';

// ---------------- AI co-editor ----------------
export async function planCommand(command: string, edit: EditState, durationMs: number, hasKey: boolean): Promise<{ plan: AiPlan; source: 'ai' | 'local' }> {
  const words = transcriptWords(edit.captions);
  if (hasKey) {
    const content = await api.aiChat(aiEditPrompt(command, words, durationMs));
    const plan = parseAiPlan(content);
    if (!plan.ops.length) throw new Error(plan.summary || 'The AI did not suggest any edits for that command.');
    return { plan, source: 'ai' };
  }
  const plan = localPlan(command, words);
  if (!plan) throw new Error('Add an AI key in Settings for free-form commands. Without a key these work: "remove mistakes", "tighten pauses", "60 second highlight".');
  if (!words.length && plan.ops.some((o) => o.op !== 'tighten')) throw new Error('Generate captions first — the co-editor edits by the transcript.');
  return { plan, source: 'local' };
}
export function previewPlan(edit: EditState, plan: AiPlan, durationMs: number) {
  return applyPlan(edit, plan, transcriptWords(edit.captions), durationMs);
}

// ---------------- AI dubbing ----------------
export interface DubOptions { language: string; langCode: string; voiceId: string; muteOriginal: boolean; alreadyTranslated: boolean }
export async function generateDub(projectDir: string, edit: EditState, o: DubOptions, progress: (label: string, p: number) => void): Promise<{ edit: EditState; lines: number; squeezed: number }> {
  let caps: Caption[] = edit.captions ?? [];
  if (!caps.length) throw new Error('Generate captions first — dubbing speaks the translated captions.');
  if (!o.alreadyTranslated) { progress('Translating captions', 0.02); caps = await translateCaptions(caps, o.language); }
  const plan = dubPlan(caps, edit.segments);
  const clips: VoiceClip[] = [];
  let squeezed = 0;
  for (let i = 0; i < plan.length; i++) {
    const l = plan[i];
    progress(`Voice ${i + 1}/${plan.length}`, 0.1 + 0.88 * (i / plan.length));
    const id = newId('dub');
    const path = joinPath(projectDir, `dub-${o.langCode}-${id}.wav`);
    await api.ttsSpeak(l.text, o.voiceId, o.langCode, path);
    const src = await new AudioSource(path).open();
    const ms = Math.round(src.durationSec * 1000); src.close();
    const rate = fitRate(ms, l.slotMs);
    if (rate > 1.001) squeezed++;
    clips.push({ id, path, at: l.at, durationMs: Math.round(ms / rate), volume: 1, text: l.text, dub: o.langCode, rate });
  }
  progress('Done', 1);
  const kept = (edit.voiceovers ?? []).filter((v) => v.dub !== o.langCode);
  const audio = o.muteOriginal ? { ...edit.audio, micMuted: true, systemMuted: true } : edit.audio;
  return { edit: { ...edit, voiceovers: [...kept, ...clips], audio, captions: o.alreadyTranslated ? edit.captions : caps }, lines: clips.length, squeezed };
}

// ---------------- auto redaction (tesseract.js, eng + ben bundled offline) ----------------
let ocrWorker: Promise<any> | null = null;
async function getOcr(progress?: (p: number) => void) {
  if (!ocrWorker) {
    ocrWorker = (async () => {
      const T: any = await import('tesseract.js');
      const url = new URL('./tesseract/', location.href).href;
      return T.createWorker(['eng', 'ben'], 1, {
        workerPath: url + 'worker.min.js', corePath: url, langPath: url + 'lang', gzip: true, cacheMethod: 'none', workerBlobURL: false,
        logger: (m: any) => { if (m.status === 'recognizing text' && progress) progress(m.progress); },
      });
    })();
    ocrWorker.catch(() => { ocrWorker = null; });
  }
  return ocrWorker;
}
export async function terminateOcr() { if (ocrWorker) { try { (await ocrWorker).terminate(); } catch { /* */ } ocrWorker = null; } }

/** OCR one canvas into lines of words with normalized boxes. */
export async function ocrCanvas(c: OffscreenCanvas | HTMLCanvasElement): Promise<OcrLine[]> {
  const w = await getOcr();
  const blob: Blob = 'convertToBlob' in c ? await (c as OffscreenCanvas).convertToBlob({ type: 'image/png' }) : await new Promise((r) => (c as HTMLCanvasElement).toBlob((b) => r(b!), 'image/png'));
  const { data } = await w.recognize(blob, {}, { blocks: true, text: true });
  const W = c.width, H = c.height;
  const lines: OcrLine[] = [];
  for (const b of data.blocks ?? []) for (const p of b.paragraphs ?? []) for (const l of p.lines ?? []) {
    const words = (l.words ?? []).filter((x: any) => (x.confidence ?? 100) > 30).map((x: any) => ({ text: String(x.text ?? ''), x: x.bbox.x0 / W, y: x.bbox.y0 / H, w: (x.bbox.x1 - x.bbox.x0) / W, h: (x.bbox.y1 - x.bbox.y0) / H, conf: x.confidence }));
    if (words.length) lines.push({ text: String(l.text ?? '').trim(), words });
  }
  return lines;
}

/** Sample the kept part of the recording, OCR each sample and link detections into tracked blur proposals. */
export async function scanRedactions(screenPath: string, edit: EditState, durationMs: number, progress: (p: number, label: string) => void, signal?: { cancelled: boolean }): Promise<RedactTrack[]> {
  const step = Math.max(1000, Math.min(5000, Math.round(durationMs / 60)));
  const times: number[] = [];
  for (let t = 300; t < durationMs; t += step) if (srcToOut(edit.segments, t) != null) times.push(t);
  if (!times.length) return [];
  progress(0, 'Loading OCR (English + বাংলা)');
  await getOcr();
  const frames = await openFrames(screenPath, times);
  const scale = Math.min(1, 1600 / Math.max(1, frames.width));
  const c = new OffscreenCanvas(Math.round(frames.width * scale), Math.round(frames.height * scale));
  const ctx = c.getContext('2d')!;
  const out: Array<{ t: number; dets: ReturnType<typeof detectSensitive> }> = [];
  try {
    for (let i = 0; i < times.length; i++) {
      if (signal?.cancelled) break;
      const f = await frames.next();
      if (!f) continue;
      ctx.drawImage(f, 0, 0, c.width, c.height);
      const lines = await ocrCanvas(c);
      out.push({ t: times[i], dets: detectSensitive(lines) });
      progress((i + 1) / times.length, `Scanning ${i + 1}/${times.length}`);
    }
  } finally { frames.dispose(); }
  return buildTracks(out, step);
}

// ---------------- step-by-step guide ----------------
export interface GuideExport { format: 'html' | 'pdf' | 'md'; title: string; aiRewrite: boolean; zoomed: boolean }
/** Frame grabs at each step with the click highlighted and the step number. Returns PNG data URLs. */
export async function guideImages(screenPath: string, steps: GuideStep[], width = 1280, blurs: Annotation[] = []): Promise<string[]> {
  if (!steps.length) return [];
  const order = steps.map((s, i) => ({ i, t: Math.max(0, s.t - 120) })).sort((a, b) => a.t - b.t);
  const frames = await openFrames(screenPath, order.map((o) => o.t));
  const W = Math.min(width, frames.width || width), H = Math.round(W * (frames.height / Math.max(1, frames.width)));
  const c = new OffscreenCanvas(W, H);
  const ctx = c.getContext('2d')!;
  const urls: string[] = new Array(steps.length);
  try {
    for (const o of order) {
      const f = await frames.next();
      ctx.fillStyle = '#111'; ctx.fillRect(0, 0, W, H);
      if (f) ctx.drawImage(f, 0, 0, W, H);
      const s = steps[o.i];
      // privacy: blur boxes (incl. auto-redaction tracks) are applied to the guide images too
      for (const a of blurs) {
        if (a.kind !== 'blur' || s.t < a.start || s.t > a.end) continue;
        const b = a.track?.length ? trackBoxAt(a.track, s.t) ?? a : a;
        const bx = Math.max(0, b.x * W), by = Math.max(0, b.y * H), bw = Math.min(W - bx, b.w * W), bh = Math.min(H - by, b.h * H);
        if (bw < 2 || bh < 2) continue;
        const tw = Math.max(1, Math.round(bw / 14)), th = Math.max(1, Math.round(bh / 14));
        const sc = new OffscreenCanvas(tw, th); sc.getContext('2d')!.drawImage(c, bx, by, bw, bh, 0, 0, tw, th);
        ctx.imageSmoothingEnabled = false; ctx.drawImage(sc, 0, 0, tw, th, bx, by, bw, bh); ctx.imageSmoothingEnabled = true;
      }
      if (s.x != null && s.y != null) {
        const x = s.x * W, y = s.y * H, r = Math.max(22, W * 0.028);
        // dim around the click, ring + number badge
        const g = ctx.createRadialGradient(x, y, r * 1.2, x, y, r * 6);
        g.addColorStop(0, 'rgba(10,8,25,0)'); g.addColorStop(1, 'rgba(10,8,25,0.32)');
        ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
        ctx.lineWidth = Math.max(3, W * 0.004); ctx.strokeStyle = '#ff9a2e';
        ctx.beginPath(); ctx.arc(x, y, r, 0, Math.PI * 2); ctx.stroke();
        ctx.strokeStyle = 'rgba(255,154,46,0.35)'; ctx.lineWidth *= 2.4; ctx.beginPath(); ctx.arc(x, y, r * 1.35, 0, Math.PI * 2); ctx.stroke();
        const bx = Math.min(W - r, x + r * 1.1), by = Math.max(r, y - r * 1.1);
        ctx.fillStyle = '#5b4bd6'; ctx.beginPath(); ctx.arc(bx, by, r * 0.62, 0, Math.PI * 2); ctx.fill();
        ctx.fillStyle = '#fff'; ctx.font = `800 ${Math.round(r * 0.7)}px Inter, "Noto Sans Bengali", system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
        ctx.fillText(String(s.n), bx, by + 1);
      }
      const blob = await c.convertToBlob({ type: 'image/png' });
      urls[o.i] = await new Promise<string>((r) => { const fr = new FileReader(); fr.onload = () => r(String(fr.result)); fr.readAsDataURL(blob); });
    }
  } finally { frames.dispose(); }
  return urls;
}

export function guideStepsFor(edit: EditState, tel: Telemetry | null) {
  return buildGuideSteps({ clicks: tel?.cursorMapped ? tel.clicks : [], captions: edit.captions, chapters: edit.chapters, segments: edit.segments });
}

/** Write the guide. HTML embeds images; Markdown writes an images folder next to it; PDF prints the HTML. */
export async function exportGuide(screenPath: string, edit: EditState, tel: Telemetry | null, o: GuideExport, outPath: string, progress: (label: string, p: number) => void, hasKey: boolean): Promise<{ path: string; steps: number }> {
  let steps = guideStepsFor(edit, tel);
  if (!steps.length) throw new Error('No steps found — the guide needs clicks (screen recording with cursor), chapters or captions.');
  let title = o.title;
  if (o.aiRewrite && hasKey) {
    progress('AI rewrite', 0.1);
    const r = applyRewrite(steps, await api.aiChat(guideRewritePrompt(title, steps)));
    steps = r.steps; if (r.title) title = r.title;
  }
  progress('Grabbing frames', 0.3);
  const imgs = await guideImages(screenPath, steps, 1280, edit.annotations.filter((a) => a.kind === 'blur'));
  const lang = /[\u0980-\u09FF]/.test(steps.map((s) => s.title).join(' ')) ? 'bn' : 'en';
  const intro = `${steps.length} steps · ${Math.round(outputDuration(edit.segments) / 1000)} s video`;
  if (o.format === 'md') {
    const dir = dirname(outPath);
    const base = outPath.replace(/^.*[\\/]/, '').replace(/\.md$/i, '');
    const imgDir = joinPath(dir, `${base}_images`);
    await api.mkdir(imgDir);
    for (let i = 0; i < imgs.length; i++) await api.writeBinary(joinPath(imgDir, `step-${String(i + 1).padStart(2, '0')}.png`), await (await fetch(imgs[i])).arrayBuffer());
    await api.writeText(outPath, guideMarkdown(title, steps, (s) => `${base}_images/step-${String(s.n).padStart(2, '0')}.png`));
    progress('Done', 1);
    return { path: outPath, steps: steps.length };
  }
  const html = guideHtml(title, steps.map((s, i) => ({ ...s, image: imgs[i] })), { lang, intro });
  if (o.format === 'html') { await api.writeText(outPath, html); progress('Done', 1); return { path: outPath, steps: steps.length }; }
  progress('Printing PDF', 0.85);
  const tmp = outPath.replace(/\.pdf$/i, '') + '.guide-tmp.html';
  await api.writeText(tmp, html);
  try { await api.guidePdf(tmp, outPath); } finally { api.remove(tmp).catch(() => {}); }
  progress('Done', 1);
  return { path: outPath, steps: steps.length };
}
export type { Media };
