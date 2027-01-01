// Window rectangle tracking for window recordings (Windows). A small PowerShell helper (C# via Add-Type, no native
// build) prints the captured window's extended frame bounds in physical pixels a few times a second.
import { spawn, type ChildProcess } from 'node:child_process';

const SCRIPT = String.raw`
$ErrorActionPreference = 'Stop'
Add-Type @"
using System; using System.Runtime.InteropServices;
public static class CzWin {
  [StructLayout(LayoutKind.Sequential)] public struct RECT { public int L, T, R, B; }
  [DllImport("user32.dll")] public static extern bool GetWindowRect(IntPtr h, out RECT r);
  [DllImport("user32.dll")] public static extern bool IsWindow(IntPtr h);
  [DllImport("user32.dll")] public static extern bool IsIconic(IntPtr h);
  [DllImport("user32.dll")] public static extern IntPtr SetThreadDpiAwarenessContext(IntPtr c);
  [DllImport("dwmapi.dll")] public static extern int DwmGetWindowAttribute(IntPtr h, int a, out RECT r, int s);
  public static string Rect(long hwnd) {
    var h = new IntPtr(hwnd); RECT r;
    if (!IsWindow(h)) return "gone";
    if (IsIconic(h)) return "min";
    if (DwmGetWindowAttribute(h, 9, out r, Marshal.SizeOf(typeof(RECT))) != 0) GetWindowRect(h, out r);
    return r.L + "," + r.T + "," + (r.R - r.L) + "," + (r.B - r.T);
  }
}
"@
[CzWin]::SetThreadDpiAwarenessContext([IntPtr](-4)) | Out-Null
$h = [long]$args[0]
while ($true) { [Console]::Out.WriteLine([CzWin]::Rect($h)); [Console]::Out.Flush(); Start-Sleep -Milliseconds 250 }
`;

export interface Rect { x: number; y: number; w: number; h: number }

/** Starts tracking; onRect gets every change. Returns a stop function. Windows only (no-op elsewhere). */
export function trackWindowRect(hwnd: string, onRect: (r: Rect | null, state: 'ok' | 'gone' | 'min') => void): () => void {
  if (process.platform !== 'win32') return () => {};
  let child: ChildProcess | null = null;
  try {
    child = spawn('powershell.exe', ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', SCRIPT.replace('$args[0]', hwnd)], { windowsHide: true });
  } catch { return () => {}; }
  let buf = '', last = '';
  child.stdout?.on('data', (d: Buffer) => {
    buf += d.toString();
    let i;
    while ((i = buf.indexOf('\n')) >= 0) {
      const line = buf.slice(0, i).trim(); buf = buf.slice(i + 1);
      if (!line || line === last) continue;
      last = line;
      if (line === 'gone' || line === 'min') { onRect(null, line); continue; }
      const [x, y, w, h] = line.split(',').map(Number);
      if ([x, y, w, h].every(Number.isFinite) && w > 0 && h > 0) onRect({ x, y, w, h }, 'ok');
    }
  });
  child.on('error', () => {});
  return () => { try { child?.kill(); } catch { /* */ } };
}

/** One-shot rect (used by the screenshot tool for window captures). */
export function windowRectOnce(hwnd: string, timeoutMs = 4000): Promise<Rect | null> {
  return new Promise((resolve) => {
    let done = false;
    const stop = trackWindowRect(hwnd, (r) => { if (!done) { done = true; stop(); resolve(r); } });
    setTimeout(() => { if (!done) { done = true; stop(); resolve(null); } }, timeoutMs);
  });
}
