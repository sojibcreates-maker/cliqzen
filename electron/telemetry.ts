import { screen } from 'electron';
import type { ClickEvent, CursorSample, KeyEvent, Telemetry } from '../src/core/types';
import { mapToWindow, rectAt, type WinRect } from '../src/core/winmap';
import { trackWindowRect } from './winrect';

type Bounds = { x: number; y: number; width: number; height: number; scaleFactor: number };

let hook: any = null;
let hookTried = false;
function getHook() {
  if (hookTried) return hook;
  hookTried = true;
  if (process.env.CLIQZEN_NO_HOOK) return null;
  try {
    // eslint-disable-next-line @typescript-eslint/no-var-requires
    hook = require('uiohook-napi').uIOhook;
  } catch (e) { console.warn('[cliqzen] uiohook-napi unavailable, clicks will not be captured', e); hook = null; }
  return hook;
}

let keyNames: Map<number, string> | null = null;
/** uiohook keycode -> readable name ("A", "Enter", "Ctrl"…) for the keystroke overlay. */
export function keyName(code: number): string {
  if (!keyNames) {
    keyNames = new Map();
    try {
      const K = require('uiohook-napi').UiohookKey as Record<string, number>;
      for (const [name, c] of Object.entries(K)) if (!keyNames.has(c)) keyNames.set(c, name);
    } catch { /* hook unavailable */ }
  }
  const n = keyNames.get(code) ?? `Key${code}`;
  const pretty: Record<string, string> = { Ctrl: 'Ctrl', CtrlRight: 'Ctrl', Alt: 'Alt', AltRight: 'Alt', Shift: 'Shift', ShiftRight: 'Shift', Meta: 'Win', MetaRight: 'Win', Escape: 'Esc', ArrowLeft: '←', ArrowRight: '→', ArrowUp: '↑', ArrowDown: '↓', PageUp: 'PgUp', PageDown: 'PgDn', Semicolon: ';', Equal: '=', Comma: ',', Minus: '-', Period: '.', Slash: '/', Backquote: '`', BracketLeft: '[', Backslash: '\\', BracketRight: ']', Quote: "'" };
  return pretty[n] ?? n.replace(/^Numpad/, 'Num ');
}

/** Records cursor positions (~60 Hz) and global mouse clicks during a recording. */
export class TelemetryRecorder {
  private keyEvents: KeyEvent[] = [];
  private winRects: WinRect[] = [];
  private stopRect: (() => void) | null = null;
  /** v1.3: record key names for the keystroke overlay (opt-in). */
  recordKeyNames = false;
  /** v1.3: window capture — HWND of the captured window, tracked for cursor mapping. */
  hwnd: string | null = null;
  private samples: CursorSample[] = [];
  private clicks: ClickEvent[] = [];
  private markers: number[] = [];
  private mistakes: number[] = [];
  private keys: number[] = [];
  private onKey = (e?: any) => {
    if (!this.running || this.pausedAt) return;
    const t = this.now();
    if (this.recordKeys) this.keys.push(t);
    if (this.recordKeyNames && e && typeof e.keycode === 'number') this.keyEvents.push({ t, key: keyName(e.keycode), ctrl: !!e.ctrlKey, alt: !!e.altKey, shift: !!e.shiftKey, meta: !!e.metaKey });
  };
  private timer: NodeJS.Timeout | null = null;
  private startEpoch = 0;
  private pausedAt = 0;
  private pausedTotal = 0;
  private running = false;
  private onDown = (e: any) => this.handleDown(e);

  constructor(private bounds: Bounds | null, private cursorMapped: boolean, private recordKeys = true) {}
  get mapped() { return this.cursorMapped; }

