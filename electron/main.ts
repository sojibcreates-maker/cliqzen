import {
  app, BrowserWindow, ipcMain, desktopCapturer, screen, session, protocol, dialog, shell,
  globalShortcut, Tray, Menu, nativeImage, nativeTheme, systemPreferences,
} from 'electron';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { getSettings, setSettings, addRecent, publicSettings, type Settings } from './settings';
import { setSecret } from './secrets';
import { chat, cartesiaTts, cartesiaVoices } from './ai';
import { whisperStatus, ensureWhisper, transcribe } from './whisper';
import { youtubeConnect, youtubeStatus, youtubeUpload } from './youtube';
import { TelemetryRecorder } from './telemetry';
import { hwndFromSourceId } from '../src/core/winmap';
import { scrcpyAvailable, listPhones, startPhone, stopPhone, phoneRunning } from './scrcpy';
import { setupShare, shareStatus, shareVideo, shareStats, pingShare } from './cloudflare';
import { searchFonts, downloadFont, installedFonts } from './fonts';
import { tinyStatus, tinyTranscribe, setTinyRes, tinyShutdown } from './tinyasr';
import { captureDisplay, captureWindow, pickRegion, cropDip, scrollingCapture, regionWin } from './screenshot';
import { checkForUpdate, downloadAndInstall, openReleasePage } from './update';

const isDev = !!process.env.CLIQZEN_DEV;
const SELFTEST = process.env.CLIQZEN_SELFTEST || '';
const RES = app.isPackaged ? process.resourcesPath : path.join(__dirname, '../../resources');
const ICON_PNG = path.join(RES, 'icon.png');
const ICON_ICO = path.join(RES, 'icon.ico');
const RENDERER = path.join(__dirname, '../renderer/index.html');

app.setName('Cliqzen');
// headless self-test only: isolated profile so a fixture settings.json can be used
if (SELFTEST && process.env.CLIQZEN_USERDATA) app.setPath('userData', process.env.CLIQZEN_USERDATA);
if (process.platform === 'win32') app.setAppUserModelId('com.bonna.cliqzen');

protocol.registerSchemesAsPrivileged([
  { scheme: 'cliqzen-media', privileges: { standard: true, secure: true, supportFetchAPI: true, stream: true, bypassCSP: true, corsEnabled: true } },
]);

if (!SELFTEST && !app.requestSingleInstanceLock()) app.quit();

let mainWin: BrowserWindow | null = null;
let hudWin: BrowserWindow | null = null;
let tray: Tray | null = null;
let trayOk = false; // bar-only launch is only safe if the tray can bring the UI back
let telemetry: TelemetryRecorder | null = null;
let pendingCapture: { sourceId: string; systemAudio: boolean } | null = null;
let recording: { folder: string; streams: Map<string, fs.WriteStream> } | null = null;
let isRecording = false;
let drawWin: BrowserWindow | null = null;
let prompterWin: BrowserWindow | null = null;
let camWin: BrowserWindow | null = null;
let recDisplayBounds: Electron.Rectangle | null = null;
let partialTimer: NodeJS.Timeout | null = null;
let lastCursorHidden = false;
let barWin: BrowserWindow | null = null;
let regionRecWin: BrowserWindow | null = null;
let regionRecResolve: ((r: unknown) => void) | null = null;

// Warm Studio: native Windows 11 caption buttons drawn over the title bar in the sidebar colour.
const THEME_OVERLAY = {
  dark: { color: '#201c18', symbolColor: '#f6efe4' },
  light: { color: '#f3ede3', symbolColor: '#1c1a3d' },
};
const TITLEBAR_H = 44;

function appIcon() {
  const p = process.platform === 'win32' && fs.existsSync(ICON_ICO) ? ICON_ICO : ICON_PNG;
  return nativeImage.createFromPath(p);
}

function createMainWindow() {
  const s = getSettings();
  const wa = screen.getPrimaryDisplay().workAreaSize;
  const fitW = Math.min(1360, Math.max(900, wa.width - 24)), fitH = Math.min(860, Math.max(600, wa.height - 24));
  mainWin = new BrowserWindow({
    width: SELFTEST && process.env.CLIQZEN_WIN_W ? +process.env.CLIQZEN_WIN_W : fitW, height: SELFTEST && process.env.CLIQZEN_WIN_H ? +process.env.CLIQZEN_WIN_H : fitH, minWidth: Math.min(960, fitW), minHeight: Math.min(600, fitH), center: true,
    title: 'Cliqzen',
    icon: appIcon(),
    backgroundColor: s.theme === 'light' ? '#faf6ef' : '#1a1714',
    titleBarStyle: 'hidden',
    titleBarOverlay: { ...THEME_OVERLAY[s.theme], height: TITLEBAR_H },
    show: false,
    webPreferences: {
      preload: path.join(__dirname, 'preload.js'),
      contextIsolation: true,
      nodeIntegration: false,
      backgroundThrottling: false,
      sandbox: false,
    },
  });
  mainWin.setMenuBarVisibility(false);
  mainWin.once('ready-to-show', () => { if (!SELFTEST && (wa.width < 1400 || wa.height < 900)) mainWin?.maximize(); if (SELFTEST || getSettings().floatingBar === false || !trayOk) mainWin?.show(); }); // v1.5.1: bar-only launch, UI opens from the bar/tray
  if (isDev && process.env.VITE_URL) mainWin.loadURL(process.env.VITE_URL);
  else mainWin.loadFile(RENDERER);
  mainWin.on('close', (e) => { if (!SELFTEST && (isRecording || recording)) { e.preventDefault(); void confirmQuitWhileRecording(); } else if (!SELFTEST && !quitting && trayOk && getSettings().floatingBar !== false) { e.preventDefault(); mainWin?.hide(); } });
  mainWin.on('closed', () => { mainWin = null; hudWin?.destroy(); hudWin = null; barWin?.destroy(); barWin = null; });
}

function createHud() {
  if (hudWin && !hudWin.isDestroyed()) return hudWin;
  const d = screen.getPrimaryDisplay().workArea;
  hudWin = new BrowserWindow({
    width: 384, height: 76, x: Math.round(d.x + d.width / 2 - 192), y: d.y + 18,
    frame: false, transparent: true, resizable: false, alwaysOnTop: true, skipTaskbar: true,
    focusable: true, show: false, hasShadow: false, icon: appIcon(),
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, backgroundThrottling: false, sandbox: false },
  });
  hudWin.setAlwaysOnTop(true, 'screen-saver');
  // Keep the HUD out of screen captures (WDA_EXCLUDEFROMCAPTURE on Windows 10 2004+).
  hudWin.setContentProtection(true);
  if (isDev && process.env.VITE_URL) hudWin.loadURL(process.env.VITE_URL + '#hud');
  else hudWin.loadFile(RENDERER, { hash: 'hud' });
  hudWin.on('closed', () => { hudWin = null; });
  return hudWin;
}

