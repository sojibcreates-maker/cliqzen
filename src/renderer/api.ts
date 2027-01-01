import type { CliqzenApi } from '../../electron/preload';

declare global { interface Window { cliqzen: CliqzenApi } }
export const api = window.cliqzen;

export interface SourceInfo { id: string; name: string; kind: 'screen' | 'window'; displayId: string | null; size: { width: number; height: number } | null; thumbnail: string | null }
export interface AppSettings {
  saveFolder: string; hotkeys: { toggle: string; mark: string; pause?: string; mistake?: string }; language: 'en' | 'bn'; theme: 'dark' | 'light'; countdown: number;
  recent: Array<{ path: string; name: string; updatedAt: string }>;
  secretsSet: Record<string, boolean>;
  ai: { baseUrl: string; model: string };
  cartesia: { model: string; version: string; voiceId: string; language: string };
  whisper: { model: 'tiny' | 'base' | 'small'; language: string; binUrl: string; customBin: string };
  youtube: { clientId: string; privacy: 'private' | 'unlisted' | 'public' };
  recording: { lowCpu: boolean; noiseSuppression: boolean; echoCancellation: boolean; rnnoise: boolean; camPreview: boolean; camPreviewDisplay: string; typingZoom: boolean; keyTelemetry: boolean; keyNames: boolean };
  cloudflare: { accountId: string; baseUrl: string; deployedAt?: string; shares?: Array<{ id: string; title: string; url: string; file: string; protected: boolean; createdAt: string }> };
  screenshotHotkey: string;
  teleprompter: { text: string; speed: number; fontSize: number; mirror: boolean };
  brandPresets: Array<{ name: string; brand: any }>;
  drawHotkey: string;
  floatingBar: boolean;
  asrEngine: 'tinyasr' | 'whisper';
  autoUpdate: boolean;
}

/** Subscribe to long-task progress events from the main process. */
export function onTask(task: string, cb: (label: string, pct: number) => void) {
  return api.on('task:progress', (e: { task: string; label: string; pct: number }) => { if (e.task === task) cb(e.label, e.pct); });
}

/** URL for a local file served through the cliqzen-media protocol (supports Range for seeking). */
export const mediaUrl = (absPath: string) => `cliqzen-media://file/${encodeURIComponent(absPath)}`;

export const dirname = (p: string) => p.replace(/[\\/][^\\/]*$/, '');
export const basename = (p: string) => p.replace(/^.*[\\/]/, '');
export const joinPath = (dir: string, name: string) => {
  const sep = dir.includes('\\') && !dir.includes('/') ? '\\' : '/';
  return dir.replace(/[\\/]+$/, '') + sep + name;
};
export const isAbsolute = (p: string) => /^([a-zA-Z]:[\\/]|\\\\|\/)/.test(p);
export const resolveMedia = (projectDir: string, p: string) => (isAbsolute(p) ? p : joinPath(projectDir, p));

export function fmtTime(ms: number, withMs = false) {
  const t = Math.max(0, ms) / 1000;
  const m = Math.floor(t / 60), s = Math.floor(t % 60);
  const base = `${m}:${String(s).padStart(2, '0')}`;
  return withMs ? `${base}.${String(Math.floor((t % 1) * 10))}` : base;
}
export function fmtBytes(n: number) {
  if (n < 1024) return `${n} B`;
  if (n < 1024 ** 2) return `${(n / 1024).toFixed(1)} KB`;
  if (n < 1024 ** 3) return `${(n / 1024 ** 2).toFixed(1)} MB`;
  return `${(n / 1024 ** 3).toFixed(2)} GB`;
}

/** Absolute filesystem path of a file shipped next to index.html (e.g. built-in music). */
export function appFilePath(rel: string) {
  const u = new URL(rel, location.href);
  let p = decodeURIComponent(u.pathname);
  if (/^\/[A-Za-z]:\//.test(p)) p = p.slice(1).replace(/\//g, '\\');
  return p;
}
export const BUILTIN_MUSIC = [
  { id: 'calm-indigo', name: 'Calm Indigo', file: 'music/calm-indigo.ogg' },
  { id: 'sunny-steps', name: 'Sunny Steps', file: 'music/sunny-steps.ogg' },
  { id: 'focus-pulse', name: 'Focus Pulse', file: 'music/focus-pulse.ogg' },
];