  start(startEpoch: number) {
    this.startEpoch = startEpoch;
    this.running = true;
    if (this.hwnd) {
      // window recording: follow the window's rect so the cursor can be mapped into it (auto-zoom for windows)
      this.stopRect = trackWindowRect(this.hwnd, (r) => { if (r) { this.winRects.push({ t: this.now(), ...r }); this.cursorMapped = true; } });
    }
    this.timer = setInterval(() => this.sample(), 16);
    const h = getHook();
    if (h) {
      try { h.on('mousedown', this.onDown); h.on('keydown', this.onKey); h.start(); } catch (e) { console.warn('[cliqzen] uiohook start failed', e); }
    }
  }

  private now() {
    const t = (this.pausedAt || Date.now()) - this.startEpoch - this.pausedTotal;
    return Math.max(0, t);
  }

  private norm(p: { x: number; y: number }) {
    if (this.hwnd) {
      const r = rectAt(this.winRects, this.now());
      if (!r) return { x: 0.5, y: 0.5 };
      // DIP -> physical (window rects are physical pixels, per-monitor DPI aware)
      const phys = process.platform === 'win32' ? screen.dipToScreenPoint(p) : p;
      const m = mapToWindow(phys, r);
      return { x: m.x, y: m.y };
    }
    const b = this.bounds;
    if (!b) return { x: 0.5, y: 0.5 };
    return { x: (p.x - b.x) / b.width, y: (p.y - b.y) / b.height };
  }

  private sample() {
    if (!this.running || this.pausedAt) return;
    const p = this.norm(screen.getCursorScreenPoint());
    const t = this.now();
    const last = this.samples[this.samples.length - 1];
    if (last && last.x === p.x && last.y === p.y && t - last.t < 250) return; // compress idle
    this.samples.push({ t, x: round(p.x), y: round(p.y) });
  }

  private handleDown(e: any) {
    if (!this.running || this.pausedAt) return;
    // Use Electron's DIP cursor point (avoids DPI-scaling mismatches of raw hook coords).
    const p = this.norm(screen.getCursorScreenPoint());
    const button = e?.button === 2 ? 'right' : e?.button === 3 ? 'middle' : 'left';
    this.clicks.push({ t: this.now(), x: round(p.x), y: round(p.y), button });
  }

  mark() { if (this.running) this.markers.push(this.now()); }
  /** v1.6 mistake / retake mark. While paused it lands on the pause point (now() is frozen),
   *  so pausing right after a flub still marks the end of the bad take. */
  mistake(): boolean {
    if (!this.running) return false;
    const t = this.now();
    if (this.mistakes.length && t - this.mistakes[this.mistakes.length - 1] <= 250) return true; // hotkey bounce
    this.mistakes.push(t);
    return true;
  }
  pause() { if (!this.pausedAt) this.pausedAt = Date.now(); }
  resume() { if (this.pausedAt) { this.pausedTotal += Date.now() - this.pausedAt; this.pausedAt = 0; } }

  /** Snapshot for crash recovery (written to disk periodically while recording). */
  partial(cursorHidden: boolean): Telemetry {
    return { version: 1, bounds: this.bounds, samples: this.samples, clicks: this.clicks, markers: this.markers, mistakes: this.mistakes, keys: this.keys, keyEvents: this.keyEvents, windowRects: this.winRects, cursorHidden, cursorMapped: this.cursorMapped, durationMs: this.now() };
  }

  stop(cursorHidden: boolean): Telemetry {
    const durationMs = this.now();
    this.running = false;
    if (this.timer) clearInterval(this.timer);
    const h = getHook();
    if (h) { try { h.removeListener?.('mousedown', this.onDown); h.removeListener?.('keydown', this.onKey); h.stop(); } catch { /* ignore */ } }
    this.stopRect?.(); this.stopRect = null;
    return {
      version: 1, bounds: this.bounds, samples: this.samples, clicks: this.clicks, markers: this.markers, mistakes: this.mistakes.length ? this.mistakes : undefined, keys: this.keys,
      keyEvents: this.keyEvents.length ? this.keyEvents : undefined, windowRects: this.winRects.length ? this.winRects : undefined,
      cursorHidden, cursorMapped: this.cursorMapped, durationMs,
    };
  }
}

const round = (v: number) => Math.round(v * 10000) / 10000;
