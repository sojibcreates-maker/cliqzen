// Android phone mirroring + recording over USB with the bundled scrcpy (Apache-2.0) and adb (resources/scrcpy).
import { spawn, execFile, type ChildProcess } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

export interface PhoneDevice { serial: string; state: string; model?: string }
let child: ChildProcess | null = null;
let current: { file: string; startedAt: number } | null = null;

export const scrcpyDir = (res: string) => path.join(res, 'scrcpy');
export function scrcpyAvailable(res: string) {
  const dir = scrcpyDir(res);
  return { dir, scrcpy: fs.existsSync(path.join(dir, 'scrcpy.exe')), adb: fs.existsSync(path.join(dir, 'adb.exe')), platformOk: process.platform === 'win32' };
}

function adb(res: string, args: string[], timeout = 8000): Promise<string> {
  return new Promise((resolve, reject) => {
    execFile(path.join(scrcpyDir(res), 'adb.exe'), args, { timeout, windowsHide: true }, (err, stdout, stderr) => (err ? reject(new Error(stderr || err.message)) : resolve(stdout)));
  });
}

/** `adb devices -l` parsed. state "unauthorized" means the phone is waiting for the "Allow USB debugging" tap. */
export async function listPhones(res: string): Promise<PhoneDevice[]> {
  if (process.platform !== 'win32') throw new Error('Phone recording needs Windows (bundled scrcpy.exe).');
  const out = await adb(res, ['devices', '-l']);
  return out.split(/\r?\n/).slice(1).map((l) => l.trim()).filter(Boolean).map((l) => {
    const [serial, state, ...rest] = l.split(/\s+/);
    const model = rest.find((x) => x.startsWith('model:'))?.slice(6).replace(/_/g, ' ');
    return { serial, state, model };
  });
}

/** Start mirroring and recording to `file` (.mkv survives an abrupt stop). Resolves once scrcpy is running. */
export function startPhone(res: string, file: string, o: { serial?: string; maxSize?: number; bitrate?: string; audio?: boolean; showTouches?: boolean }, onExit: (code: number | null, log: string) => void) {
  if (child) throw new Error('Phone recording already running');
  const args = [`--record=${file}`, '--record-format=mkv', '--window-title=Cliqzen · Phone', '--stay-awake'];
  if (o.serial) args.push(`--serial=${o.serial}`);
  if (o.maxSize) args.push(`--max-size=${o.maxSize}`);
  args.push(`--video-bit-rate=${o.bitrate ?? '8M'}`);
  if (o.audio === false) args.push('--no-audio');
  if (o.showTouches) args.push('--show-touches');
  let log = '';
  child = spawn(path.join(scrcpyDir(res), 'scrcpy.exe'), args, { cwd: scrcpyDir(res), windowsHide: false, env: { ...process.env, ADB: path.join(scrcpyDir(res), 'adb.exe') } });
  current = { file, startedAt: Date.now() };
  child.stdout?.on('data', (d) => { log += d.toString(); });
  child.stderr?.on('data', (d) => { log += d.toString(); });
  child.on('exit', (code) => { child = null; onExit(code, log.slice(-4000)); });
  child.on('error', (e) => { log += String(e); });
  return { pid: child.pid, args };
}

/** Stop gracefully (taskkill without /F closes the window, so scrcpy finalizes the file), force after 6 s. */
export function stopPhone(): Promise<{ file: string; durationMs: number } | null> {
  return new Promise((resolve) => {
    const c = child, cur = current;
    if (!c || !cur) { resolve(null); return; }
    const done = () => { current = null; resolve({ file: cur.file, durationMs: Date.now() - cur.startedAt }); };
    c.once('exit', done);
    execFile('taskkill', ['/pid', String(c.pid), '/t'], { windowsHide: true }, () => {});
    setTimeout(() => { if (child === c) execFile('taskkill', ['/pid', String(c.pid), '/t', '/f'], { windowsHide: true }, () => {}); }, 6000);
  });
}
export const phoneRunning = () => !!child;
