import { memo, useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import type { EditState, Annotation, ZoomRegion } from '../../core/types';
import { outputDuration, segmentOutStarts, segOutLen, srcRangeToOut, outToSrc, srcToOut, resizeSegment } from '../../core/timeline';
import { normalizeRegion, newId } from '../../core/zoom';
import { fmtTime } from '../api';
import { useT } from '../i18n';
import { Icon } from '../icons';
import { useL } from '../L';
import { templateById, makeTemplateItem } from '../../core/templates';
import type { Transition, TransitionKind, TrackId } from '../../core/types';
import { snapTime, snapTargets, toggleTrack } from '../../core/timeline14';
import { fxDef } from '../../core/fx14';

export type Sel = { type: 'segment' | 'zoom' | 'annotation' | 'overlay' | 'voice' | 'caption' | 'chapter' | 'spot' | 'crange' | 'tpl' | 'camlayout' | 'transition' | 'fx' | 'marker'; id: string } | null;
export interface TimelineActions { splitAt: (outMs: number) => void; del: (s: NonNullable<Sel>) => void; ripple: (s: NonNullable<Sel>) => void; addMarker: (src: number) => void; seekOut: (outMs: number) => void }

interface Props {
  edit: EditState;
  durationMs: number; // source duration
  sel: Sel;
  onSelect: (s: Sel) => void;
  onSeek: (outMs: number) => void;
  onChange: (next: EditState, key?: string) => void;
  playheadRef: RefObject<HTMLDivElement>;
  pxPerSecRef: RefObject<number>;
  thumbUrl?: string;
  screenName?: string;
  wave?: { hopMs: number; rms: Float32Array } | null;
  hasWebcam?: boolean;
  /** v1.4 */ snap?: boolean; setSnap?: (v: boolean) => void; multi?: Array<{ type: string; id: string }>; onMulti?: (s: { type: NonNullable<Sel>['type']; id: string }) => void; actions?: TimelineActions; onShortcuts?: () => void;
}

const LABEL_W = 12;
const RULER_H = 38;
const BASE_H = { clip: 48, zoom: 30, note: 32, fx: 24, tpl: 24, cam: 24, media: 32, cap: 28, aud: 36 };
type LaneKey = keyof typeof BASE_H;
const GAP = 6;
/** Lane geometry; the notes lane grows when overlapping notes need extra rows. */
function layout(noteRows: number) {
  const H = { ...BASE_H, note: noteRows > 1 ? noteRows * 18 : BASE_H.note };
  let y = RULER_H + GAP; const L = {} as Record<LaneKey, number>;
  for (const k of Object.keys(H) as LaneKey[]) { L[k] = y; y += H[k] + GAP; }
  return { H, LANES: L, CONTENT_H: L.aud + H.aud + 8 };
}

function TimelineImpl({ edit, durationMs, sel, onSelect, onSeek, onChange, playheadRef, pxPerSecRef, thumbUrl, screenName, wave, hasWebcam, snap, setSnap, multi, onMulti, actions, onShortcuts }: Props) {
  const mset = new Set((multi ?? []).map((m) => m.id));
  const [, setWinH] = useState(0);
  useEffect(() => { const f = () => setWinH(innerHeight); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, []);
  const [menu, setMenu] = useState<{ x: number; y: number; out: number; item: { type: NonNullable<Sel>['type']; id: string } | null } | null>(null);
  useEffect(() => { if (!menu) return; const close = () => setMenu(null); window.addEventListener('pointerdown', close); window.addEventListener('blur', close); return () => { window.removeEventListener('pointerdown', close); window.removeEventListener('blur', close); }; }, [menu]);
  const L = useL();
  const t = useT();
  // greedy row packing so overlapping notes stay visible
  const noteRows: number[] = []; const noteRowOf = new Map<string, number>();
  [...edit.annotations].sort((p, q) => p.start - q.start).forEach((a) => {
    let r = noteRows.findIndex((end) => end <= a.start);
    if (r < 0) { r = noteRows.length; noteRows.push(0); }
    noteRows[r] = a.end; noteRowOf.set(a.id, r);
  });
  const nNote = Math.max(1, Math.min(5, noteRows.length));
  const { H, LANES, CONTENT_H } = layout(nNote);
  const scrollRef = useRef<HTMLDivElement>(null);
  const [pps, setPps] = useState(60);
  const [fitted, setFitted] = useState(false);
  const total = outputDuration(edit.segments);
  const starts = segmentOutStarts(edit.segments);
  const x = (outMs: number) => LABEL_W + (outMs / 1000) * pps;
  const toOut = (clientX: number) => {
    const el = scrollRef.current!;
    const r = el.getBoundingClientRect();
    return Math.max(0, Math.min(total, ((clientX - r.left + el.scrollLeft - LABEL_W) / pps) * 1000));
  };

  useLayoutEffect(() => {
    if (fitted || !scrollRef.current || total <= 0) return;
    const w = scrollRef.current.clientWidth - LABEL_W - 30;
    setPps(Math.max(8, Math.min(400, w / (total / 1000))));
    setFitted(true);
  }, [total, fitted]);
  useEffect(() => { (pxPerSecRef as any).current = pps; }, [pps, pxPerSecRef]);

  useEffect(() => {
    const el = scrollRef.current;
    if (!el) return;
    const wheel = (e: WheelEvent) => {
      if (e.ctrlKey) { e.preventDefault(); setPps((p) => Math.max(4, Math.min(600, p * (e.deltaY < 0 ? 1.15 : 1 / 1.15)))); }
      else if (Math.abs(e.deltaY) > Math.abs(e.deltaX)) { el.scrollLeft += e.deltaY; }
    };
    el.addEventListener('wheel', wheel, { passive: false });
    return () => el.removeEventListener('wheel', wheel);
  }, []);

  /** Generic pointer drag helper. */
  const drag = (e: React.PointerEvent, move: (dOutMs: number, outMs: number) => void, key: string) => {
    e.stopPropagation(); e.preventDefault();
    const startOut = toOut(e.clientX);
    const target = e.currentTarget as HTMLElement;
    target.setPointerCapture(e.pointerId);
    const mv = (ev: PointerEvent) => { const o = toOut(ev.clientX); move(o - startOut, o); };
    const up = () => { target.removeEventListener('pointermove', mv); target.removeEventListener('pointerup', up); };
    target.addEventListener('pointermove', mv);
    target.addEventListener('pointerup', up);
    void key;
  };

  const seekDrag = (e: React.PointerEvent) => {
    onSeek(toOut(e.clientX));
    drag(e, (_d, o) => onSeek(o), 'seek');
  };

  // ---- ticks ----
  const stepS = [0.5, 1, 2, 5, 10, 15, 30, 60, 120, 300].find((s) => s * pps >= 58) ?? 600;
  const ticks: number[] = [];
  for (let s = 0; s <= total / 1000 + 0.001; s += stepS) ticks.push(s);
  const minor: number[] = [];
  const minorStep = stepS / 5;
  if (minorStep * pps >= 8) for (let s = minorStep; s <= total / 1000 + 0.001; s += minorStep) if (Math.abs(s / stepS - Math.round(s / stepS)) > 1e-6) minor.push(s);
  const waveRef = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const c = waveRef.current; if (!c) return;
    const w = c.clientWidth, h = c.clientHeight;
    if (!w || !h) return;
    const d = Math.min(Math.min(2, devicePixelRatio || 1), 32000 / w); // stay under the canvas size limit on long recordings
    c.width = Math.round(w * d); c.height = Math.round(h * d);
    const ctx = c.getContext('2d')!; ctx.clearRect(0, 0, c.width, c.height);
    if (!wave || !wave.rms.length) return;
    let max = 1e-4; for (let i = 0; i < wave.rms.length; i++) if (wave.rms[i] > max) max = wave.rms[i];
    ctx.fillStyle = getComputedStyle(c).color;
    const step = 4, bw = 2;
    for (let x = 0; x < w; x += step) {
      const outMs = (x / pps) * 1000;
      const pos = outToSrc(edit.segments, Math.min(total, outMs));
      const i0 = Math.floor(pos.src / wave.hopMs), i1 = Math.max(i0 + 1, Math.floor((pos.src + (step / pps) * 1000 * (pos.speed || 1)) / wave.hopMs));
      let v = 0; for (let i = i0; i < i1 && i < wave.rms.length; i++) v = Math.max(v, wave.rms[i] ?? 0);
      const a = Math.max(0.06, Math.sqrt(v / max));
      const bh = a * h * 0.92;
      ctx.fillRect(x * d, ((h - bh) / 2) * d, bw * d, bh * d);
    }
  }, [wave, pps, edit.segments, total]);
  const width = x(total) + 80;

  const rangeOf = (start: number, end: number) => {
    const r = srcRangeToOut(edit.segments, start, end);
    if (!r.length) return null;
    return [r[0][0], r[r.length - 1][1]] as [number, number];
  };

  type TimedList = 'zooms' | 'annotations' | 'spotlights' | 'cursorRanges' | 'templates' | 'camLayouts' | 'fx';
  const SEL_OF: Record<TimedList, NonNullable<Sel>['type']> = { zooms: 'zoom', annotations: 'annotation', spotlights: 'spot', cursorRanges: 'crange', templates: 'tpl', camLayouts: 'camlayout', fx: 'fx' };
  const LANE_OF: Record<TimedList, TrackId> = { zooms: 'zoom', annotations: 'note', spotlights: 'fx', cursorRanges: 'fx', templates: 'tpl', camLayouts: 'cam', fx: 'fx' };
  const locked = (k: TrackId) => !!edit.tracks?.[k]?.locked;
  const moveTimed = <T extends { id: string; start: number; end: number }>(list: TimedList, item: T, mode: 'move' | 'l' | 'r') => (e: React.PointerEvent) => {
    if (e.button === 2) return;
    if (e.shiftKey && onMulti) { e.stopPropagation(); onMulti({ type: SEL_OF[list], id: item.id }); return; }
    onSelect({ type: SEL_OF[list], id: item.id });
    if (locked(LANE_OF[list])) { e.stopPropagation(); return; }
    const speed = outToSrc(edit.segments, toOut(e.clientX)).speed;
    const orig = { start: item.start, end: item.end };
    const targets = snap ? snapTargets(edit, outToSrc(edit.segments, Math.max(0, Math.min(total, (Number(playheadRef.current?.dataset.out) || 0)))).src, item.id) : [];
    const thr = (8 / pps) * 1000 * speed;
    drag(e, (d) => {
      const ds = d * speed;
      let start = orig.start, end = orig.end;
      if (mode === 'move') {
        const len = end - start; start = Math.max(0, Math.min(durationMs - len, start + ds)); end = start + len;
        if (snap) { const s1 = snapTime(start, targets, thr), e1 = snapTime(end, targets, thr); if (s1 !== start) { start = s1; end = s1 + len; } else if (e1 !== end) { end = e1; start = e1 - len; } }
      }
      else if (mode === 'l') { start = Math.min(end - 200, Math.max(0, start + ds)); if (snap) start = Math.min(end - 200, snapTime(start, targets, thr)); }
      else { end = Math.max(start + 200, Math.min(durationMs, end + ds)); if (snap) end = Math.max(start + 200, snapTime(end, targets, thr)); }
      const arr = ((edit as any)[list] as T[] ?? []).map((z) => {
        if (z.id !== item.id) return z;
        const n = { ...z, start: Math.round(start), end: Math.round(end) };
        return list === 'zooms' ? (normalizeRegion(n as unknown as ZoomRegion, durationMs) as unknown as T) : n;
      });
      onChange({ ...edit, [list]: arr }, `drag-${item.id}`);
    }, 'drag');
  };
  const timedBlocks = <T extends { id: string; start: number; end: number }>(list: TimedList, items: T[], cls: string, label: (x: T) => React.ReactNode, top = 0, height?: number) => items.map((it) => {
    const r = rangeOf(it.start, it.end);
    if (!r) return null;
    return (
      <div key={it.id} data-st={SEL_OF[list]} data-id={it.id} className={'block ' + cls + (sel?.id === it.id ? ' sel' : '') + (mset.has(it.id) ? ' msel' : '') + (locked(LANE_OF[list]) ? ' locked' : '')} style={{ left: x(r[0]), width: Math.max(10, x(r[1]) - x(r[0])), top, height: height ?? undefined, bottom: height ? 'auto' : undefined }}
        onPointerDown={moveTimed(list, it, 'move')}>
        <div className="edge l" onPointerDown={moveTimed(list, it, 'l')} />
        {label(it)}
        <div className="edge r" onPointerDown={moveTimed(list, it, 'r')} />
      </div>
    );
  });
  // drag & drop from the template library
  const onDrop = (e: React.DragEvent) => {
    const tpl = e.dataTransfer.getData('application/x-cliqzen-tpl');
    const trk = e.dataTransfer.getData('application/x-cliqzen-tr');
    if (!tpl && !trk) return;
    e.preventDefault();
    const out = toOut(e.clientX);
    if (tpl) {
      const def = templateById(tpl); if (!def) return;
      const it = makeTemplateItem(def, outToSrc(edit.segments, out).src, durationMs);
      onChange({ ...edit, templates: [...(edit.templates ?? []), it] });
      onSelect({ type: 'tpl', id: it.id });
    } else {
      // nearest cut between two clips
      let best = -1, bd = Infinity;
      starts.forEach((st, i) => { if (i > 0 && Math.abs(st - out) < bd) { bd = Math.abs(st - out); best = i; } });
      if (best < 0) return;
      const seg = edit.segments[best];
      const tr: Transition = { id: newId('tr'), segId: seg.id, kind: trk as TransitionKind, ms: 600 };
      onChange({ ...edit, transitions: [...(edit.transitions ?? []).filter((t2) => t2.segId !== seg.id), tr] });
      onSelect({ type: 'transition', id: tr.id });
    }
  };

  const moveOut = (list: 'overlays', item: { id: string; start: number; end: number }, mode: 'move' | 'l' | 'r') => (e: React.PointerEvent) => {
    onSelect({ type: 'overlay', id: item.id });
    const orig = { start: item.start, end: item.end };
    drag(e, (d) => {
      let start = orig.start, end = orig.end;
      if (mode === 'move') { const len = end - start; start = Math.max(0, Math.min(total - len, start + d)); end = start + len; }
      else if (mode === 'l') start = Math.min(end - 200, Math.max(0, start + d));
      else end = Math.max(start + 200, Math.min(total, end + d));
      onChange({ ...edit, [list]: (edit[list] ?? []).map((z) => (z.id === item.id ? { ...z, start: Math.round(start), end: Math.round(end) } : z)) }, `drag-${item.id}`);
    }, 'drag');
  };
  const moveVoice = (v: { id: string; at: number }) => (e: React.PointerEvent) => {
    onSelect({ type: 'voice', id: v.id });
    const orig = v.at;
    drag(e, (d) => onChange({ ...edit, voiceovers: (edit.voiceovers ?? []).map((z) => (z.id === v.id ? { ...z, at: Math.max(0, Math.round(orig + d)) } : z)) }, `drag-${v.id}`), 'drag');
  };

  const segEdge = (id: string, edge: 'start' | 'end') => (e: React.PointerEvent) => {
    const i = edit.segments.findIndex((s) => s.id === id);
    const s = edit.segments[i];
    onSelect({ type: 'segment', id });
    drag(e, (d) => {
      const src = edge === 'start' ? s.srcStart + d * s.speed : s.srcEnd + d * s.speed;
      onChange({ ...edit, segments: resizeSegment(edit.segments, id, edge, Math.round(src), s.clip ? (edit.clips?.find((c) => c.id === s.clip)?.durationMs ?? durationMs) : durationMs) }, `seg-${id}`);
    }, 'seg');
  };

  const addZoomAt = (e: React.MouseEvent) => {
    const src = outToSrc(edit.segments, toOut(e.clientX)).src;
    const z: ZoomRegion = normalizeRegion({ id: newId('zoom'), start: src, end: src + 2500, depth: 2, focus: { x: 0.5, y: 0.5 }, followCursor: false }, durationMs);
    onChange({ ...edit, zooms: [...edit.zooms, z] });
    onSelect({ type: 'zoom', id: z.id });
  };

  const zoomSel = sel?.type === 'zoom' ? edit.zooms.find((z) => z.id === sel.id) : null;
  const capsN = edit.captions?.length ?? 0;
  const ppsToSlider = (v: number) => Math.round((Math.log(v / 4) / Math.log(600 / 4)) * 100);
  const sliderToPps = (v: number) => 4 * Math.pow(600 / 4, v / 100);
  return (
    <div className="timeline" style={{ height: Math.min(400, CONTENT_H + 46, Math.max(190, Math.round(innerHeight * 0.4))) }}>
      <div className="tlbar">
        <span className="t">{t('timeline')}</span>
        <span className="chip">{edit.zooms.length} {t('zoomsCount')} · {capsN} {t('captionsCount')}</span>
        {!!edit.mistakes?.length && <span className="chip" style={{ color: '#e5484d' }}>✕ {edit.mistakes.length} {L('mistakes', 'ভুল')}</span>}
        <div className="grow" />
        {zoomSel && <span className="chip ind"><Icon n="zoom" s={12} />{t('selectedZoom')} · {fmtTime(zoomSel.start, true)} → {fmtTime(zoomSel.end, true)} · {zoomSel.depth.toFixed(1)}×</span>}
        <button className={'btn small ghost icon' + (snap ? ' on' : '')} onClick={() => setSnap?.(!snap)} data-tip={L('Snap / magnet · N', 'স্ন্যাপ / ম্যাগনেট · N')} aria-pressed={!!snap} data-act="snap"><Icon n="magnet" s={14} /></button>
        <button className="btn small ghost icon" onClick={() => actions?.addMarker(outToSrc(edit.segments, Number(playheadRef.current?.dataset.out) || 0).src)} data-tip={L('Add marker · B', 'মার্কার যোগ · B')} data-act="marker"><Icon n="marker" s={14} /></button>
        <button className="btn small ghost icon" onClick={() => onShortcuts?.()} data-tip={L('Keyboard shortcuts · ?', 'কিবোর্ড শর্টকাট · ?')} data-act="keys"><Icon n="help" s={14} /></button>
        <Icon n="zoom" s={14} style={{ color: 'var(--tx3)' }} />
        <input type="range" min={0} max={100} step={1} value={ppsToSlider(pps)} onChange={(e) => setPps(sliderToPps(+e.target.value))} aria-label="Timeline zoom" title="Ctrl + wheel" />
      </div>
      <div className="tlbody">
      <TrackLabels t={t} H={H} LANES={LANES} CONTENT_H={CONTENT_H} edit={edit} onChange={onChange} />
      <div className="tl-scroll" ref={scrollRef} style={{ height: CONTENT_H }}>
        <div className="tl-inner" style={{ width, height: CONTENT_H }} onContextMenu={(e) => {
          e.preventDefault();
          const el = (e.target as HTMLElement).closest<HTMLElement>('[data-id]');
          const item = el ? { type: el.dataset.st as NonNullable<Sel>['type'], id: el.dataset.id! } : null;
          if (item) onSelect(item);
          setMenu({ x: e.clientX, y: e.clientY, out: toOut(e.clientX), item });
        }}>
          <div className="ruler" onPointerDown={seekDrag}>
            {minor.map((s) => <div key={'m' + s} className="tick min" style={{ left: x(s * 1000) }} />)}
            {ticks.map((s) => <div key={s} className="tick" style={{ left: x(s * 1000) }}><b>{fmtTime(s * 1000, stepS < 1)}</b></div>)}
            {(edit.chapters ?? []).map((c) => { const o = srcToOut(edit.segments, c.at); if (o == null) return null; return (
              <div key={c.id} className={'chapter-flag' + (sel?.id === c.id ? ' sel' : '')} style={{ left: x(o) + 2 }} title={c.title} onPointerDown={(e) => { e.stopPropagation(); onSelect({ type: 'chapter', id: c.id }); onSeek(o); }}><Icon n="flag" s={11} />{c.title.slice(0, 18)}</div>
            ); })}
            {(edit.mistakes ?? []).map((t2, i) => { const o = srcToOut(edit.segments, t2); if (o == null) return null; return (
              <div key={'mistake' + i} className="tl-marker" style={{ left: x(o) - 6, color: '#e5484d', fontWeight: 800, fontSize: 12, textAlign: 'center', lineHeight: '16px' }}
                title={L('Mistake / retake mark', 'ভুল / রিটেক চিহ্ন') + ' · ' + fmtTime(t2, true)}
                onPointerDown={(e) => { e.stopPropagation(); onSeek(o); }}>✕</div>
            ); })}
            {(edit.markers ?? []).map((m) => { const o = srcToOut(edit.segments, m.t); if (o == null) return null; return (
              <div key={m.id} data-st="marker" data-id={m.id} className={'tl-marker' + (sel?.id === m.id ? ' sel' : '') + (mset.has(m.id) ? ' msel' : '')} style={{ left: x(o) - 6, color: m.color }} title={m.label}
                onPointerDown={(e) => { e.stopPropagation(); if (e.shiftKey && onMulti) onMulti({ type: 'marker', id: m.id }); else { onSelect({ type: 'marker', id: m.id }); onSeek(o); } }}><Icon n="marker" s={12} style={{ fill: 'currentColor' }} /></div>
            ); })}
          </div>
          {/* clip lane */}
          <div className="lane" style={{ top: LANES.clip, height: H.clip }} onPointerDown={(e) => { if (e.target === e.currentTarget) { onSelect(null); seekDrag(e); } }} onDragOver={(e) => { e.preventDefault(); }} onDrop={onDrop}>
            {edit.segments.map((s, i) => (
              <div key={s.id} data-st="segment" data-id={s.id} className={'block clip' + (s.freeze ? ' freeze' : '') + (sel?.id === s.id ? ' sel' : '')}
                style={{ left: x(starts[i]) + 1, width: Math.max(6, (segOutLen(s) / 1000) * pps - 2) }}
                onPointerDown={(e) => { onSelect({ type: 'segment', id: s.id }); seekDrag(e); }}>
                {!s.freeze && !s.clip && thumbUrl && <div className="strip" style={{ backgroundImage: `url("${thumbUrl}")` }} />}
                <div className="edge l" onPointerDown={segEdge(s.id, 'start')} />
                <span className="nm"><Icon n={s.freeze ? 'snow' : 'film'} s={12} />{s.freeze ? t('freeze') : (s.clip ? (edit.clips?.find((c) => c.id === s.clip)?.name ?? t('clip')) : (screenName || t('clip')))} · {fmtTime(segOutLen(s), true)}</span>
                {!s.freeze && s.speed !== 1 && <span className="spd">{s.speed}×</span>}
                <div className="edge r" onPointerDown={segEdge(s.id, 'end')} />
              </div>
            ))}
            {(edit.transitions ?? []).map((tr) => { const i = edit.segments.findIndex((s) => s.id === tr.segId); if (i <= 0) return null; return (
              <div key={tr.id} className={'trmark' + (sel?.id === tr.id ? ' sel' : '')} style={{ left: x(starts[i]) }} title={tr.kind} onPointerDown={(e) => { e.stopPropagation(); onSelect({ type: 'transition', id: tr.id }); }}><Icon n="layers" s={10} /></div>
            ); })}
          </div>
          {/* zoom lane */}
          <div className="lane" style={{ top: LANES.zoom, height: H.zoom }} onPointerDown={(e) => { if (e.target === e.currentTarget) onSelect(null); }} onDoubleClick={(e) => { if (e.target === e.currentTarget) addZoomAt(e); }}>
            {edit.zooms.map((z) => {
              const r = rangeOf(z.start, z.end);
              if (!r) return null;
              return (
                <div key={z.id} data-st="zoom" data-id={z.id} className={'block zoomb' + (sel?.id === z.id ? ' sel' : '') + (mset.has(z.id) ? ' msel' : '') + (locked('zoom') ? ' locked' : '')} style={{ left: x(r[0]), width: Math.max(10, x(r[1]) - x(r[0])) }}
                  onPointerDown={moveTimed('zooms', z, 'move')} title={`${z.depth.toFixed(2)}× · ${fmtTime(z.start, true)} → ${fmtTime(z.end, true)}`}>
                  <div className="edge l" onPointerDown={moveTimed('zooms', z, 'l')} />
                  <Icon n={z.auto ? 'sparkles' : 'zoom'} s={12} />{z.auto ? t('autoLbl') : t('manualLbl')} {z.depth.toFixed(1)}×{z.followCursor ? ' · ' + t('followShort') : ''}
                  <div className="edge r" onPointerDown={moveTimed('zooms', z, 'r')} />
                </div>
              );
            })}
          </div>
          {/* annotations lane */}
          <div className="lane" style={{ top: LANES.note, height: H.note }} onPointerDown={(e) => { if (e.target === e.currentTarget) onSelect(null); }}>
            {(() => {
              const n = nNote, rowOf = noteRowOf;
              return edit.annotations.map((a) => {
              const r = rangeOf(a.start, a.end);
              if (!r) return null;
              const row = Math.min(n - 1, rowOf.get(a.id) ?? 0);
              const hh = H.note / n;
              const icon = a.kind === 'text' ? 'type' : a.kind === 'arrow' ? 'arrow' : 'blur';
              return (
                <div key={a.id} data-st="annotation" data-id={a.id} className={'block note' + (a.kind === 'blur' ? ' blur' : '') + (sel?.id === a.id ? ' sel' : '') + (mset.has(a.id) ? ' msel' : '') + (locked('note') ? ' locked' : '')} style={{ left: x(r[0]), width: Math.max(10, x(r[1]) - x(r[0])), top: row * hh, height: hh - (n > 1 ? 2 : 0), bottom: 'auto', fontSize: n > 1 ? 10.5 : 11.5, borderRadius: n > 1 ? 7 : 9, padding: n > 1 ? '0 7px' : undefined }}
                  onPointerDown={moveTimed('annotations', a, 'move')}>
                  <div className="edge l" onPointerDown={moveTimed('annotations', a, 'l')} />
                  <Icon n={icon} s={11} />{a.kind === 'text' ? (a.text || '').slice(0, 28) : a.kind === 'arrow' ? t('addArrow') : t('addBlur')}
                  <div className="edge r" onPointerDown={moveTimed('annotations', a, 'r')} />
                </div>
              );
            });
            })()}
          </div>
          {/* v1.3 effects lane: spotlights + cursor edits */}
          <div className="lane" style={{ top: LANES.fx, height: H.fx }} onPointerDown={(e) => { if (e.target === e.currentTarget) onSelect(null); }}>
            {timedBlocks('spotlights', edit.spotlights ?? [], 'fxb', () => <><Icon n="target" s={11} />{L('Spotlight', 'স্পটলাইট')}</>)}
            {timedBlocks('fx', edit.fx ?? [], 'fxb fx14', (f) => { const d = fxDef(f.effectId); return <><Icon n="sparkles" s={11} />{d ? L(d.name, d.bn) : f.effectId}</>; })}
            {timedBlocks('cursorRanges', edit.cursorRanges ?? [], 'fxb cur', (r) => <><Icon n="pointer" s={11} />{r.hide ? L('Hide cursor', 'কার্সর লুকানো') : (r.straighten ?? 0) > 0 ? L('Straighten', 'সোজা') : L('Cursor', 'কার্সর')}</>)}
          </div>
          {/* v1.3 templates lane */}
          <div className="lane" style={{ top: LANES.tpl, height: H.tpl }} onPointerDown={(e) => { if (e.target === e.currentTarget) onSelect(null); }} onDragOver={(e) => { e.preventDefault(); e.dataTransfer.dropEffect = 'copy'; }} onDrop={onDrop}>
            {timedBlocks('templates', edit.templates ?? [], 'tplb', (it) => <><Icon n={it.kind === 'title' ? 'type' : it.kind === 'lower' ? 'user' : 'speech'} s={11} />{it.text.slice(0, 24)}</>)}
          </div>
          {/* v1.3 camera layout lane */}
          <div className="lane" style={{ top: LANES.cam, height: H.cam }} onPointerDown={(e) => { if (e.target === e.currentTarget) onSelect(null); }}>
            {!hasWebcam && !(edit.camLayouts?.length) && <span className="lanehint">{L('No webcam in this project', 'এই প্রজেক্টে ওয়েবক্যাম নেই')}</span>}
            {timedBlocks('camLayouts', edit.camLayouts ?? [], 'camb', (b) => <><Icon n="webcam" s={11} />{({ pip: L('Bubble', 'বাবল'), side: L('Side by side', 'পাশাপাশি'), full: L('Camera only', 'শুধু ক্যামেরা'), hidden: L('Hidden', 'লুকানো') } as Record<string, string>)[b.layout]}</>)}
          </div>
          {/* media lane: overlays (second video/image track) + voiceovers + background music */}
          <div className="lane" style={{ top: LANES.media, height: H.media }} onPointerDown={(e) => { if (e.target === e.currentTarget) onSelect(null); }}>
            {(() => {
              const two = (edit.overlays?.length ?? 0) > 0 && ((edit.voiceovers?.length ?? 0) > 0 || !!edit.music?.path);
              const rowH = two ? H.media / 2 - 1 : H.media;
              const r1 = two ? H.media / 2 + 1 : 0;
              const small = two ? { fontSize: 10, borderRadius: 6, padding: '0 6px' } : {};
              return <>
                {edit.music?.path && <div className="block mus" style={{ left: x(0), width: Math.max(10, x(total) - x(0)), top: r1, height: rowH, bottom: 'auto', ...small }} title={edit.music.path}>
                  <Icon n="music" s={11} />{edit.music.path.replace(/^.*[\\/]/, '')}{edit.music.ducking ? ' · ' + t('ducking').toLowerCase() : ''}</div>}
                {(edit.overlays ?? []).map((o) => (
                  <div key={o.id} className={'block ov' + (sel?.id === o.id ? ' sel' : '')} style={{ left: x(o.start), width: Math.max(10, x(o.end) - x(o.start)), top: 0, height: rowH, bottom: 'auto', ...small }}
                    onPointerDown={moveOut('overlays', o, 'move')}>
                    <div className="edge l" onPointerDown={moveOut('overlays', o, 'l')} /><Icon n={o.kind === 'image' ? 'image' : 'film'} s={11} />{o.path.replace(/^.*[\\/]/, '').slice(0, 26)}<div className="edge r" onPointerDown={moveOut('overlays', o, 'r')} />
                  </div>
                ))}
                {(edit.voiceovers ?? []).map((v) => (
                  <div key={v.id} className={'block vo' + (sel?.id === v.id ? ' sel' : '')} style={{ left: x(v.at), width: Math.max(10, (v.durationMs / 1000) * pps), top: r1, height: rowH, bottom: 'auto', zIndex: 2, ...small }}
                    onPointerDown={moveVoice(v)}><Icon n="speech" s={11} />{(v.text || 'voiceover').slice(0, 30)}</div>
                ))}
              </>;
            })()}
          </div>
          {/* captions lane */}
          <div className="lane" style={{ top: LANES.cap, height: H.cap }} onPointerDown={(e) => { if (e.target === e.currentTarget) onSelect(null); }}>
            {(edit.captions ?? []).map((c) => { const r = rangeOf(c.start, c.end); if (!r) return null; return (
              <div key={c.id} className={'block cap' + (sel?.id === c.id ? ' sel' : '')} style={{ left: x(r[0]), width: Math.max(6, x(r[1]) - x(r[0]) - 2), fontSize: 11, padding: '0 7px' }} title={c.text}
                onPointerDown={(e) => { e.stopPropagation(); onSelect({ type: 'caption', id: c.id }); onSeek(r[0]); }}>{c.text}</div>
            ); })}
          </div>
          {/* audio lane: waveform of the recorded voice / system sound, following cuts and speed */}
          <div className="lane" style={{ top: LANES.aud, height: H.aud }} onPointerDown={(e) => { if (e.target === e.currentTarget) { onSelect(null); seekDrag(e); } }}>
            <div className="block aud" style={{ left: x(0), width: Math.max(10, x(total) - x(0)) }} onPointerDown={seekDrag}>
              <canvas ref={waveRef} style={{ color: 'var(--t-aud-tx)' }} />
              {!wave && <span style={{ position: 'relative', padding: '0 10px', fontSize: 11, color: 'var(--t-aud-tx)' }}>{t('noAudio')}</span>}
            </div>
          </div>
          <div className="playhead" ref={playheadRef} style={{ left: LABEL_W }}><b>0:00.0</b></div>
        </div>
      </div>
      </div>
      {menu && <div className="ctxmenu" style={{ left: Math.min(menu.x, innerWidth - 220), top: Math.min(menu.y, innerHeight - 230) }} onPointerDown={(e) => e.stopPropagation()}>
        <button onClick={() => { actions?.seekOut(menu.out); setMenu(null); }}><Icon n="play" s={12} />{L('Move playhead here', 'প্লেহেড এখানে')}</button>
        <button onClick={() => { actions?.splitAt(menu.out); setMenu(null); }}><Icon n="scissors" s={12} />{L('Split here', 'এখানে ভাগ')}<span className="kbd">S</span></button>
        <button onClick={() => { actions?.addMarker(outToSrc(edit.segments, menu.out).src); setMenu(null); }}><Icon n="marker" s={12} />{L('Add marker here', 'এখানে মার্কার')}<span className="kbd">B</span></button>
        {menu.item && <><hr />
          <button onClick={() => { actions?.del(menu.item!); setMenu(null); }}><Icon n="trash" s={12} />{L('Delete', 'মুছুন')}<span className="kbd">Del</span></button>
          {menu.item.type !== 'marker' && menu.item.type !== 'transition' && <button onClick={() => { actions?.ripple(menu.item!); setMenu(null); }}><Icon n="ripple" s={12} />{L('Ripple delete', 'রিপল ডিলিট')}<span className="kbd">Shift+Del</span></button>}
          {onMulti && <button onClick={() => { onMulti(menu.item!); setMenu(null); }}><Icon n="plus" s={12} />{L('Add to selection', 'নির্বাচনে যোগ')}<span className="kbd">Shift+Click</span></button>}
        </>}
      </div>}
    </div>
  );
}

