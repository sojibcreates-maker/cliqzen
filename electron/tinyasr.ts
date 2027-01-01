// tinyasr engine host (main process): model cache in userData/tinyasr, bundled Bengali + VAD + tinylid,
// other languages downloaded on first use from huggingface.co/TelegramMessenger/TinyASR.
import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import zlib from 'node:zlib';
import { Worker } from 'node:worker_threads';
import { spawn } from 'node:child_process';
import os from 'node:os';
import { download } from './net';
import { TINY_MODELS, modelForLang, HF_MODEL_URL, LID_CANDIDATES, tinyToWords, parseTinyChunks, wavToFloat32 } from '../src/core/tinyasr';

let RES = '';
export function setTinyRes(res: string) { RES = res; }
const dir = () => path.join(app.getPath('userData'), 'tinyasr');
const bundled = (name: string) => path.join(RES, 'tinyasr', name);
let worker: Worker | null = null; let seq = 0;
const pending = new Map<number, { res: (v: any) => void; rej: (e: Error) => void; progress?: (p: number) => void }>();
function getWorker() {
  if (worker) return worker;
  // the worker file is asar-unpacked in the installed app (worker_threads can't load from inside app.asar)
  worker = new Worker(path.join(__dirname, 'tinyasr-worker.js').replace(`app.asar${path.sep}`, `app.asar.unpacked${path.sep}`));
  worker.on('message', (m: any) => { const p = pending.get(m.id); if (!p) return; if (m.type === 'progress') p.progress?.(m.pct); else { pending.delete(m.id); if (m.type === 'done') p.res(m.result); else p.rej(new Error(m.error)); } });
  worker.on('error', (e) => { for (const p of pending.values()) p.rej(e as Error); pending.clear(); worker = null; });
  worker.on('exit', () => { worker = null; });
  return worker;
}
function call(msg: any, progress?: (p: number) => void, transfer?: ArrayBuffer[]): Promise<any> {
  const id = ++seq; const w = getWorker();
  return new Promise((res, rej) => { pending.set(id, { res, rej, progress }); w.postMessage({ ...msg, id, wasm: [bundled('tinyasr-relaxed.wasm'), bundled('tinyasr.wasm')] }, transfer as any); });
}
async function gunzipTo(src: string, dest: string) {
  await fs.promises.mkdir(path.dirname(dest), { recursive: true });
  const tmp = dest + '.part'; await fs.promises.writeFile(tmp, zlib.gunzipSync(await fs.promises.readFile(src))); await fs.promises.rename(tmp, dest);
}
/** Path of an unpacked model file (.tzf / .onnx / .bin), unpacking the bundled copy or downloading it first. */
export async function ensureTinyFile(name: string, progress?: (label: string, p: number) => void) {
  const out = path.join(dir(), name);
  if (fs.existsSync(out)) return out;
  const b = bundled(name + '.gz');
  if (fs.existsSync(b)) { progress?.('Unpacking ' + name, 0.5); await gunzipTo(b, out); return out; }
  const gz = out + '.gz';
  await fs.promises.mkdir(dir(), { recursive: true });
  await download(HF_MODEL_URL(name), gz, (d, t) => progress?.(`Downloading ${name}`, t ? d / t : 0));
  await gunzipTo(gz, out); await fs.promises.rm(gz, { force: true });
  return out;
}
export function tinyStatus() {
  return TINY_MODELS.map((m) => ({ file: m.file, langs: m.langs, mb: m.mb, present: fs.existsSync(path.join(dir(), m.file)), bundled: fs.existsSync(bundled(m.file + '.gz')) }));
}
/** Transcribe a 16 kHz mono WAV. lang 'auto' → tinylid picks among the catalogue languages. */
export async function tinyTranscribe(wav: string, lang: string, progress: (label: string, p: number) => void) {
  progress('Loading audio', 0);
  const { pcm } = wavToFloat32(new Uint8Array(await fs.promises.readFile(wav)));
  const vad = await ensureTinyFile('silero_vad.onnx', progress);
  let use = (lang || 'auto').toLowerCase(); let detected: { lang: string; prob: number } | null = null;
  if (use === 'auto') {
    const lid = await ensureTinyFile('tinylid.bin', progress);
    progress('Detecting language (tinylid)', 0.05);
    const r = await call({ type: 'detect', lid, vad, pcm: pcm.slice(0, 16000 * 60), candidates: LID_CANDIDATES });
    use = r.ok && r.lang ? r.lang : 'en'; detected = r.ok ? { lang: r.lang, prob: r.prob } : null;
  }
  let mdl = modelForLang(use);
  if (!mdl) throw new Error(`tinyasr has no model for language "${use}". Choose another language or the whisper.cpp engine.`);
  let model: string;
  try { model = await ensureTinyFile(mdl.file, progress); }
  catch (e) {
    // auto mode offline: pick again among the languages whose models are already here
    if (!detected) throw e;
    const local = TINY_MODELS.filter((m) => fs.existsSync(path.join(dir(), m.file)) || fs.existsSync(bundled(m.file + '.gz'))).flatMap((m) => m.langs);
    const lid = await ensureTinyFile('tinylid.bin', progress);
    const r2 = await call({ type: 'detect', lid, vad, pcm: pcm.slice(0, 16000 * 60), candidates: local.join(',') });
    use = r2.ok && r2.lang ? r2.lang : local[0]; detected = { lang: use, prob: r2.prob ?? 0 };
    mdl = modelForLang(use)!; model = await ensureTinyFile(mdl.file, progress);
  }
  // Windows: the native build (tinyasr-cli.exe, multithreaded AVX2/AVX-512) first; the WebAssembly worker is the fallback
  const exe = bundled('tinyasr-cli.exe');
  if (process.platform === 'win32' && fs.existsSync(exe)) {
    try {
      const t1 = Date.now();
      const out = await runNative(exe, [model, vad, use, wav, String(Math.max(1, Math.min(8, os.cpus().length - 1)))], (p) => progress('Transcribing (tinyasr native)', 0.1 + 0.9 * p));
      const j = JSON.parse(out);
      const words = tinyToWords((j.chunks as unknown[]).flat() as any);
      return { words, lang: j.lang || use, detected, ms: Date.now() - t1, audioMs: Math.round((pcm.length / 16000) * 1000), engine: 'native' };
    } catch (e) { console.warn('[tinyasr] native failed, using WebAssembly', e); }
  }
  progress('Transcribing (tinyasr)', 0.1);
  const t0 = Date.now();
  const copy = pcm.slice();
  const r = await call({ type: 'transcribe', model, vad, lang: use, pcm: copy, beam: 1 }, (p) => progress('Transcribing (tinyasr)', 0.1 + 0.9 * p), [copy.buffer as ArrayBuffer]);
  const words = tinyToWords(parseTinyChunks(r.chunks));
  return { words, lang: r.lang || use, detected, ms: Date.now() - t0, audioMs: Math.round((pcm.length / 16000) * 1000), engine: 'wasm' };
}
function runNative(exe: string, args: string[], progress: (p: number) => void) {
  return new Promise<string>((res, rej) => {
    const cp = spawn(exe, args, { windowsHide: true });
    let out = '', err = '';
    cp.stdout.on('data', (d) => { out += d.toString('utf8'); });
    cp.stderr.on('data', (d) => { err += d.toString(); const m = /P ([0-9.]+)\s*$/.exec(err.trim()); if (m) progress(+m[1]); });
    cp.on('error', rej);
    cp.on('close', (code) => (code === 0 ? res(out) : rej(new Error(`tinyasr-cli exited ${code}: ${err.slice(-300)}`))));
  });
}
export function tinyShutdown() { worker?.terminate().catch(() => {}); worker = null; }
