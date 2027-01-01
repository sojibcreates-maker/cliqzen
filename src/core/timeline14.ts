// v1.4 timeline helpers: magnet snapping, ripple delete, track states (lock / hide / mute), markers, multi-select.
import type { EditState, Marker, TrackId } from './types';
import { removeSrcRanges } from './timeline';
import { newId } from './zoom';

/** Snap t to the nearest target within `threshold` ms; returns t unchanged when none is close. */
export function snapTime(t: number, targets: number[], threshold: number) {
  let best = t, bd = threshold + 1e-9;
  for (const x of targets) { const d = Math.abs(x - t); if (d <= bd) { bd = d; best = x; } }
  return best;
}
/** Snap targets: item edges (source ms), markers, chapters and the playhead. */
export function snapTargets(e: EditState, playheadSrc?: number, excludeId?: string) {
  const out: number[] = [];
  const add = (xs: Array<{ id: string; start: number; end: number }> | undefined) => { for (const a of xs ?? []) if (a.id !== excludeId) out.push(a.start, a.end); };
  add(e.zooms); add(e.annotations); add(e.templates); add(e.spotlights); add(e.cursorRanges); add(e.captions); add(e.fx); add(e.camLayouts);
  for (const s of e.segments) out.push(s.srcStart, s.srcEnd);
  for (const m of e.markers ?? []) out.push(m.t);
  for (const c of e.chapters ?? []) out.push(c.at);
  if (playheadSrc != null) out.push(playheadSrc);
  return out;
}
type Timed = { id: string; start: number; end: number };
const LISTS = ['zooms', 'annotations', 'templates', 'spotlights', 'cursorRanges', 'captions', 'fx', 'camLayouts'] as const;
/** Ripple delete: remove the footage under [start,end) (so later content moves up) and every item inside it. */
export function rippleDelete(e: EditState, start: number, end: number): EditState {
  if (end <= start) return e;
  const out: any = { ...e, segments: removeSrcRanges(e.segments, [{ start, end }]) };
  for (const k of LISTS) { const l = (e as any)[k] as Timed[] | undefined; if (l) out[k] = l.filter((a) => !(a.start >= start - 1 && a.end <= end + 1)); }
  out.chapters = (e.chapters ?? []).filter((c) => c.at < start || c.at >= end);
  out.markers = (e.markers ?? []).filter((m) => m.t < start || m.t >= end);
  return out as EditState;
}
/** Delete several selected items at once (multi-select). */
export function deleteMany(e: EditState, sel: Array<{ type: string; id: string }>): EditState {
  const ids = new Set(sel.map((s) => s.id));
  const out: any = { ...e };
  for (const k of [...LISTS, 'overlays', 'voiceovers', 'transitions'] as const) { const l = (e as any)[k]; if (l) out[k] = l.filter((a: { id: string }) => !ids.has(a.id)); }
  out.chapters = (e.chapters ?? []).filter((c) => !ids.has(c.id));
  out.markers = (e.markers ?? []).filter((m) => !ids.has(m.id));
  return out as EditState;
}
/** The edit as it should render: hidden tracks drop their items, muted tracks go silent. */
export function applyTracks(e: EditState): EditState {
  const t = e.tracks; if (!t) return e;
  const hid = (k: TrackId) => !!t[k]?.hidden, mut = (k: TrackId) => !!t[k]?.muted;
  let o: EditState = e;
  if (hid('zoom')) o = { ...o, zooms: [] };
  if (hid('note')) o = { ...o, annotations: [] };
  if (hid('fx')) o = { ...o, spotlights: [], cursorRanges: [], fx: [] };
  if (hid('tpl')) o = { ...o, templates: [] };
  if (hid('cam')) o = { ...o, webcam: { ...o.webcam, show: false }, camLayouts: [] };
  if (hid('media')) o = { ...o, overlays: [] };
  if (hid('cap') && o.captionStyle) o = { ...o, captionStyle: { ...o.captionStyle, show: false } };
  if (mut('media')) o = { ...o, voiceovers: (o.voiceovers ?? []).map((v) => ({ ...v, volume: 0 })), music: o.music ? { ...o.music, volume: 0 } : o.music };
  if (mut('aud') || mut('clip')) o = { ...o, audio: { ...o.audio, micMuted: true, systemMuted: true } };
  return o;
}
export const isLocked = (e: EditState, k: TrackId) => !!e.tracks?.[k]?.locked;
export function toggleTrack(e: EditState, k: TrackId, key: 'locked' | 'hidden' | 'muted'): EditState {
  const cur = e.tracks?.[k] ?? {};
  return { ...e, tracks: { ...(e.tracks ?? {}), [k]: { ...cur, [key]: !cur[key] } } };
}
export const MARKER_COLORS = ['#ff8a3d', '#5b4bd6', '#16a36a', '#e5484d', '#0ea5e9'];
export function addMarker(e: EditState, t: number, label?: string): { edit: EditState; marker: Marker } {
  const n = (e.markers?.length ?? 0);
  const marker: Marker = { id: newId('mk'), t: Math.round(t), label: label ?? `Marker ${n + 1}`, color: MARKER_COLORS[n % MARKER_COLORS.length] };
  return { edit: { ...e, markers: [...(e.markers ?? []), marker].sort((a, b) => a.t - b.t) }, marker };
}
/** Next / previous marker from t. */
export function nextMarker(e: EditState, t: number, dir: 1 | -1) {
  const ms = (e.markers ?? []).map((m) => m.t).sort((a, b) => a - b);
  return dir > 0 ? ms.find((m) => m > t + 1) ?? null : [...ms].reverse().find((m) => m < t - 1) ?? null;
}
/** Shift-click multi-select toggling. */
export function toggleInSelection<T extends { type: string; id: string }>(list: T[], s: T): T[] {
  return list.some((x) => x.id === s.id) ? list.filter((x) => x.id !== s.id) : [...list, s];
}