// v1.4 floating recorder bar: small, frameless, always on top, draggable, hidden from captures.
const BAR_W = 588, BAR_H = 64; // +40 for the v1.6 mistake button while recording
function createBar(show = true) {
  if (barWin && !barWin.isDestroyed()) { if (show) barWin.showInactive(); return barWin; }
  const d = screen.getPrimaryDisplay().workArea;
  barWin = new BrowserWindow({
    width: BAR_W, height: BAR_H, x: Math.round(d.x + d.width / 2 - BAR_W / 2), y: d.y + 14,
    frame: false, transparent: true, resizable: false, alwaysOnTop: true, skipTaskbar: true, maximizable: false, minimizable: false,
    focusable: true, show: false, hasShadow: false, icon: appIcon(), roundedCorners: true, title: 'Cliqzen recorder',
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, backgroundThrottling: false, sandbox: false },
  });
  barWin.setAlwaysOnTop(true, 'floating');
  barWin.setContentProtection(true); // never appears in the recording (WDA_EXCLUDEFROMCAPTURE)
  if (isDev && process.env.VITE_URL) barWin.loadURL(process.env.VITE_URL + '#bar');
  else barWin.loadFile(RENDERER, { hash: 'bar' });
  barWin.once('ready-to-show', () => { if (show) barWin?.showInactive(); });
  barWin.on('closed', () => { barWin = null; refreshTray(); });
  return barWin;
}
const barVisible = () => !!barWin && !barWin.isDestroyed() && barWin.isVisible();
function pickRecordRegion(): Promise<unknown> {
  const d = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  regionRecWin?.destroy();
  regionRecWin = new BrowserWindow({ ...d.bounds, frame: false, transparent: true, alwaysOnTop: true, skipTaskbar: true, resizable: false, movable: false, show: false, hasShadow: false, enableLargerThanScreen: true,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, sandbox: false } });
  regionRecWin.setAlwaysOnTop(true, 'screen-saver'); regionRecWin.setContentProtection(true);
  if (isDev && process.env.VITE_URL) regionRecWin.loadURL(process.env.VITE_URL + '#regionrec'); else regionRecWin.loadFile(RENDERER, { hash: 'regionrec' });
  regionRecWin.once('ready-to-show', () => { regionRecWin?.show(); regionRecWin?.focus(); });
  return new Promise((res) => { regionRecResolve = (r) => { res(r ? { ...(r as object), displayId: String(d.id) } : null); }; regionRecWin!.on('closed', () => { regionRecWin = null; regionRecResolve?.(null); regionRecResolve = null; }); });
}

function auxWindow(hash: string, opts: Electron.BrowserWindowConstructorOptions) {
  const w = new BrowserWindow({
    show: false, icon: appIcon(), ...opts,
    webPreferences: { preload: path.join(__dirname, 'preload.js'), contextIsolation: true, backgroundThrottling: false, sandbox: false },
  });
  if (isDev && process.env.VITE_URL) w.loadURL(process.env.VITE_URL + '#' + hash);
  else w.loadFile(RENDERER, { hash });
  return w;
}

/** Live drawing overlay: a transparent, always-on-top window over the recorded display (captured in the video). */
function toggleDraw(force?: boolean) {
  const on = force ?? !(drawWin && !drawWin.isDestroyed() && drawWin.isVisible());
  if (!on) { drawWin?.hide(); drawWin?.webContents.send('draw:state', false); return false; }
  const b = recDisplayBounds ?? screen.getDisplayNearestPoint(screen.getCursorScreenPoint()).bounds;
  if (!drawWin || drawWin.isDestroyed()) {
    drawWin = auxWindow('draw', { x: b.x, y: b.y, width: b.width, height: b.height, frame: false, transparent: true, alwaysOnTop: true, skipTaskbar: true, resizable: false, hasShadow: false, focusable: true, fullscreenable: false });
    drawWin.setAlwaysOnTop(true, 'screen-saver');
    drawWin.on('closed', () => { drawWin = null; });
  } else drawWin.setBounds(b);
  const show = () => { drawWin!.show(); drawWin!.focus(); drawWin!.webContents.send('draw:state', true); };
  if (drawWin.webContents.isLoading()) drawWin.webContents.once('did-finish-load', show); else show();
  return true;
}

function showPrompter() {
  if (prompterWin && !prompterWin.isDestroyed()) { prompterWin.show(); prompterWin.focus(); return; }
  const d = screen.getPrimaryDisplay().workArea;
  prompterWin = auxWindow('prompter', { width: 560, height: 360, x: d.x + Math.round(d.width / 2 - 280), y: d.y + 90, alwaysOnTop: true, frame: false, transparent: false, backgroundColor: '#1c1a3d', resizable: true, minWidth: 360, minHeight: 200, title: 'Cliqzen Teleprompter' });
  prompterWin.setAlwaysOnTop(true, 'floating');
  prompterWin.setContentProtection(true); // never appears in recordings
  prompterWin.once('ready-to-show', () => prompterWin?.show());
  prompterWin.on('closed', () => { prompterWin = null; });
}

function showCamPreview(deviceId: string, displayId: string) {
  const disp = screen.getAllDisplays().find((d) => String(d.id) === displayId) ?? screen.getPrimaryDisplay();
  const wa = disp.workArea;
  if (camWin && !camWin.isDestroyed()) camWin.destroy();
  camWin = auxWindow('campreview', { width: 260, height: 260, x: wa.x + wa.width - 290, y: wa.y + wa.height - 300, frame: false, transparent: true, alwaysOnTop: true, skipTaskbar: true, resizable: true, hasShadow: false });
  camWin.setAlwaysOnTop(true, 'screen-saver');
  camWin.setContentProtection(true); // webcam is recorded separately, keep the preview out of the screen capture
  camWin.webContents.once('did-finish-load', () => { camWin?.showInactive(); camWin?.webContents.send('campreview:device', deviceId); });
  camWin.on('closed', () => { camWin = null; });
}

