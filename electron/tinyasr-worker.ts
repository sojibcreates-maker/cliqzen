// tinyasr WebAssembly engine in a Node worker thread (Apache-2.0, github.com/dkaraush/tinyasr). Keeps models loaded.
import { parentPort } from 'node:worker_threads';
import fs from 'node:fs';

let x: any = null;
const models = new Map<string, number>();
let lid = 0;
const mem = () => new Uint8Array(x.memory.buffer);
const str = (p: number) => { if (!p) return null; const m = mem(); let e = p; while (m[e]) e++; return Buffer.from(m.slice(p, e)).toString('utf8'); };
const put = (b: Uint8Array) => { const p = x.tinyasr_alloc(b.length); mem().set(b, p); return [p, b.length] as const; };
const cstr = (s: string) => put(Buffer.from(s + '\0'));
function init(wasmPaths: string[]) {
  if (x) return;
  let lastErr: unknown;
  for (const p of wasmPaths) {
    try { x = new WebAssembly.Instance(new WebAssembly.Module(fs.readFileSync(p)), { env: { now: () => performance.now() / 1000 } }).exports; return; } catch (e) { lastErr = e; }
  }
  throw lastErr ?? new Error('tinyasr wasm not found');
}
function loadModel(file: string, vad: string) {
  const hit = models.get(file); if (hit) return hit;
  const a = put(fs.readFileSync(file)), v = put(fs.readFileSync(vad)), err = x.tinyasr_alloc(512);
  mem()[err] = 0;
  const m = x.tinyasr_load(a[0], a[1], v[0], v[1], err, 512);
  x.tinyasr_dealloc(a[0], a[1]); x.tinyasr_dealloc(v[0], v[1]);
  const e = str(err); x.tinyasr_dealloc(err, 512);
  if (!m) throw new Error(e || 'could not load ' + file);
  models.set(file, m); return m;
}
function withPcm<T>(pcm: Float32Array, f: (p: number) => T, alloc = 'tinyasr_alloc', dealloc = 'tinyasr_dealloc') {
  const p = x[alloc](pcm.length * 4); new Float32Array(x.memory.buffer, p, pcm.length).set(pcm);
  try { return f(p); } finally { x[dealloc](p, pcm.length * 4); }
}
function detect(lidFile: string, vad: string, pcm: Float32Array, candidates: string) {
  if (!lid) {
    const b = fs.readFileSync(lidFile); const p = x.tinylid_alloc(b.length); mem().set(b, p); lid = x.tinylid_load(p, b.length); x.tinylid_dealloc(p, b.length);
    const vb = fs.readFileSync(vad); const vp = x.tinylid_alloc(vb.length); mem().set(vb, vp); x.tinylid_set_vad(lid, vp, vb.length); x.tinylid_dealloc(vp, vb.length);
  }
  const c = cstr(candidates); const out = x.tinylid_alloc(32), pp = x.tinylid_alloc(4); mem()[out] = 0;
  const clip = pcm.subarray(0, Math.min(pcm.length, 16000 * 60));
  const rc = withPcm(clip, (p) => x.tinylid_detect(lid, p, clip.length, c[0], out, 32, pp), 'tinylid_alloc', 'tinylid_dealloc');
  const lang = str(out) || ''; const prob = new Float32Array(x.memory.buffer, pp, 1)[0];
  x.tinyasr_dealloc(c[0], c[1]); x.tinylid_dealloc(out, 32); x.tinylid_dealloc(pp, 4);
  return { ok: rc === 1, lang, prob };
}
function transcribe(id: number, model: string, vad: string, lang: string, pcm: Float32Array, beam: number) {
  const m = loadModel(model, vad);
  const l = cstr(lang), err = x.tinyasr_alloc(512); mem()[err] = 0;
  const f = x.tinyasr_file_new(m, l[0], beam, err, 512);
  const e = str(err); x.tinyasr_dealloc(l[0], l[1]); x.tinyasr_dealloc(err, 512);
  if (!f) throw new Error(e || 'could not start recognition');
  const chunks: string[] = []; const total = pcm.length / 16000;
  const drain = () => { for (let r; (r = x.tinyasr_file_next(f));) { chunks.push(str(r)!); } parentPort!.postMessage({ id, type: 'progress', pct: total > 0 ? Math.min(1, x.tinyasr_file_position(f) / total) : 1 }); };
  for (let off = 0; off < pcm.length; off += 16000 * 5) { const ch = pcm.subarray(off, Math.min(off + 16000 * 5, pcm.length)); withPcm(ch, (p) => x.tinyasr_file_push(f, p, ch.length)); drain(); }
  x.tinyasr_file_finish(f); drain();
  const used = str(x.tinyasr_file_lang(f)); x.tinyasr_file_free(f);
  return { chunks, lang: used };
}
parentPort!.on('message', (msg: any) => {
  const { id } = msg;
  try {
    init(msg.wasm);
    if (msg.type === 'detect') parentPort!.postMessage({ id, type: 'done', result: detect(msg.lid, msg.vad, msg.pcm, msg.candidates) });
    else if (msg.type === 'transcribe') parentPort!.postMessage({ id, type: 'done', result: transcribe(id, msg.model, msg.vad, msg.lang, msg.pcm, msg.beam ?? 1) });
    else if (msg.type === 'version') parentPort!.postMessage({ id, type: 'done', result: x.tinyasr_version() });
  } catch (e: any) { parentPort!.postMessage({ id, type: 'error', error: String(e?.message || e) }); }
});
