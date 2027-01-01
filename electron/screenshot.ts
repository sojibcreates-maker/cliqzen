// Screenshot tool (main process): full screen / window / region capture and scrolling capture (auto-scroll + stitch).
import { desktopCapturer, screen, nativeImage, BrowserWindow, ipcMain, type NativeImage } from 'electron';
import { spawn, type ChildProcess } from 'node:child_process';
import { rowSignatures, findScrollOffset, stitchPlan } from '../src/core/stitch';

export interface ShotResult { png: Buffer; width: number; height: number; kind: string }
/** The open region picker (self-test screenshots it). */
export let regionWin: BrowserWindow | null = null;

/** Full-resolution image of a display (physical pixels). */
export async function captureDisplay(displayId?: string): Promise<{ img: NativeImage; display: Electron.Display }> {
  const displays = screen.getAllDisplays();
  const d = displays.find((x) => String(x.id) === displayId) ?? screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
  const size = { width: Math.round(d.size.width * d.scaleFactor), height: Math.round(d.size.height * d.scaleFactor) };
  const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: size });
  const src = sources.find((s) => s.display_id === String(d.id)) ?? sources[displays.indexOf(d)] ?? sources[0];
  if (!src) throw new Error('No screen to capture');
  return { img: src.thumbnail, display: d };
}

/** A window's image (desktopCapturer keeps its aspect inside the requested box). */
export async function captureWindow(sourceId: string): Promise<NativeImage> {
  const sources = await desktopCapturer.getSources({ types: ['window'], thumbnailSize: { width: 3840, height: 2400 } });
  const src = sources.find((s) => s.id === sourceId);
  if (!src || src.thumbnail.isEmpty()) throw new Error('That window could not be captured (minimised?)');
  return src.thumbnail;
}

/** Fullscreen overlay showing the frozen screen; resolves with the dragged rect in DIPs relative to the display (or null). */
export function pickRegion(display: Electron.Display, img: NativeImage, loadHash: (w: BrowserWindow, hash: string) => void, preloadPath: string, mode: 'region' | 'scroll' = 'region'): Promise<{ x: number; y: number; w: number; h: number } | null> {
  return new Promise((resolve) => {
    const b = display.bounds;
    const w = new BrowserWindow({
      x: b.x, y: b.y, width: b.width, height: b.height, frame: false, transparent: false, alwaysOnTop: true, skipTaskbar: true,
      resizable: false, movable: false, fullscreenable: false, hasShadow: false, show: false, backgroundColor: '#000000',
      webPreferences: { preload: preloadPath, contextIsolation: true, sandbox: false },
    });
    w.setAlwaysOnTop(true, 'screen-saver');
    regionWin = w;
    let done = false;
    const finish = (r: any) => { if (done) return; done = true; regionWin = null; ipcMain.removeHandler('region:done'); ipcMain.removeHandler('region:image'); try { w.destroy(); } catch { /* */ } resolve(r); };
    ipcMain.handle('region:image', () => ({ dataUrl: img.toDataURL(), mode }));
    ipcMain.handle('region:done', (_e, r) => { finish(r && r.w > 3 && r.h > 3 ? r : null); return true; });
    w.on('closed', () => finish(null));
    w.once('ready-to-show', () => { w.show(); w.focus(); });
    loadHash(w, 'region');
  });
}

export function cropDip(img: NativeImage, display: Electron.Display, r: { x: number; y: number; w: number; h: number }) {
  const sz = img.getSize();
  const sx = sz.width / display.bounds.width, sy = sz.height / display.bounds.height;
  return img.crop({ x: Math.round(r.x * sx), y: Math.round(r.y * sy), width: Math.max(1, Math.round(r.w * sx)), height: Math.max(1, Math.round(r.h * sy)) });
}

