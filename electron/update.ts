import { app, net, shell } from 'electron';
import { spawn } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { evaluateRelease, type UpdateInfo } from '../src/core/update';
import { download } from './net';

/**
 * In-built updater (v1.5): checks the latest GitHub Release, downloads the
 * Setup.exe, verifies its SHA-256 against the digest GitHub reports for the
 * asset (when present), then runs the installer silently and quits so files
 * can be replaced. The installer relaunches Cliqzen when it finishes
 * (resources/installer.nsi .onInstSuccess). Settings/projects live in
 * userData/Documents and are untouched.
 */
const LATEST_URL = 'https://api.github.com/repos/sojibcreates-maker/cliqzen/releases/latest';

let cached: UpdateInfo | null = null;
let downloading = false;

export async function checkForUpdate(): Promise<UpdateInfo> {
  const res = await net.fetch(LATEST_URL, {
    headers: { Accept: 'application/vnd.github+json', 'User-Agent': `Cliqzen/${app.getVersion()}` },
  } as any);
  if (!res.ok) throw new Error(`Update check failed (${res.status}).`);
  const info = evaluateRelease(app.getVersion(), await res.json());
  cached = info;
  return info;
}

async function sha256(file: string): Promise<string> {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk as Buffer);
  return hash.digest('hex');
}

/**
 * Download the latest installer and start the silent install.
 * Resolves once the installer has been launched; the caller quits the app.
 */
export async function downloadAndInstall(onProgress: (label: string, pct: number) => void): Promise<{ version: string }> {
  if (process.platform !== 'win32') throw new Error('In-built update is Windows-only; download the new version from GitHub Releases.');
  if (downloading) throw new Error('An update download is already running.');
  downloading = true; // claim before any await so a second click cannot slip through
  try {
    const info = cached?.updateAvailable ? cached : await checkForUpdate();
    if (!info.updateAvailable) throw new Error(`Cliqzen ${info.current} is already the latest version.`);
    if (!info.installer) throw new Error(`Release ${info.latest} has no Cliqzen-Setup-${info.latest}.exe asset yet.`);
    const dest = path.join(app.getPath('temp'), 'Cliqzen-update', info.installer.name);
    onProgress(`Downloading Cliqzen ${info.latest}`, 0);
    await download(info.installer.url, dest, (done, total) => {
      onProgress(`Downloading Cliqzen ${info.latest}`, total ? Math.round((done / total) * 100) : 0);
    });
    const size = fs.statSync(dest).size;
    if (info.installer.size && size !== info.installer.size) {
      await fs.promises.rm(dest, { force: true });
      throw new Error('Downloaded installer size does not match the release; update cancelled.');
    }
    if (info.installer.sha256) {
      onProgress('Verifying download', 100);
      const actual = await sha256(dest);
      if (actual !== info.installer.sha256) {
        await fs.promises.rm(dest, { force: true });
        throw new Error('Downloaded installer failed its SHA-256 check; update cancelled.');
      }
    }
    onProgress('Starting installer', 100);
    const child = spawn(dest, ['/S'], { detached: true, stdio: 'ignore' });
    // Only report success once the installer process actually started; on spawn
    // error the caller must not quit (nothing would replace/relaunch the app).
    await new Promise<void>((resolve, reject) => {
      child.once('error', reject);
      child.once('spawn', () => resolve());
    });
    child.unref();
    return { version: info.latest };
  } finally {
    downloading = false;
  }
}

/** Open the release page (fallback when the in-built install cannot run). */
export function openReleasePage(): Promise<void> {
  return shell.openExternal(cached?.releaseUrl || 'https://github.com/sojibcreates-maker/cliqzen/releases');
}