function TrackLabels({ t, H, LANES, CONTENT_H, edit, onChange }: { t: ReturnType<typeof useT>; H: Record<LaneKey, number>; LANES: Record<LaneKey, number>; CONTENT_H: number; edit: EditState; onChange: (e: EditState, key?: string) => void }) {
  const L = useL();
  const rows: Array<[LaneKey, string, string, string, string]> = [
    ['clip', 'film', t('clip'), 'var(--t-clip)', 'var(--ind)'],
    ['zoom', 'zoom', t('zoom'), 'var(--t-zoom)', 'var(--t-zoom-tx)'],
    ['note', 'type', t('annotations'), 'var(--t-ann)', 'var(--t-ann-tx)'],
    ['fx', 'target', L('Effects', 'ইফেক্ট'), 'var(--t-fx)', 'var(--t-fx-tx)'],
    ['tpl', 'layers', L('Templates', 'টেমপ্লেট'), 'var(--t-tpl)', 'var(--t-tpl-tx)'],
    ['cam', 'webcam', L('Camera', 'ক্যামেরা'), 'var(--t-cam)', 'var(--t-cam-tx)'],
    ['media', 'image', t('media'), 'var(--t-med)', 'var(--t-med-tx)'],
    ['cap', 'captions', t('captions'), 'var(--sunk)', 'var(--tx2)'],
    ['aud', 'mic', t('audio'), 'var(--t-aud)', 'var(--t-aud-tx)'],
  ];
  return (
    <div className="tl-labels" style={{ height: CONTENT_H }}>
      {rows.map(([k, ic, label, bg, fg]) => (
        <div key={k} className={'tl-label' + (edit.tracks?.[k]?.hidden ? ' hid' : '')} style={{ top: LANES[k], height: H[k] }} data-track={k}><span className="ti" style={{ background: bg, color: fg }}><Icon n={ic} s={14} /></span><span className="tl-name">{label}</span>
          <span className="tl-tools">
            <button className={edit.tracks?.[k]?.locked ? 'on' : ''} onClick={() => onChange(toggleTrack(edit, k, 'locked'))} title={L('Lock track', 'ট্র্যাক লক')}><Icon n="lock" s={11} /></button>
            {k !== 'aud' && k !== 'clip' && <button className={edit.tracks?.[k]?.hidden ? 'on' : ''} onClick={() => onChange(toggleTrack(edit, k, 'hidden'))} title={L('Hide track', 'ট্র্যাক লুকান')}><Icon n={edit.tracks?.[k]?.hidden ? 'eyeoff' : 'eye'} s={11} /></button>}
            {(k === 'aud' || k === 'media' || k === 'clip') && <button className={edit.tracks?.[k]?.muted ? 'on' : ''} onClick={() => onChange(toggleTrack(edit, k, 'muted'))} title={L('Mute track', 'ট্র্যাক মিউট')}><Icon n="volx" s={11} /></button>}
          </span></div>
      ))}
    </div>
  );
}

export const Timeline = memo(TimelineImpl);
export const TL_LABEL_W = LABEL_W;