// ---------- scrolling capture ----------
let scroller: ChildProcess | null = null;
const SCROLL_PS = String.raw`
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class CzMouse {
  [DllImport("user32.dll")] public static extern bool SetCursorPos(int x, int y);
  [DllImport("user32.dll")] public static extern void mouse_event(uint f, uint dx, uint dy, int data, UIntPtr extra);
  [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
}
"@
[CzMouse]::SetThreadDpiAwarenessContext([IntPtr](-4)) | Out-Null
while ($true) { $l = [Console]::In.ReadLine(); if ($l -eq $null) { break }; $p = $l.Split(' '); [CzMouse]::SetCursorPos([int]$p[0], [int]$p[1]) | Out-Null; [CzMouse]::mouse_event(0x0800, 0, 0, [int]$p[2], [UIntPtr]::Zero); [Console]::Out.WriteLine('ok'); [Console]::Out.Flush() }
`;
function scrollAt(x: number, y: number, delta: number): Promise<void> {
  if (process.platform !== 'win32') return Promise.reject(new Error('Scrolling capture needs Windows.'));
  if (!scroller) {
    scroller = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', SCROLL_PS], { windowsHide: true });
    scroller.on('exit', () => { scroller = null; });
  }
  return new Promise((resolve) => {
    const onData = () => { scroller?.stdout?.off('data', onData); resolve(); };
    scroller!.stdout?.on('data', onData);
    scroller!.stdin?.write(`${Math.round(x)} ${Math.round(y)} ${delta}\n`);
    setTimeout(onData, 1500);
  });
}

/**
 * Scrolling screenshot of a region: capture, scroll the content under the region with synthetic wheel events,
 * capture again, find how far it moved and stitch. Stops when the page stops moving or after maxShots.
 */
export async function scrollingCapture(display: Electron.Display, r: { x: number; y: number; w: number; h: number }, progress: (n: number) => void, maxShots = 24): Promise<ShotResult> {
  const phys = screen.dipToScreenPoint ? screen.dipToScreenPoint({ x: display.bounds.x + r.x + r.w / 2, y: display.bounds.y + r.y + r.h / 2 }) : { x: r.x + r.w / 2, y: r.y + r.h / 2 };
  const shots: NativeImage[] = [];
  const first = cropDip((await captureDisplay(String(display.id))).img, display, r);
  shots.push(first);
  const { width: W, height: H } = first.getSize();
  const offsets: number[] = [];
  let prevSig = rowSignatures(new Uint8ClampedArray(toRGBA(first.toBitmap())), W, H);
  let still = 0;
  for (let i = 1; i < maxShots; i++) {
    await scrollAt(phys.x, phys.y, -360); // three notches down
    await new Promise((res) => setTimeout(res, 420));
    const img = cropDip((await captureDisplay(String(display.id))).img, display, r);
    const sig = rowSignatures(new Uint8ClampedArray(toRGBA(img.toBitmap())), W, H);
    const { offset } = findScrollOffset(prevSig, sig, H, 8, 0, 0, Math.min(60, Math.floor(H / 4)));
    progress(i);
    if (offset < 2) { if (++still >= 2) break; continue; }
    still = 0;
    shots.push(img); offsets.push(offset); prevSig = sig;
  }
  scroller?.stdin?.end();
  const plan = stitchPlan(H, offsets);
  const out = Buffer.alloc(W * plan.height * 4);
  for (const part of plan.parts) {
    const bmp = shots[part.index].toBitmap(); // BGRA on Windows
    for (let y = 0; y < part.height; y++) bmp.copy(out, (part.dstY + y) * W * 4, (part.srcY + y) * W * 4, (part.srcY + y + 1) * W * 4);
  }
  const img = nativeImage.createFromBitmap(out, { width: W, height: plan.height });
  return { png: img.toPNG(), width: W, height: plan.height, kind: 'scroll' };
}
/** BGRA -> RGBA copy (signatures only need luminance, but keep channels right). */
function toRGBA(b: Buffer) { const o = Buffer.from(b); for (let i = 0; i < o.length; i += 4) { const t = o[i]; o[i] = o[i + 2]; o[i + 2] = t; } return o; }
