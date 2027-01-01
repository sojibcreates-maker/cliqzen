import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import { spawn } from 'node:child_process';
import { unzipSync } from 'fflate';
import { getSettings } from './settings';
import { download } from './net';

const MODEL_URL = (m: string) => `https://huggingface.co/ggerganov/whisper.cpp/resolve/main/ggml-${m}.bin`;
const dir = () => path.join(app.getPath('userData'), 'whisper');

export function whisperStatus() {
  const s = getSettings().whisper;
  const bin = binPath();
  const models = (['tiny', 'base', 'small'] as const).map((m) => ({ model: m, present: fs.existsSync(path.join(dir(), `ggml-${m}.bin`)) }));
  return { binPresent: !!bin && fs.existsSync(bin), bin, models, selected: s.model };
}

function binPath() {
  const s = getSettings().whisper;
  if (s.customBin) return s.customBin;
  if (process.platform === 'win32') return path.join(dir(), 'bin', 'Release', 'whisper-cli.exe');
  return path.join(dir(), 'bin', 'whisper-cli');
}

/** Download the whisper.cpp binary (Windows x64 release zip) and the chosen model on first use. */
export async function ensureWhisper(model: string, progress: (label: string, pct: number) => void) {
  const s = getSettings().whisper;
  const bin = binPath();
  if (!fs.existsSync(bin)) {
    if (process.platform !== 'win32' && !s.customBin) throw new Error('whisper.cpp auto-download is Windows-only; set a custom whisper-cli path in Settings.');
    const zip = path.join(dir(), 'whisper-bin.zip');
    await download(s.binUrl, zip, (d, t) => progress('Downloading whisper.cpp', t ? d / t : 0));
    const files = unzipSync(new Uint8Array(await fs.promises.readFile(zip)));
    for (const [name, data] of Object.entries(files)) {
      if (name.endsWith('/')) continue;
      const out = path.join(dir(), 'bin', name);
      await fs.promises.mkdir(path.dirname(out), { recursive: true });
      await fs.promises.writeFile(out, data);
    }
    await fs.promises.rm(zip, { force: true });
    if (!fs.existsSync(bin)) throw new Error('whisper-cli not found in the downloaded zip');
  }
  const modelFile = path.join(dir(), `ggml-${model}.bin`);
  if (!fs.existsSync(modelFile)) await download(MODEL_URL(model), modelFile, (d, t) => progress(`Downloading ${model} model`, t ? d / t : 0));
  return { bin, modelFile };
}

/** Transcribe a 16 kHz mono WAV. Returns whisper's JSON (word-level entries with -ml 1 -sow). */
export async function transcribe(wavPath: string, model: string, language: string, progress: (label: string, pct: number) => void): Promise<any> {
  const { bin, modelFile } = await ensureWhisper(model, progress);
  const outBase = wavPath.replace(/\.wav$/i, '');
  const args = ['-m', modelFile, '-f', wavPath, '-l', language || 'auto', '-oj', '-of', outBase, '-ml', '1', '-sow', '-pp', '-t', String(Math.max(2, Math.min(8, require('node:os').cpus().length - 1)))];
  await new Promise<void>((resolve, reject) => {
    const p = spawn(bin, args, { cwd: path.dirname(bin), windowsHide: true });
    let err = '';
    const onData = (d: Buffer) => {
      const s = d.toString();
      err += s;
      const m = /progress\s*=\s*(\d+)%/.exec(s);
      if (m) progress('Transcribing', Number(m[1]) / 100);
    };
    p.stdout.on('data', onData); p.stderr.on('data', onData);
    p.on('error', reject);
    p.on('close', (code) => (code === 0 ? resolve() : reject(new Error(`whisper-cli exited ${code}: ${err.slice(-600)}`))));
  });
  return JSON.parse(await fs.promises.readFile(outBase + '.json', 'utf8'));
}