let quitConfirmed = false;
let quitDialogOpen = false;
/** Never silently quit mid-recording: ask, and let the renderer stop + finalize first. */
async function confirmQuitWhileRecording() {
  if (quitDialogOpen) return;
  quitDialogOpen = true;
  try {
    const canStop = !!mainWin && !mainWin.isDestroyed();
    const parent = mainWin && !mainWin.isDestroyed() && mainWin.isVisible() ? mainWin : undefined;
    const opts: Electron.MessageBoxOptions = {
      type: 'warning',
      buttons: canStop ? ['Cancel', 'Stop recording & quit'] : ['Cancel', 'Quit anyway'],
      defaultId: 0, cancelId: 0,
      message: 'A recording is in progress',
      detail: canStop ? 'Quitting now would lose this take. Stop the recording and finish it first?' : 'Quitting now will lose this take.',
    };
    const r = parent ? await dialog.showMessageBox(parent, opts) : await dialog.showMessageBox(opts);
    if (r.response !== 1) return;
    if (canStop) sendMain('app:stop-and-quit'); // renderer stops/finalizes, then calls app:quit
    else { quitConfirmed = true; app.quit(); }
  } finally { quitDialogOpen = false; }
}

function createTray() {
  try {
    const img = nativeImage.createFromPath(ICON_PNG).resize({ width: 16, height: 16 });
    tray = new Tray(img);
    tray.setToolTip('Cliqzen');
    const rebuild = () => tray?.setContextMenu(Menu.buildFromTemplate([
      { label: 'Open Cliqzen', click: () => { mainWin?.show(); mainWin?.focus(); } },
      { label: isRecording ? 'Stop recording' : 'New recording', click: () => sendMain('hotkey', 'toggle') },
      ...(isRecording ? [{ label: 'Pause / resume', click: () => sendMain('hotkey', 'pause') }] : []),
      { label: barVisible() ? 'Hide recorder bar' : 'Show recorder bar', click: () => { if (barVisible()) barWin?.hide(); else createBar(true); refreshTray(); } },
      { type: 'separator' },
      { label: 'Quit', click: () => app.quit() },
    ]));
    rebuild();
    tray.on('click', () => { mainWin?.show(); mainWin?.focus(); });
    (tray as any)._rebuild = rebuild;
    trayOk = true;
  } catch (e) { trayOk = false; console.warn('[cliqzen] tray failed', e); }
}
const refreshTray = () => (tray as any)?._rebuild?.();

function sendMain(channel: string, ...args: unknown[]) { mainWin?.webContents.send(channel, ...args); }

function registerHotkeys() {
  globalShortcut.unregisterAll();
  const s = getSettings();
  const ok: Record<string, boolean> = {};
  try { ok.toggle = globalShortcut.register(s.hotkeys.toggle, () => sendMain('hotkey', 'toggle')); } catch { ok.toggle = false; }
  try { ok.pause = globalShortcut.register(s.hotkeys.pause || 'CommandOrControl+Shift+P', () => sendMain('hotkey', 'pause')); } catch { ok.pause = false; }
  try { ok.draw = globalShortcut.register(s.drawHotkey || 'CommandOrControl+Shift+D', () => toggleDraw()); } catch { ok.draw = false; }
  try { ok.mark = globalShortcut.register(s.hotkeys.mark, () => { telemetry?.mark(); sendMain('hotkey', 'mark'); hudWin?.webContents.send('hud:flash', 'mark'); }); } catch { ok.mark = false; }
  try { ok.mistake = globalShortcut.register(s.hotkeys.mistake || 'CommandOrControl+Shift+M', () => { if (telemetry?.mistake()) { barWin?.webContents.send('bar:flash', 'mistake'); hudWin?.webContents.send('hud:flash', 'mistake'); } }); } catch { ok.mistake = false; }
  try { ok.shot = globalShortcut.register(s.screenshotHotkey || 'CommandOrControl+Shift+S', () => sendMain('hotkey', 'shot')); } catch { ok.shot = false; }
  return ok;
}

