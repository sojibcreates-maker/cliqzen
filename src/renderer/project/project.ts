import { Input, ALL_FORMATS, UrlSource } from 'mediabunny';
import type { EditState, ProjectFile, Telemetry } from '../../core/types';
import { defaultEdit, upgradeEdit } from '../../core/defaults';
import { api, mediaUrl, dirname, joinPath, resolveMedia, basename } from '../api';

export interface LoadedProject {
  path: string;
  dir: string;
  file: ProjectFile;
  telemetry: Telemetry | null;
}

export async function probeVideo(absPath: string): Promise<{ durationMs: number; width: number; height: number }> {
  try {
    const input = new Input({ source: new UrlSource(mediaUrl(absPath)), formats: ALL_FORMATS });
    const track = await input.getPrimaryVideoTrack();
    const dur = await input.computeDuration();
    const res = { durationMs: Math.round(dur * 1000), width: track?.displayWidth ?? 0, height: track?.displayHeight ?? 0 };
    input.dispose?.();
    if (res.durationMs > 0 && res.width > 0) return res;
  } catch (e) { console.warn('mediabunny probe failed, falling back to <video>', e); }
  return probeWithElement(absPath);
}

function probeWithElement(absPath: string): Promise<{ durationMs: number; width: number; height: number }> {
  return new Promise((resolve, reject) => {
    const v = document.createElement('video');
    v.preload = 'metadata'; v.muted = true; v.crossOrigin = 'anonymous'; v.src = mediaUrl(absPath);
    v.onloadedmetadata = async () => {
      if (!Number.isFinite(v.duration)) { // webm without duration: seek to the end to discover it
        v.currentTime = 1e9;
        await new Promise((r) => (v.onseeked = r));
      }
      resolve({ durationMs: Math.round((Number.isFinite(v.duration) ? v.duration : v.currentTime) * 1000), width: v.videoWidth, height: v.videoHeight });
      v.src = '';
    };
    v.onerror = () => reject(new Error('Could not read video ' + absPath));
  });
}

export async function loadProject(path: string): Promise<LoadedProject> {
  const file = JSON.parse(await api.readText(path)) as ProjectFile;
  if (file.app !== 'cliqzen') throw new Error('Not a Cliqzen project');
  const dir = dirname(path);
  let telemetry: Telemetry | null = null;
  if (file.media.cursor) {
    try { telemetry = JSON.parse(await api.readText(resolveMedia(dir, file.media.cursor))); } catch { telemetry = null; }
  }
  file.edit = upgradeEdit(file.edit, telemetry);
  await api.addRecent(path, file.name);
  return { path, dir, file, telemetry };
}

export async function saveProject(lp: LoadedProject, edit: EditState): Promise<LoadedProject> {
  const file: ProjectFile = { ...lp.file, edit };
  await api.writeText(lp.path, JSON.stringify(file, null, 1));
  await api.addRecent(lp.path, file.name);
  return { ...lp, file };
}

export async function createProjectFromRecording(folder: string, telemetry: Telemetry | null, files: string[]): Promise<LoadedProject> {
  const screenName = files.find((f) => f.startsWith('screen.')) ?? 'screen.webm';
  const screen = joinPath(folder, screenName);
  const info = await probeVideo(screen);
  const durationMs = info.durationMs || telemetry?.durationMs || 0;
  if (telemetry) telemetry.durationMs = durationMs;
  const name = basename(folder);
  const file: ProjectFile = {
    app: 'cliqzen', version: 1, name, createdAt: new Date().toISOString(),
    media: {
      screen: screenName,
      webcam: files.find((f) => f.startsWith('webcam.')),
      mic: files.includes('mic.webm') ? 'mic.webm' : undefined,
      system: files.includes('system.webm') ? 'system.webm' : undefined,
      cursor: telemetry ? 'cursor.json' : undefined,
    },
    videoSize: { width: info.width, height: info.height },
    durationMs,
    edit: defaultEdit(durationMs, telemetry),
  };
  const path = joinPath(folder, 'project.cliqzen');
  await api.writeText(path, JSON.stringify(file, null, 1));
  return loadProject(path);
}

export async function importVideoProject(videoPath: string, saveFolder: string): Promise<LoadedProject> {
  const info = await probeVideo(videoPath);
  const name = basename(videoPath).replace(/\.[^.]+$/, '');
  const folder = joinPath(saveFolder, `Imported ${name} ${Date.now().toString(36)}`);
  const file: ProjectFile = {
    app: 'cliqzen', version: 1, name, createdAt: new Date().toISOString(),
    media: { screen: videoPath },
    videoSize: { width: info.width, height: info.height },
    durationMs: info.durationMs,
    edit: defaultEdit(info.durationMs, null),
  };
  const path = joinPath(folder, 'project.cliqzen');
  await api.writeText(path, JSON.stringify(file, null, 1));
  return loadProject(path);
}
