import { app } from 'electron';
import fs from 'node:fs';
import path from 'node:path';

export interface RecentProject { path: string; name: string; updatedAt: string; thumb?: string }
export interface Settings {
  saveFolder: string;
  hotkeys: { toggle: string; mark: string; pause?: string; mistake?: string };
  language: 'en' | 'bn';
  theme: 'dark' | 'light';
  countdown: number;
  recent: RecentProject[];
  /** safeStorage-encrypted secrets (base64). Never sent to the renderer. */
  secrets: Record<string, string>;
  ai: { baseUrl: string; model: string };
  cartesia: { model: string; version: string; voiceId: string; language: string };
  whisper: { model: 'tiny' | 'base' | 'small'; language: string; binUrl: string; customBin: string };
  youtube: { clientId: string; privacy: 'private' | 'unlisted' | 'public' };
  recording: { lowCpu: boolean; noiseSuppression: boolean; echoCancellation: boolean; rnnoise: boolean; camPreview: boolean; camPreviewDisplay: string; typingZoom: boolean; keyTelemetry: boolean; keyNames: boolean };
  /** v1.3 share links on the user's Cloudflare account (token + admin secret live in `secrets`). */
  cloudflare: { accountId: string; baseUrl: string; deployedAt?: string; shares?: Array<{ id: string; title: string; url: string; file: string; protected: boolean; createdAt: string }> };
  screenshotHotkey: string;
  teleprompter: { text: string; speed: number; fontSize: number; mirror: boolean };
  brandPresets: Array<{ name: string; brand: unknown }>;
  drawHotkey: string;
  /** UI generation the settings were last migrated for (2 = Warm Studio, v1.2). */
  uiVersion?: number;
  /** v1.4: show the floating recorder bar when the app opens; caption engine. */
  floatingBar: boolean;
  asrEngine: 'tinyasr' | 'whisper';
  /** v1.5: check GitHub Releases for a newer Cliqzen on launch. */
  autoUpdate: boolean;
}

const file = () => path.join(app.getPath('userData'), 'settings.json');

export function defaults(): Settings {
  return {
    saveFolder: path.join(app.getPath('documents'), 'Cliqzen'),
    hotkeys: { toggle: 'CommandOrControl+Shift+R', mark: 'CommandOrControl+Alt+Z', pause: 'CommandOrControl+Shift+P', mistake: 'CommandOrControl+Shift+M' },
    language: 'en',
    theme: 'light',
    countdown: 3,
    recent: [],
    secrets: {},
    ai: { baseUrl: 'https://api.openai.com/v1', model: 'gpt-4o-mini' },
    cartesia: { model: 'sonic-3.6', version: '2026-08-14', voiceId: '', language: 'en' },
    whisper: { model: 'base', language: 'auto', binUrl: 'https://github.com/ggml-org/whisper.cpp/releases/download/b5907/whisper-bin-x64.zip', customBin: '' },
    youtube: { clientId: '', privacy: 'private' },
    recording: { lowCpu: true, noiseSuppression: true, echoCancellation: true, rnnoise: false, camPreview: true, camPreviewDisplay: '', typingZoom: true, keyTelemetry: true, keyNames: false },
    cloudflare: { accountId: '', baseUrl: '', shares: [] },
    screenshotHotkey: 'CommandOrControl+Shift+S',
    teleprompter: { text: 'Paste your script here…', speed: 40, fontSize: 38, mirror: false },
    brandPresets: [],
    drawHotkey: 'CommandOrControl+Shift+D',
    uiVersion: 2,
    floatingBar: true,
    asrEngine: 'tinyasr',
    autoUpdate: true,
  };
}

let cache: Settings | null = null;

/** Atomic write: temp file + rename, so a crash mid-write cannot corrupt settings.json. */
function writeSettings(s: Settings) {
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  const tmp = `${file()}.tmp-${process.pid}`;
  fs.writeFileSync(tmp, JSON.stringify(s, null, 2));
  fs.renameSync(tmp, file());
}
export function getSettings(): Settings {
  if (cache) return cache;
  try {
    const raw = JSON.parse(fs.readFileSync(file(), 'utf8'));
    const d = defaults();
    cache = { ...d, ...raw, hotkeys: { ...d.hotkeys, ...(raw.hotkeys || {}) } } as Settings;
    for (const k of ['ai', 'cartesia', 'whisper', 'youtube', 'recording', 'teleprompter', 'cloudflare'] as const) (cache as any)[k] = { ...(d as any)[k], ...(raw[k] || {}) };
    // v1.2 Warm Studio: the light theme is the new default; move older installs over once (they can switch back in Settings).
    if (!raw.uiVersion || raw.uiVersion < 2) {
      cache!.theme = 'light'; cache!.uiVersion = 2;
      try { writeSettings(cache); } catch { /* read-only */ }
    }
  } catch {
    // Keep a corrupt settings file for recovery instead of silently overwriting it.
    try { if (fs.existsSync(file())) fs.renameSync(file(), `${file()}.bak-${Date.now()}`); } catch { /* ignore */ }
    cache = defaults();
  }
  return cache!;
}

export function setSettings(patch: Partial<Settings>): Settings {
  cache = { ...getSettings(), ...patch };
  writeSettings(cache);
  return cache;
}

export function addRecent(p: string, name: string) {
  const s = getSettings();
  const recent = [{ path: p, name, updatedAt: new Date().toISOString() }, ...s.recent.filter((r) => r.path !== p)].slice(0, 20);
  setSettings({ recent });
}

/** Settings as sent to the renderer: secrets replaced by "is set" flags. */
export function publicSettings() {
  const s = getSettings();
  const { secrets, ...rest } = s;
  return { ...rest, secretsSet: Object.fromEntries(Object.keys(secrets || {}).map((k) => [k, true])) };
}