function stamp() {
  const d = new Date();
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}-${p(d.getMinutes())}-${p(d.getSeconds())}`;
}

// ---------- media protocol with Range support ----------
function mime(p: string) {
  const e = path.extname(p).toLowerCase();
  return ({ '.webm': 'video/webm', '.mp4': 'video/mp4', '.png': 'image/png', '.jpg': 'image/jpeg', '.jpeg': 'image/jpeg', '.webp': 'image/webp', '.json': 'application/json', '.mkv': 'video/x-matroska', '.ttf': 'font/ttf', '.otf': 'font/otf', '.woff2': 'font/woff2', '.woff': 'font/woff', '.wav': 'audio/wav', '.html': 'text/html' } as Record<string, string>)[e] || 'application/octet-stream';
}

function registerMediaProtocol() {
  protocol.handle('cliqzen-media', async (req) => {
    try {
      const u = new URL(req.url);
      const filePath = decodeURIComponent(u.pathname.replace(/^\//, ''));
      const stat = await fs.promises.stat(filePath);
      const size = stat.size;
      const range = req.headers.get('range');
      const headers: Record<string, string> = { 'Content-Type': mime(filePath), 'Accept-Ranges': 'bytes', 'Access-Control-Allow-Origin': '*', 'Cache-Control': 'no-cache' };
      if (range) {
        const m = /bytes=(\d*)-(\d*)/.exec(range);
        let start = m && m[1] ? parseInt(m[1], 10) : 0;
        let end = m && m[2] ? parseInt(m[2], 10) : size - 1;
        if (m && !m[1] && m[2]) { start = Math.max(0, size - parseInt(m[2], 10)); end = size - 1; }
        end = Math.min(end, size - 1);
        if (start > end || start >= size) return new Response(null, { status: 416, headers: { 'Content-Range': `bytes */${size}` } });
        const stream = fs.createReadStream(filePath, { start, end });
        return new Response(nodeToWeb(stream), { status: 206, headers: { ...headers, 'Content-Range': `bytes ${start}-${end}/${size}`, 'Content-Length': String(end - start + 1) } });
      }
      return new Response(nodeToWeb(fs.createReadStream(filePath)), { status: 200, headers: { ...headers, 'Content-Length': String(size) } });
    } catch (e) {
      return new Response('not found', { status: 404 });
    }
  });
}

function nodeToWeb(stream: fs.ReadStream): ReadableStream {
  return new ReadableStream({
    start(controller) {
      stream.on('data', (chunk) => controller.enqueue(new Uint8Array(chunk as Buffer)));
      stream.on('end', () => controller.close());
      stream.on('error', (err) => controller.error(err));
    },
    cancel() { stream.destroy(); },
  });
}

// ---------- IPC ----------
const exportsOpen = new Map<number, number>(); // id -> fd
let exportSeq = 1;

function setupIpc() {
  ipcMain.handle('app:info', () => ({
    version: app.getVersion(), platform: process.platform, selftest: SELFTEST || null,
    documents: app.getPath('documents'),
    user: (() => { try { return os.userInfo().username; } catch { return ''; } })(),
  }));
  ipcMain.handle('settings:get', () => publicSettings());
  ipcMain.handle('settings:set', (_e, patch: Partial<Settings>) => {
    delete (patch as any).secrets; delete (patch as any).secretsSet;
    const s = setSettings(patch);
    if (patch.hotkeys || patch.drawHotkey || patch.screenshotHotkey) registerHotkeys();
    if (patch.theme && mainWin) {
      try { mainWin.setTitleBarOverlay({ ...THEME_OVERLAY[s.theme], height: TITLEBAR_H }); mainWin.setBackgroundColor(s.theme === 'light' ? '#faf6ef' : '#1a1714'); } catch { /* not supported */ }
      nativeTheme.themeSource = s.theme;
    }
    return publicSettings();
  });
  ipcMain.handle('hotkeys:apply', () => registerHotkeys());
  ipcMain.handle('update:check', () => checkForUpdate());
  let updateInstalling = false;
  ipcMain.handle('update:install', async (e) => {
    if (updateInstalling) throw new Error('An update install is already running.');
    if (isRecording || recording) throw new Error('Stop the recording before updating Cliqzen.');
    updateInstalling = true;
    try {
      const r = await downloadAndInstall(progressTo(e, 'update'));
      quitConfirmed = true;
      setTimeout(() => app.quit(), 600); // installer replaces files, then relaunches Cliqzen
      return r;
    } finally { updateInstalling = false; }
  });
  ipcMain.handle('app:quit', () => { quitConfirmed = true; app.quit(); return true; });
  ipcMain.handle('update:openRelease', () => openReleasePage());
  ipcMain.handle('secrets:set', (_e, name: string, value: string) => { setSecret(name, value); return publicSettings(); });
  ipcMain.handle('displays:list', () => screen.getAllDisplays().map((d, i) => ({ id: String(d.id), label: `Display ${i + 1} · ${d.size.width}×${d.size.height}${d.id === screen.getPrimaryDisplay().id ? ' (primary)' : ''}` })));
  ipcMain.handle('windows:list', async () => (await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 0, height: 0 } })).map((w) => ({ id: w.id, name: w.name })));

  // AI / captions / voiceover / upload (all network calls happen here so keys never reach the renderer)
  const progressTo = (e: Electron.IpcMainInvokeEvent, task: string) => (label: string, pct: number) => e.sender.send('task:progress', { task, label, pct });
  ipcMain.handle('ai:chat', (_e, body) => chat(body));
  ipcMain.handle('whisper:status', () => whisperStatus());
  ipcMain.handle('whisper:ensure', (e, model: string) => ensureWhisper(model, progressTo(e, 'whisper')).then(() => whisperStatus()));
  ipcMain.handle('whisper:transcribe', (e, wav: string, model: string, lang: string) => transcribe(wav, model, lang, progressTo(e, 'whisper')));
  ipcMain.handle('tts:voices', () => cartesiaVoices());
  ipcMain.handle('tts:speak', (_e, text: string, voiceId: string, lang: string, outPath: string) => cartesiaTts(text, voiceId, lang, outPath));
  ipcMain.handle('yt:status', () => youtubeStatus());
  ipcMain.handle('yt:connect', () => youtubeConnect());
  ipcMain.handle('yt:upload', (e, file: string, meta) => youtubeUpload(file, meta, (p) => e.sender.send('task:progress', { task: 'youtube', label: 'Uploading', pct: p })));
  ipcMain.handle('clipboard:write', (_e, text: string) => { require('electron').clipboard.writeText(text); return true; });

  // helper windows
  ipcMain.handle('draw:toggle', (_e, on?: boolean) => toggleDraw(on));
  ipcMain.handle('draw:passthrough', (_e, pass: boolean) => { drawWin?.setIgnoreMouseEvents(pass, { forward: true }); return true; });
  ipcMain.handle('prompter:show', () => { showPrompter(); return true; });
  ipcMain.handle('prompter:close', () => { prompterWin?.close(); return true; });
  ipcMain.handle('campreview:show', (_e, deviceId: string, displayId: string) => { showCamPreview(deviceId, displayId); return true; });
  ipcMain.handle('campreview:hide', () => { camWin?.destroy(); camWin = null; return true; });

  // crash recovery of unfinished recordings
  ipcMain.handle('recovery:list', async () => {
    const root = getSettings().saveFolder;
    const out: Array<{ folder: string; startedAt: string; files: string[]; size: number }> = [];
    try {
      for (const name of await fs.promises.readdir(root)) {
        const folder = path.join(root, name);
        const lock = path.join(folder, 'recording.lock');
        if (!fs.existsSync(lock)) continue;
        if (recording && recording.folder === folder) continue;
        const info = JSON.parse(await fs.promises.readFile(lock, 'utf8').catch(() => '{}'));
        const files = (await fs.promises.readdir(folder)).filter((f) => /\.(webm|mkv)$/.test(f));
        let size = 0; for (const f of files) size += (await fs.promises.stat(path.join(folder, f))).size;
        out.push({ folder, startedAt: info.startedAt ?? '', files, size });
      }
    } catch { /* no save folder yet */ }
    return out;
  });
  ipcMain.handle('recovery:finish', async (_e, folder: string) => {
    // telemetry: prefer final cursor.json, else the periodic partial snapshot
    const part = path.join(folder, 'cursor.partial.json'), fin = path.join(folder, 'cursor.json');
    if (!fs.existsSync(fin) && fs.existsSync(part)) await fs.promises.copyFile(part, fin);
    await fs.promises.rm(path.join(folder, 'recording.lock'), { force: true });
    await fs.promises.rm(part, { force: true });
    const tel = fs.existsSync(fin) ? JSON.parse(await fs.promises.readFile(fin, 'utf8')) : null;
    const files = (await fs.promises.readdir(folder)).filter((f) => /\.(webm|mkv)$/.test(f) && !f.includes('.remux.'));
    return { folder, telemetry: tel, files };
  });
  ipcMain.handle('recovery:discard', async (_e, folder: string) => { await fs.promises.rm(path.join(folder, 'recording.lock'), { force: true }); return true; });

  ipcMain.handle('sources:list', async () => {
    const displays = screen.getAllDisplays();
    const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 400, height: 225 }, fetchWindowIcons: false });
    return sources
      .filter((s) => !/Cliqzen/i.test(s.name) || s.id.startsWith('screen'))
      .map((s, i) => {
        const isScreen = s.id.startsWith('screen');
        const disp = isScreen ? (displays.find((d) => String(d.id) === s.display_id) ?? displays[i] ?? displays[0]) : null;
        return {
          id: s.id, name: isScreen ? (s.name || `Screen ${i + 1}`) : s.name, kind: isScreen ? 'screen' : 'window',
          displayId: disp ? String(disp.id) : null,
          size: disp ? { width: Math.round(disp.size.width * disp.scaleFactor), height: Math.round(disp.size.height * disp.scaleFactor) } : null,
          thumbnail: s.thumbnail.isEmpty() ? null : s.thumbnail.toDataURL(),
        };
      });
  });

  ipcMain.handle('media:access', async () => {
    if (process.platform === 'darwin') {
      return { screen: systemPreferences.getMediaAccessStatus('screen'), mic: systemPreferences.getMediaAccessStatus('microphone'), camera: systemPreferences.getMediaAccessStatus('camera') };
    }
    return { screen: 'granted', mic: 'granted', camera: 'granted' };
  });

  ipcMain.handle('capture:select', (_e, sel: { sourceId: string; systemAudio: boolean }) => { pendingCapture = sel; return true; });

  ipcMain.handle('rec:begin', async (_e, opts: { sourceId: string; kind: 'screen' | 'window'; displayId: string | null; folder?: string }) => {
    if (recording || isRecording) throw new Error('A recording is already in progress.');
    const s = getSettings();
    const folder = opts.folder || path.join(s.saveFolder, `Recording ${stamp()}`);
    await fs.promises.mkdir(folder, { recursive: true });
    let bounds = null;
    if (opts.kind === 'screen') {
      const d = screen.getAllDisplays().find((x) => String(x.id) === opts.displayId) ?? screen.getPrimaryDisplay();
      bounds = { ...d.bounds, scaleFactor: d.scaleFactor };
    }
    telemetry = new TelemetryRecorder(bounds, opts.kind === 'screen', s.recording.keyTelemetry);
    telemetry.recordKeyNames = !!s.recording.keyNames;
    // v1.3: window recordings follow the window rect (Win32, DPI aware) so cursor + clicks map into it
    if (opts.kind === 'window') telemetry.hwnd = hwndFromSourceId(opts.sourceId);
    recDisplayBounds = bounds ? { x: bounds.x, y: bounds.y, width: bounds.width, height: bounds.height } : null;
    recording = { folder, streams: new Map() };
    await fs.promises.writeFile(path.join(folder, 'recording.lock'), JSON.stringify({ startedAt: new Date().toISOString(), app: app.getVersion() }));
    return { folder };
  });
  ipcMain.handle('rec:started', (_e, startEpoch: number, cursorHidden?: boolean) => {
    telemetry?.start(startEpoch); isRecording = true; refreshTray();
    lastCursorHidden = !!cursorHidden;
    if (partialTimer) clearInterval(partialTimer);
    // crash safety: snapshot telemetry every 10 s next to the chunked media files
    partialTimer = setInterval(() => {
      if (!telemetry || !recording) return;
      fs.promises.writeFile(path.join(recording.folder, 'cursor.partial.json'), JSON.stringify(telemetry.partial(lastCursorHidden))).catch(() => {});
    }, 10000);
    hudWin?.webContents.send('hud:state', { phase: 'recording', startEpoch });
    return true;
  });
  ipcMain.handle('rec:chunk', async (_e, name: string, data: ArrayBuffer) => {
    if (!recording) return false;
    let ws = recording.streams.get(name);
    if (!ws) { ws = fs.createWriteStream(path.join(recording.folder, name)); recording.streams.set(name, ws); }
    await new Promise<void>((res, rej) => ws!.write(Buffer.from(data), (err) => (err ? rej(err) : res())));
    return true;
  });
  ipcMain.handle('rec:pause', () => { telemetry?.pause(); hudWin?.webContents.send('hud:state', { phase: 'paused' }); return true; });
  ipcMain.handle('rec:resume', () => { telemetry?.resume(); hudWin?.webContents.send('hud:state', { phase: 'recording' }); return true; });
  ipcMain.handle('rec:mark', () => { telemetry?.mark(); return true; });
  ipcMain.handle('rec:mistake', () => telemetry?.mistake() ?? false);
  ipcMain.handle('rec:stop', async (_e, cursorHidden: boolean) => {
    isRecording = false; refreshTray();
    if (partialTimer) { clearInterval(partialTimer); partialTimer = null; }
    toggleDraw(false); camWin?.destroy(); camWin = null;
    const tel = telemetry?.stop(cursorHidden) ?? null;
    telemetry = null;
    if (!recording) return null;
    const { folder, streams } = recording;
    await Promise.all([...streams.values()].map((ws) => new Promise<void>((res) => ws.end(() => res()))));
    recording = null;
    if (tel) await fs.promises.writeFile(path.join(folder, 'cursor.json'), JSON.stringify(tel));
    await fs.promises.rm(path.join(folder, 'recording.lock'), { force: true });
    await fs.promises.rm(path.join(folder, 'cursor.partial.json'), { force: true });
    hudWin?.hide();
    return { folder, telemetry: tel, files: [...streams.keys()] };
  });
  // Cancelled countdown / failed start: drop the lock, partial chunks and the empty folder.
  ipcMain.handle('rec:abort', async () => {
    isRecording = false; refreshTray();
    if (partialTimer) { clearInterval(partialTimer); partialTimer = null; }
    toggleDraw(false); camWin?.destroy(); camWin = null;
    telemetry = null;
    if (!recording) return true;
    const { folder, streams } = recording;
    recording = null;
    await Promise.all([...streams.values()].map((ws) => new Promise<void>((res) => ws.end(() => res()))));
    for (const name of streams.keys()) await fs.promises.rm(path.join(folder, name), { force: true }).catch(() => {});
    await fs.promises.rm(path.join(folder, 'recording.lock'), { force: true }).catch(() => {});
    await fs.promises.rm(path.join(folder, 'cursor.partial.json'), { force: true }).catch(() => {});
    await fs.promises.rmdir(folder).catch(() => {}); // only if now empty; never delete a folder with other files
    hudWin?.hide();
    return true;
  });

  // HUD <-> main window
  ipcMain.handle('hud:show', (_e, state: unknown) => { if (barVisible()) { barWin!.webContents.send('bar:state', state); return true; } const h = createHud(); const send = () => { h.showInactive(); h.webContents.send('hud:state', state); }; if (h.webContents.isLoading()) h.webContents.once('did-finish-load', send); else send(); return true; });
  ipcMain.handle('hud:hide', () => { hudWin?.hide(); barWin?.webContents.send('bar:state', { phase: 'idle' }); return true; });
  // v1.4 floating bar
  ipcMain.handle('bar:show', () => { createBar(true); refreshTray(); return true; });
  ipcMain.handle('bar:hide', () => { barWin?.hide(); refreshTray(); return true; });
  ipcMain.handle('bar:visible', () => barVisible());
  ipcMain.handle('bar:command', (_e, cmd: unknown) => { if ((cmd as any)?.cmd === 'open') { if (mainWin) { if (mainWin.isMinimized()) mainWin.restore(); mainWin.show(); mainWin.focus(); } } sendMain('bar:command', cmd); return true; });
  ipcMain.handle('bar:state', (_e, st: unknown) => { barWin?.webContents.send('bar:state', st); return true; });
  ipcMain.handle('bar:resize', (_e, h: number) => { if (barWin) { const b = barWin.getBounds(); barWin.setBounds({ ...b, height: Math.max(BAR_H, Math.min(420, Math.round(h))) }); } return true; });
  ipcMain.handle('regionrec:pick', () => pickRecordRegion());
  ipcMain.handle('regionrec:done', (_e, r: unknown) => { const f = regionRecResolve; regionRecResolve = null; f?.(r); regionRecWin?.destroy(); return true; });
  // v1.4 tinyasr (on-device captions)
  ipcMain.handle('tinyasr:status', () => tinyStatus());
  ipcMain.handle('tinyasr:transcribe', (e, wav: string, lang: string) => tinyTranscribe(wav, lang, progressTo(e, 'tinyasr')));
  ipcMain.handle('hud:command', (_e, cmd: string) => { sendMain('hud:command', cmd); return true; });
  ipcMain.handle('win:hide', () => { mainWin?.minimize(); return true; });
  ipcMain.handle('win:show', () => { if (mainWin) { if (mainWin.isMinimized()) mainWin.restore(); mainWin.show(); mainWin.focus(); } return true; });

  // files & projects
  ipcMain.handle('fs:exists', (_e, p: string) => fs.existsSync(p));
  ipcMain.handle('fs:readText', (_e, p: string) => fs.promises.readFile(p, 'utf8'));
  ipcMain.handle('fs:writeText', async (_e, p: string, text: string) => { await fs.promises.mkdir(path.dirname(p), { recursive: true }); await fs.promises.writeFile(p, text); return true; });
  ipcMain.handle('fs:writeBinary', async (_e, p: string, data: ArrayBuffer) => { await fs.promises.mkdir(path.dirname(p), { recursive: true }); await fs.promises.writeFile(p, Buffer.from(data)); return true; });
  ipcMain.handle('fs:stat', async (_e, p: string) => { try { const s = await fs.promises.stat(p); return { size: s.size, mtime: s.mtimeMs }; } catch { return null; } });
  ipcMain.handle('fs:rename', async (_e, a: string, b: string) => { await fs.promises.rename(a, b); return true; });
  ipcMain.handle('fs:remove', async (_e, p: string) => { await fs.promises.rm(p, { force: true }); return true; });
  ipcMain.handle('fs:copy', async (_e, a: string, b: string) => { await fs.promises.mkdir(path.dirname(b), { recursive: true }); await fs.promises.copyFile(a, b); return true; });
  ipcMain.handle('app:resource', (_e, name: string) => path.join(RES, name));

  ipcMain.handle('out:open', async (_e, p: string) => {
    await fs.promises.mkdir(path.dirname(p), { recursive: true });
    const fd = fs.openSync(p, 'w');
    const id = exportSeq++;
    exportsOpen.set(id, fd);
    return id;
  });
  ipcMain.handle('out:write', (_e, id: number, position: number, data: Uint8Array) => {
    const fd = exportsOpen.get(id);
    if (fd == null) throw new Error('bad handle');
    const buf = Buffer.from(data.buffer, data.byteOffset, data.byteLength);
    let off = 0;
    while (off < buf.length) off += fs.writeSync(fd, buf, off, buf.length - off, position + off);
    return true;
  });
  ipcMain.handle('out:close', (_e, id: number) => { const fd = exportsOpen.get(id); exportsOpen.delete(id); if (fd != null) fs.closeSync(fd); return true; });

  const recentMeta = new Map<string, { mtime: number; aspect?: string; durationMs?: number }>();
  ipcMain.handle('project:recent', () => getSettings().recent.filter((r) => fs.existsSync(r.path)).map((r) => {
    // v1.4: aspect + duration for the Home filter and the duration chip (cached by file mtime)
    try {
      const st = fs.statSync(r.path); let m = recentMeta.get(r.path);
      if (!m || m.mtime !== st.mtimeMs) { const j = JSON.parse(fs.readFileSync(r.path, 'utf8')); m = { mtime: st.mtimeMs, aspect: j?.edit?.look?.aspect, durationMs: j?.durationMs }; recentMeta.set(r.path, m); }
      return { ...r, aspect: m.aspect, durationMs: m.durationMs };
    } catch { return r; }
  }));
  ipcMain.handle('project:addRecent', (_e, p: string, name: string) => { addRecent(p, name); return true; });
  ipcMain.handle('project:removeRecent', (_e, p: string) => { setSettings({ recent: getSettings().recent.filter((r) => r.path !== p) }); return true; });

  ipcMain.handle('dialog:openProject', async () => {
    const r = await dialog.showOpenDialog(mainWin!, { title: 'Open Cliqzen project', defaultPath: getSettings().saveFolder, filters: [{ name: 'Cliqzen project', extensions: ['cliqzen'] }], properties: ['openFile'] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('dialog:openImage', async () => {
    const r = await dialog.showOpenDialog(mainWin!, { title: 'Choose background image', filters: [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp'] }], properties: ['openFile'] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('dialog:openMedia', async (_e, kind: 'audio' | 'overlay' | 'image') => {
    const filters = kind === 'audio' ? [{ name: 'Audio', extensions: ['mp3', 'wav', 'ogg', 'm4a', 'aac', 'flac', 'webm', 'opus'] }]
      : kind === 'image' ? [{ name: 'Images', extensions: ['png', 'jpg', 'jpeg', 'webp', 'svg'] }]
      : [{ name: 'Video or image', extensions: ['mp4', 'webm', 'mov', 'mkv', 'png', 'jpg', 'jpeg', 'webp', 'gif'] }];
    const r = await dialog.showOpenDialog(mainWin!, { filters, properties: ['openFile'] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('dialog:saveText', async (_e, defaultName: string, ext: string, text: string) => {
    const r = SELFTEST ? { canceled: false, filePath: path.join(path.dirname(SELFTEST), defaultName) } : await dialog.showSaveDialog(mainWin!, { defaultPath: path.join(getSettings().saveFolder, defaultName), filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
    if (r.canceled || !r.filePath) return null;
    await fs.promises.writeFile(r.filePath, text, 'utf8');
    return r.filePath;
  });
  ipcMain.handle('dialog:openVideo', async () => {
    const r = await dialog.showOpenDialog(mainWin!, { title: 'Import video', filters: [{ name: 'Video', extensions: ['webm', 'mp4', 'mkv', 'mov'] }], properties: ['openFile'] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('dialog:chooseFolder', async () => {
    const r = await dialog.showOpenDialog(mainWin!, { title: 'Choose save folder', defaultPath: getSettings().saveFolder, properties: ['openDirectory', 'createDirectory'] });
    return r.canceled ? null : r.filePaths[0];
  });
  ipcMain.handle('dialog:saveExport', async (_e, defaultName: string, ext: string) => {
    if (SELFTEST) return path.join(path.dirname(SELFTEST), defaultName);
    const r = await dialog.showSaveDialog(mainWin!, { title: 'Export video', defaultPath: path.join(getSettings().saveFolder, defaultName), filters: [{ name: ext.toUpperCase(), extensions: [ext] }] });
    return r.canceled ? null : r.filePath;
  });
  ipcMain.handle('shell:showItem', (_e, p: string) => { shell.showItemInFolder(p); return true; });
  ipcMain.handle('shell:openPath', (_e, p: string) => shell.openPath(p));

  // ---------- v1.3: screenshots ----------
  const shotDir = () => path.join(getSettings().saveFolder, 'Screenshots');
  const saveShot = async (png: Buffer, kind: string) => {
    await fs.promises.mkdir(shotDir(), { recursive: true });
    const p = path.join(shotDir(), `Screenshot ${stamp()}${kind === 'scroll' ? ' (scrolling)' : ''}.png`);
    await fs.promises.writeFile(p, png);
    return p;
  };
  const loadHash = (w: BrowserWindow, hash: string) => { if (isDev && process.env.VITE_URL) w.loadURL(process.env.VITE_URL + '#' + hash); else w.loadFile(RENDERER, { hash }); };
  ipcMain.handle('shot:capture', async (e, mode: 'full' | 'window' | 'region' | 'scroll', o: { sourceId?: string; displayId?: string } = {}) => {
    const hide = !SELFTEST && mainWin && mainWin.isVisible();
    if (hide) { mainWin!.hide(); await new Promise((r) => setTimeout(r, 320)); }
    try {
      if (mode === 'window') {
        const img = await captureWindow(o.sourceId!);
        const sz = img.getSize();
        return { path: await saveShot(img.toPNG(), 'window'), width: sz.width, height: sz.height };
      }
      const { img, display } = await captureDisplay(o.displayId);
      if (mode === 'full') { const sz = img.getSize(); return { path: await saveShot(img.toPNG(), 'full'), width: sz.width, height: sz.height }; }
      const r = await pickRegion(display, img, loadHash, path.join(__dirname, 'preload.js'), mode === 'scroll' ? 'scroll' : 'region');
      if (!r) return null;
      if (mode === 'region') { const c = cropDip(img, display, r); const sz = c.getSize(); return { path: await saveShot(c.toPNG(), 'region'), width: sz.width, height: sz.height }; }
      const res = await scrollingCapture(display, r, (n) => e.sender.send('task:progress', { task: 'shot', label: 'Scrolling', pct: n }));
      return { path: await saveShot(res.png, 'scroll'), width: res.width, height: res.height };
    } finally { if (hide) { mainWin!.show(); mainWin!.focus(); } }
  });
  ipcMain.handle('shot:copy', (_e, png: ArrayBuffer) => { require('electron').clipboard.writeImage(nativeImage.createFromBuffer(Buffer.from(png))); return true; });
  ipcMain.handle('shot:region', async (_e, dataUrl: string, mode: 'region' | 'scroll') => {
    // self-test helper: open the region picker over a given image and auto-close
    const img = nativeImage.createFromDataURL(dataUrl);
    const d = screen.getPrimaryDisplay();
    return pickRegion(d, img, loadHash, path.join(__dirname, 'preload.js'), mode);
  });

  // ---------- v1.3: Android phone via scrcpy ----------
  ipcMain.handle('phone:status', async () => {
    const av = scrcpyAvailable(RES);
    let devices: any[] = [], error: string | null = null;
    try { devices = await listPhones(RES); } catch (err: any) { error = String(err?.message || err); }
    return { ...av, devices, error, running: phoneRunning() };
  });
  ipcMain.handle('phone:start', async (e, o: { serial?: string; maxSize?: number; audio?: boolean; showTouches?: boolean }) => {
    const folder = path.join(getSettings().saveFolder, `Phone ${stamp()}`);
    await fs.promises.mkdir(folder, { recursive: true });
    const file = path.join(folder, 'screen.mkv');
    const info = startPhone(RES, file, o, (code, log) => e.sender.send('phone:exit', { code, log, folder }));
    return { folder, file, ...info };
  });
  ipcMain.handle('phone:stop', async () => { const r = await stopPhone(); return r ? { ...r, folder: path.dirname(r.file) } : null; });

  // ---------- v1.3: share links (Cloudflare) ----------
  ipcMain.handle('share:status', () => shareStatus());
  ipcMain.handle('share:setup', (e) => setupShare(progressTo(e, 'share')));
  ipcMain.handle('share:ping', () => pingShare());
  ipcMain.handle('share:upload', (e, file: string, title: string, password?: string) => shareVideo(file, title, password, (p) => e.sender.send('task:progress', { task: 'share', label: 'Uploading', pct: p })));
  ipcMain.handle('share:stats', (_e, id: string) => shareStats(id));

  // ---------- v1.3: Google Fonts ----------
  ipcMain.handle('fonts:search', (_e, q: string, subset?: string) => searchFonts(q, subset));
  ipcMain.handle('fonts:download', (_e, family: string) => downloadFont(family));
  ipcMain.handle('fonts:installed', () => installedFonts());

  // ---------- v1.3: guide PDF (print the generated HTML) ----------
  ipcMain.handle('guide:pdf', async (_e, htmlPath: string, outPath: string) => {
    const w = new BrowserWindow({ show: false, webPreferences: { sandbox: true, offscreen: false } });
    try {
      await w.loadFile(htmlPath);
      await new Promise((r) => setTimeout(r, 400));
      const pdf = await w.webContents.printToPDF({ printBackground: true, pageSize: 'A4', margins: { top: 0.5, bottom: 0.5, left: 0.5, right: 0.5 } as any });
      await fs.promises.writeFile(outPath, pdf);
      return outPath;
    } finally { w.destroy(); }
  });
  ipcMain.handle('fs:mkdir', async (_e, p: string) => { await fs.promises.mkdir(p, { recursive: true }); return true; });
  ipcMain.handle('fs:list', async (_e, p: string) => { try { return await fs.promises.readdir(p); } catch { return []; } });
  ipcMain.handle('fs:rmdir', async (_e, p: string) => { await fs.promises.rm(p, { recursive: true, force: true }); return true; });

  // self-test helpers (used by the headless verification run only)
  ipcMain.handle('selftest:screenshot', async (_e, name: string) => {
    if (!mainWin || !SELFTEST) return null;
    const img = await mainWin.webContents.capturePage();
    const out = path.join(path.dirname(SELFTEST), name);
    await fs.promises.writeFile(out, img.toPNG());
    return out;
  });
  ipcMain.handle('selftest:screenshotWin', async (_e, which: string, name: string) => {
    const w = which === 'prompter' ? prompterWin : which === 'draw' ? drawWin : which === 'hud' ? hudWin : which === 'cam' ? camWin : which === 'region' ? regionWin : which === 'bar' ? barWin : null;
    if (!w || !SELFTEST) return null;
    const img = await w.webContents.capturePage();
    const out = path.join(path.dirname(SELFTEST), name);
    await fs.promises.writeFile(out, img.toPNG());
    return out;
  });
  ipcMain.handle('selftest:resize', (_e, w: number, h: number) => { if (SELFTEST && mainWin) { mainWin.setMinimumSize(640, 480); mainWin.setSize(w, h); } return true; });
  ipcMain.handle('selftest:log', (_e, msg: string) => { console.log('[selftest]', msg); return true; });
  ipcMain.handle('selftest:renderHtml', async (_e, htmlPath: string, name: string, w = 1100, h = 1400) => {
    if (!SELFTEST) return null;
    const win = new BrowserWindow({ show: false, width: w, height: h, webPreferences: { sandbox: true } });
    try { await win.loadFile(htmlPath); await new Promise((r) => setTimeout(r, 700)); const img = await win.webContents.capturePage(); const out = path.join(path.dirname(SELFTEST), name); await fs.promises.writeFile(out, img.toPNG()); return out; }
    finally { win.destroy(); }
  });
  ipcMain.handle('selftest:done', (_e, result: unknown) => {
    fs.writeFileSync(path.join(path.dirname(SELFTEST), 'selftest-result.json'), JSON.stringify(result, null, 2));
    setTimeout(() => app.exit(0), 300);
    return true;
  });
}

function setupCapture() {
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => {
    cb(['media', 'display-capture', 'mediaKeySystem', 'clipboard-sanitized-write', 'fullscreen'].includes(permission));
  });
  session.defaultSession.setPermissionCheckHandler(() => true);
  session.defaultSession.setDisplayMediaRequestHandler(async (_req, callback) => {
    try {
      const sel = pendingCapture;
      const sources = await desktopCapturer.getSources({ types: ['screen', 'window'], thumbnailSize: { width: 0, height: 0 } });
      const src = sources.find((s) => s.id === sel?.sourceId) ?? sources.find((s) => s.id.startsWith('screen'));
      if (!src) { callback({}); return; }
      const wantAudio = !!sel?.systemAudio && process.platform === 'win32';
      callback(wantAudio ? { video: src, audio: 'loopback' } : { video: src });
    } catch (e) {
      console.error('[cliqzen] display media handler failed', e);
      callback({});
    }
  });
}

app.on('second-instance', () => { if (mainWin) { if (mainWin.isMinimized()) mainWin.restore(); mainWin.show(); mainWin.focus(); } });

app.whenReady().then(() => {
  nativeTheme.themeSource = getSettings().theme;
  // headless self-test in a sandbox: honour the environment's HTTPS proxy for net.fetch (Google Fonts)
  const envProxy = process.env.HTTPS_PROXY || process.env.https_proxy;
  if (SELFTEST && envProxy) session.defaultSession.setProxy({ proxyRules: envProxy.replace(/^https?:\/\//, '') }).catch(() => {});
  registerMediaProtocol();
  setupCapture();
  setupIpc();
  if (!SELFTEST) createTray();
  createMainWindow();
  setTinyRes(RES);
  if (!SELFTEST) { registerHotkeys(); if (getSettings().floatingBar !== false) createBar(true); }
  // v1.5 in-built updater: quiet check shortly after launch; renderer shows a banner only if newer.
  if (!SELFTEST && getSettings().autoUpdate !== false) {
    setTimeout(() => {
      checkForUpdate()
        .then((info) => { if (info.updateAvailable) mainWin?.webContents.send('update:available', info); })
        .catch(() => { /* offline etc: stay quiet, manual check in Settings reports errors */ });
    }, 8000);
  }
});

let quitting = false;
app.on('before-quit', (e) => {
  if (!SELFTEST && !quitConfirmed && (isRecording || recording)) { e.preventDefault(); void confirmQuitWhileRecording(); return; }
  quitting = true;
});
app.on('will-quit', () => { globalShortcut.unregisterAll(); tinyShutdown(); });
app.on('window-all-closed', () => app.quit());
