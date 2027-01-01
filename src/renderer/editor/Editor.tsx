import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { rippleDelete, deleteMany, addMarker, nextMarker, toggleInSelection } from '../../core/timeline14';
import { convertToVertical } from '../../core/vertical';
import { SAFE_ZONES } from '../../core/safezones';
import { ShortcutsSheet } from './Panels14';
import { Icon } from '../icons';
import type { Annotation, EditState, ZoomRegion } from '../../core/types';
import { History } from '../../core/history';
import { buildSmoothTrack, trackAt, sampleAt } from '../../core/cursor';
import { outputDuration, outToSrc, srcToOut, splitAt, deleteSegment, addFreeze } from '../../core/timeline';
import { programDuration, resolveProgram, introMs, type ProgramPos } from '../../core/program';
import type { OverlayClip } from '../../core/types';
import { CamFxProcessor } from '../render/camfx';
import { speechActivity } from '../../core/audioAnalysis';
import { speechEnvelope } from '../export/audio';
import { speechSources } from './tools';
import { normalizeRegion, newId, type ZoomState } from '../../core/zoom';
import { ASPECTS, refScale, type Rect } from '../../core/layout';
import { renderFrame, renderTitleCard, computeLayout, videoToCanvas, canvasToVideo, textBox } from '../render/compositor';
import { api, mediaUrl, resolveMedia, fmtTime, joinPath } from '../api';
import { useT } from '../i18n';
import { saveProject, probeVideo, type LoadedProject } from '../project/project';
import { Timeline, TL_LABEL_W, type Sel } from './Timeline';
import { Inspector, type ITab } from './Inspector';
import { ExportDialog } from './ExportDialog';
import { useSettings } from './Panels';
import type { ExportMedia } from '../export/exporter';
import { testBridge } from '../selftest';
import { applyCursorRanges, keyCombos, cursorPath } from '../../core/effects';
import { layoutAt } from '../../core/camlayout';
import { appendClip, clipById, editForClipFrame } from '../../core/clips';
import { useL } from '../L';

interface Props { project: LoadedProject; onProjectChange: (p: LoadedProject) => void; toast: (m: string) => void; tbLeft?: HTMLElement | null; tbRight?: HTMLElement | null; onHome?: () => void }

export function Editor({ project, onProjectChange, toast, tbLeft, tbRight, onHome }: Props) {
  const t = useT(); const L = useL();
  const file = project.file;
  const tel = project.telemetry;
  const durationMs = file.durationMs;
  const media = useMemo(() => ({
    screen: resolveMedia(project.dir, file.media.screen),
    webcam: file.media.webcam ? resolveMedia(project.dir, file.media.webcam) : undefined,
    mic: file.media.mic ? resolveMedia(project.dir, file.media.mic) : undefined,
    system: file.media.system ? resolveMedia(project.dir, file.media.system) : undefined,
  }), [project.dir, file.media]);

  const [edit, setEdit] = useState<EditState>(file.edit);
  const hist = useRef(new History<EditState>(file.edit));
  const [, force] = useState(0);
  const [sel, setSel] = useState<Sel>(null);
  const [tab, setTab] = useState<ITab>('look');
  const [playing, setPlaying] = useState(false);
  const [saved, setSaved] = useState(true);
  const editGen = useRef(0); // bumped on every edit so a slow save cannot mark newer edits as saved
  const [showExport, setShowExport] = useState(false);
  const [box, setBox] = useState({ w: 640, h: 360 });
  const [overlayTick, setOverlayTick] = useState(0);

  const editRef = useRef(edit); editRef.current = edit;
  const selRef = useRef(sel); selRef.current = sel;
  const playingRef = useRef(false);
  const outRef = useRef(0);
  const segIdxRef = useRef(0);
  const dirtyRef = useRef(true);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const camRef = useRef<HTMLVideoElement>(null);
  const micRef = useRef<HTMLAudioElement>(null);
  const sysRef = useRef<HTMLAudioElement>(null);
  const musicRef = useRef<HTMLAudioElement>(null);
  const logoRef = useRef<ImageBitmap | null>(null);
  const ovImgRef = useRef(new Map<string, ImageBitmap>());
  const fxRef = useRef<CamFxProcessor | null>(null);
  const speechRef = useRef<{ hopMs: number; act: Uint8Array } | null>(null);
  const [previewShorts, setPreviewShorts] = useState(false);
  const shortsRef = useRef(false); shortsRef.current = previewShorts;
  const playheadRef = useRef<HTMLDivElement>(null);
  const timeRef = useRef<HTMLSpanElement>(null);
  const totRef = useRef<HTMLSpanElement>(null);
  const zoomChipRef = useRef<HTMLSpanElement>(null);
  const centerRef = useRef<HTMLElement>(null);
  const rateRef = useRef(1);
  const [rate, setRateState] = useState(1);
  const [wave, setWave] = useState<{ hopMs: number; rms: Float32Array } | null>(null);
  const [thumbVer, setThumbVer] = useState(0);
  const ppsRef = useRef(60);
  const bgRef = useRef<ImageBitmap | null>(null);
  const cursorImgRef = useRef<ImageBitmap | null>(null);
  const [snap, setSnap] = useState(true);
  const [multi, setMulti] = useState<Array<{ type: string; id: string }>>([]);
  const multiRef = useRef(multi); multiRef.current = multi;
  const [showKeys, setShowKeys] = useState(false);
  const lastRender = useRef<{ zoom: ZoomState; rect: Rect } | null>(null);

  const track = useMemo(() => (tel && tel.cursorMapped && tel.samples.length ? buildSmoothTrack(applyCursorRanges(tel.samples, edit.cursorRanges), edit.cursor.smoothing) : null), [tel, edit.cursor.smoothing, edit.cursorRanges]);
  const combos = useMemo(() => keyCombos(tel?.keyEvents, edit.effects?.keys.onlyShortcuts), [tel, edit.effects?.keys.onlyShortcuts]);
  const combosRef = useRef(combos); combosRef.current = combos;
  const trackRef = useRef(track); trackRef.current = track;
  const totalOut = programDuration(edit);

  // ---------- edits / history ----------
  const commit = useCallback((next: EditState, key?: string) => {
    editGen.current++;
    hist.current.push(next, key);
    editRef.current = next; // visible to rapid follow-up actions before React re-renders
    setEdit(next); setSaved(false); dirtyRef.current = true;
  }, []);
  const undo = () => { editGen.current++; const s = hist.current.undo(); editRef.current = s; setEdit(s); setSaved(false); dirtyRef.current = true; force((x) => x + 1); };
  const redo = () => { editGen.current++; const s = hist.current.redo(); editRef.current = s; setEdit(s); setSaved(false); dirtyRef.current = true; force((x) => x + 1); };
  const writeThumb = useCallback(async () => {
    const c = canvasRef.current; if (!c) return;
    try {
      const t = document.createElement('canvas'); t.width = 480; t.height = Math.round(480 * c.height / c.width);
      t.getContext('2d')!.drawImage(c, 0, 0, t.width, t.height);
      const blob: Blob | null = await new Promise((r) => t.toBlob(r, 'image/jpeg', 0.82));
      if (blob) { await api.writeBinary(joinPath(project.dir, 'thumb.jpg'), await blob.arrayBuffer()); setThumbVer((x) => x + 1); }
    } catch (e) { console.warn('thumbnail failed', e); }
  }, [project.dir]);
  const save = useCallback(async () => {
    writeThumb();
    const gen = editGen.current;
    const lp = await saveProject(project, editRef.current);
    onProjectChange(lp);
    if (editGen.current === gen) setSaved(true); // else a newer edit is pending; autosave reschedules it
  }, [project, onProjectChange]);

  // autosave (debounced)
  useEffect(() => {
    if (saved) return;
    const id = setTimeout(() => {
      writeThumb();
      const gen = editGen.current;
      saveProject(project, editRef.current)
        .then(() => { if (editGen.current === gen) setSaved(true); }) // changed during save: stay dirty, the edit's own timer saves again
        .catch(() => {});
    }, 1500);
    return () => clearTimeout(id);
  }, [edit, saved, project, writeThumb]);

  // ---------- v1.4 custom cursor image ----------
  useEffect(() => {
    const p = edit.cursor.style === 'custom' ? edit.cursor.customPath : undefined;
    cursorImgRef.current = null; dirtyRef.current = true;
    if (!p) return;
    let cancelled = false;
    fetch(mediaUrl(p)).then((r) => r.blob()).then((b) => createImageBitmap(b)).then((bmp) => { if (!cancelled) { cursorImgRef.current = bmp; dirtyRef.current = true; } }).catch(() => toast('Could not load the cursor image'));
    return () => { cancelled = true; };
  }, [edit.cursor.style, edit.cursor.customPath, toast]);

  // ---------- background image ----------
  useEffect(() => {
    const p = edit.look.background.type === 'image' ? edit.look.background.imagePath : undefined;
    bgRef.current = null; dirtyRef.current = true;
    if (!p) return;
    let cancelled = false;
    fetch(mediaUrl(p)).then((r) => r.blob()).then((b) => createImageBitmap(b)).then((bmp) => { if (!cancelled) { bgRef.current = bmp; dirtyRef.current = true; } }).catch(() => toast('Could not load background image'));
    return () => { cancelled = true; };
  }, [edit.look.background.type, edit.look.background.imagePath, toast]);

  // ---------- brand logo / overlay images / webcam fx / speech map ----------
  useEffect(() => {
    const p = edit.brand?.logoPath; logoRef.current = null; dirtyRef.current = true;
    if (!p) return;
    fetch(mediaUrl(p)).then((r) => r.blob()).then((b) => createImageBitmap(b)).then((bmp) => { logoRef.current = bmp; dirtyRef.current = true; }).catch(() => toast('Could not load logo'));
  }, [edit.brand?.logoPath, toast]);
  useEffect(() => {
    for (const o of edit.overlays ?? []) {
      if (o.kind !== 'image' || ovImgRef.current.has(o.path)) continue;
      fetch(mediaUrl(o.path)).then((r) => r.blob()).then((b) => createImageBitmap(b)).then((bmp) => { ovImgRef.current.set(o.path, bmp); dirtyRef.current = true; }).catch(() => {});
    }
  }, [edit.overlays]);
  useEffect(() => {
    if (!edit.camFx || edit.camFx.mode === 'none' || fxRef.current) return;
    const fx = new CamFxProcessor(); fxRef.current = fx;
    fx.init().then(() => { if (fx.failed) toast('Background effect unavailable: ' + fx.failed); dirtyRef.current = true; });
  }, [edit.camFx?.mode, toast]);
  useEffect(() => {
    if (!edit.music?.path || !edit.music.ducking || speechRef.current) return;
    speechEnvelope(speechSources(media)).then((env) => { speechRef.current = { hopMs: env.hopMs, act: speechActivity(env) }; }).catch(() => {});
  }, [edit.music?.path, edit.music?.ducking, media]);
  useEffect(() => {
    const srcs = speechSources(media);
    if (!srcs.length) return;
    let cancelled = false;
    speechEnvelope(srcs).then((env) => { if (!cancelled) setWave(env); }).catch(() => {});
    return () => { cancelled = true; };
  }, [media]);
  const [zoomSelAll, setZoomSelAll] = useState(false);
  const [appSettings, setAppSettings] = useSettings();
  const zoomSelAllRef = useRef(false); zoomSelAllRef.current = zoomSelAll;

  // ---------- preview sizing ----------
  useLayoutEffect(() => {
    const el = wrapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => {
      const a = shortsRef.current ? 9 / 16 : ASPECTS[editRef.current.look.aspect];
      const W = el.clientWidth - 32, H = el.clientHeight - 32;
      let w = W, h = W / a;
      if (h > H) { h = H; w = H * a; }
      setBox({ w: Math.max(100, Math.floor(w)), h: Math.max(60, Math.floor(h)) });
    });
    ro.observe(el);
    return () => ro.disconnect();
  }, []);
  useEffect(() => {
    const el = wrapRef.current; if (!el) return;
    const a = previewShorts ? 9 / 16 : ASPECTS[edit.look.aspect];
    const W = el.clientWidth - 32, H = el.clientHeight - 32;
    let w = W, h = W / a;
    if (h > H) { h = H; w = H * a; }
    setBox({ w: Math.max(100, Math.floor(w)), h: Math.max(60, Math.floor(h)) });
  }, [edit.look.aspect, previewShorts]);
  const dpr = Math.min(2, window.devicePixelRatio || 1);
  const cw = Math.min(1920, Math.round(box.w * dpr)), ch = Math.round((cw / box.w) * box.h);
  useEffect(() => { dirtyRef.current = true; }, [cw, ch, edit]);

  // ---------- transport (virtual clock over the whole program: intro + clip + outro) ----------
  const clockRef = useRef({ perf: 0, out: 0 });
  const auxEls = () => ({
    cam: camRef.current, mic: micRef.current, sys: sysRef.current, music: musicRef.current,
    voices: [...document.querySelectorAll<HTMLAudioElement>('audio[data-vo]')],
    ovs: [...document.querySelectorAll<HTMLVideoElement>('video[data-ov]')],
    clips: [...document.querySelectorAll<HTMLVideoElement>('video[data-clip]')],
  });
  const syncEl = (el: HTMLMediaElement | null, targetSec: number | null, rate: number, play: boolean, vol = 1) => {
    if (!el || !el.src) return;
    if (targetSec == null || targetSec < 0 || (Number.isFinite(el.duration) && targetSec > el.duration)) { if (!el.paused) el.pause(); return; }
    el.playbackRate = Math.max(0.25, Math.min(4, rate || 1));
    if (Math.abs(el.currentTime - targetSec) > (play ? 0.25 : 0.03)) { try { el.currentTime = targetSec; } catch { /* */ } }
    if (el instanceof HTMLAudioElement) el.volume = Math.max(0, Math.min(1, vol));
    if (play && el.paused) el.play().catch(() => {});
    if (!play && !el.paused) el.pause();
  };
  /** Bring every media element in line with program time `out`. Returns the source time to draw. */
  const syncAll = (out: number, play: boolean) => {
    const e = editRef.current;
    const pos = resolveProgram(e, out);
    const v = videoRef.current;
    const rate = rateRef.current;
    const x = auxEls();
    let src = 0;
    const mainActive = pos.part === 'main' && !pos.freeze;
    if (pos.part === 'main') {
      src = pos.src;
      if (v && !pos.clip) {
        if (mainActive) {
          v.playbackRate = pos.speed * rate;
          const drift = Math.abs(v.currentTime * 1000 - pos.src);
          if (drift > (play ? 180 : 5)) v.currentTime = pos.src / 1000;
          else if (play) src = v.currentTime * 1000; // frame-accurate cursor/zoom while playing
          if (play && v.paused) v.play().catch(() => {});
          if (!play && !v.paused) v.pause();
        } else { if (!v.paused) v.pause(); if (Math.abs(v.currentTime * 1000 - pos.src) > 5) v.currentTime = pos.src / 1000; }
      }
    } else if (v && !v.paused) v.pause();
    const inClip = pos.part === 'main' && !!pos.clip;
    if (inClip && v && !v.paused) v.pause(); // main screen pauses while an imported clip plays
    for (const el of x.clips) {
      const on = inClip && el.dataset.clip === (pos as any).clip;
      syncEl(el, on ? src / 1000 : null, (mainActive ? pos.speed : 1) * rate, play && mainActive && on, clipById(e, el.dataset.clip)?.volume ?? 1);
    }
    const replaced = (e.audio.replaceRanges ?? []).some((r) => src >= r.start && src <= r.end);
    const audT = mainActive && !inClip && !replaced ? src / 1000 : null;
    const sp = (mainActive ? pos.speed : 1) * rate;
    syncEl(x.cam, pos.part === 'main' && !inClip ? src / 1000 : null, sp, play && mainActive && !inClip);
    syncEl(x.mic, e.audio.micMuted ? null : audT, sp, play && mainActive, e.audio.micVolume);
    syncEl(x.sys, e.audio.systemMuted ? null : audT, sp, play && mainActive, e.audio.systemVolume);
    const m = e.music;
    if (x.music && m?.path) {
      const d = x.music.duration || 1;
      const t = out / 1000;
      const target = m.loop ? t % d : t;
      let vol = m.volume;
      if (m.ducking && play && audT != null && speechRef.current) {
        const i = Math.floor(src / speechRef.current.hopMs);
        if (speechRef.current.act[i]) vol *= 1 - m.duckAmount;
      }
      syncEl(x.music, target, rate, play, vol);
    }
    const intro = introMs(e);
    for (const el of x.voices) {
      const clip = e.voiceovers?.find((c) => c.id === el.dataset.vo);
      syncEl(el, clip ? (out - intro - clip.at) / 1000 : null, rate, play, clip?.volume ?? 1);
    }
    for (const el of x.ovs) {
      const clip = e.overlays?.find((c) => c.id === el.dataset.ov);
      const local = pos.part === 'main' ? pos.local : -1;
      const inside = clip && local >= clip.start && local < clip.end;
      syncEl(el, inside ? ((clip!.offset ?? 0) + local - clip!.start) / 1000 : null, rate, play && !!inside);
    }
    return { pos, src };
  };

  const seekOut = useCallback((out: number) => {
    const tot = programDuration(editRef.current);
    out = Math.max(0, Math.min(tot, out));
    outRef.current = out;
    clockRef.current = { perf: performance.now(), out };
    syncAll(out, playingRef.current);
    dirtyRef.current = true;
    setOverlayTick((x) => x + 1);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const seekMain = useCallback((mainOut: number) => seekOut(introMs(editRef.current) + mainOut), [seekOut]);
  const seekSrc = useCallback((src: number) => { const o = srcToOut(editRef.current.segments, src); if (o != null) seekMain(o); }, [seekMain]);

  const play = useCallback(() => {
    if (outRef.current >= programDuration(editRef.current) - 30) outRef.current = 0;
    playingRef.current = true; setPlaying(true);
    clockRef.current = { perf: performance.now(), out: outRef.current };
    syncAll(outRef.current, true);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const pause = useCallback(() => {
    playingRef.current = false; setPlaying(false);
    syncAll(outRef.current, false);
    setOverlayTick((x) => x + 1);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  const toggle = () => (playingRef.current ? pause() : play());
  const setRate = (r: number) => {
    clockRef.current = { perf: performance.now(), out: outRef.current };
    rateRef.current = r; setRateState(r);
    syncAll(outRef.current, playingRef.current);
  };
  const toggleFullscreen = () => { if (document.fullscreenElement) document.exitFullscreen().catch(() => {}); else centerRef.current?.requestFullscreen().catch(() => {}); };

  // ---------- render loop ----------
  useEffect(() => {
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      if (document.hidden) return; // low CPU: nothing to draw while minimised/hidden
      const v = videoRef.current, c = canvasRef.current;
      if (!v || !c) return;
      const e = editRef.current;
      const total = programDuration(e);
      let pos: ProgramPos, src: number;
      if (playingRef.current) {
        let out = clockRef.current.out + (performance.now() - clockRef.current.perf) * rateRef.current;
        if (out >= total) { out = total; outRef.current = out; pause(); }
        outRef.current = out;
        ({ pos, src } = syncAll(out, playingRef.current));
        dirtyRef.current = true;
      } else {
        pos = resolveProgram(e, outRef.current);
        src = pos.part === 'main' ? pos.src : 0;
      }
      const intro = introMs(e);
      const mainT = Math.max(0, Math.min(outputDuration(e.segments), outRef.current - intro));
      if (playheadRef.current) {
        playheadRef.current.style.left = `${TL_LABEL_W + (mainT / 1000) * (ppsRef.current ?? 60)}px`;
        playheadRef.current.dataset.out = String(mainT);
        const b = playheadRef.current.firstElementChild; if (b) b.textContent = fmtTime(mainT, true);
      }
      if (timeRef.current) timeRef.current.textContent = fmtTime(outRef.current, true);
      if (totRef.current) totRef.current.textContent = ` / ${fmtTime(total, true)}`;
      if (!dirtyRef.current) return;
      dirtyRef.current = false;
      const ctx = c.getContext('2d', { alpha: false })!;
      const logo = logoRef.current;
      const logoSize = logo ? { w: logo.width, h: logo.height } : undefined;
      if (pos.part !== 'main') {
        const card = pos.part === 'intro' ? e.brand!.intro : e.brand!.outro;
        renderTitleCard(ctx, c.width, c.height, e, card, e.brand!, pos.progress, logo, logoSize);
        return;
      }
      const s = selRef.current;
      const editing = !playingRef.current && s && (s.type === 'zoom' || s.type === 'annotation');
      const renderEdit = editing ? { ...e, zooms: [] as ZoomRegion[] } : e;
      const cam = camRef.current;
      let camSrc: CanvasImageSource | null = cam && cam.readyState >= 2 ? cam : null;
      if (camSrc && e.camFx && e.camFx.mode !== 'none' && fxRef.current && (fxRef.current.ready || e.camFx.mode === 'chroma')) camSrc = fxRef.current.process(camSrc, cam!.videoWidth, cam!.videoHeight, e.camFx, performance.now());
      const ovFrames: Array<{ clip: OverlayClip; source: CanvasImageSource; w: number; h: number }> = [];
      for (const clip of e.overlays ?? []) {
        if (pos.local < clip.start || pos.local >= clip.end) continue;
        if (clip.kind === 'image') { const img = ovImgRef.current.get(clip.path); if (img) ovFrames.push({ clip, source: img, w: img.width, h: img.height }); }
        else { const el = document.querySelector<HTMLVideoElement>(`video[data-ov="${clip.id}"]`); if (el && el.readyState >= 2) ovFrames.push({ clip, source: el, w: el.videoWidth, h: el.videoHeight }); }
      }
      const clipEl = pos.part === 'main' && pos.clip ? document.querySelector<HTMLVideoElement>(`video[data-clip="${pos.clip}"]`) : null;
      const clipDef = clipById(e, pos.part === 'main' ? pos.clip : undefined);
      lastRender.current = renderFrame({
        ctx, width: c.width, height: c.height, edit: editForClipFrame(renderEdit, pos.part === 'main' ? pos.clip : undefined),
        videoW: clipEl?.videoWidth || clipDef?.width || v.videoWidth || file.videoSize.width,
        videoH: clipEl?.videoHeight || clipDef?.height || v.videoHeight || file.videoSize.height,
        frame: clipEl ? (clipEl.readyState >= 2 ? clipEl : null) : (v.readyState >= 2 ? v : null),
        webcam: pos.part === 'main' && pos.clip ? null : camSrc, webcamW: cam?.videoWidth ?? 0, webcamH: cam?.videoHeight ?? 0,
        tSrc: src, track: pos.part === 'main' && pos.clip ? null : trackRef.current, clicks: pos.part === 'main' && pos.clip ? [] : (tel?.clicks ?? []), cursorMapped: !(pos.part === 'main' && pos.clip) && !!tel?.cursorMapped,
        bgImage: bgRef.current, bgImageSize: bgRef.current ? { w: bgRef.current.width, h: bgRef.current.height } : undefined,
        overlays: ovFrames, logo, logoSize, reframe: previewShorts, tMain: pos.local, keyCombos: combosRef.current,
        cursorSamples: tel?.samples, cursorImage: cursorImgRef.current, cursorTypes: (tel as any)?.cursorTypes,
      });
      if (zoomChipRef.current && lastRender.current) zoomChipRef.current.textContent = `${lastRender.current.zoom.scale.toFixed(1)}×`;
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [previewShorts]);

  // redraw when the video finished seeking
  useEffect(() => {
    const v = videoRef.current, c = camRef.current;
    const mark = () => { dirtyRef.current = true; };
    v?.addEventListener('seeked', mark); v?.addEventListener('loadeddata', mark);
    c?.addEventListener('seeked', mark); c?.addEventListener('loadeddata', mark);
    return () => { v?.removeEventListener('seeked', mark); v?.removeEventListener('loadeddata', mark); c?.removeEventListener('seeked', mark); c?.removeEventListener('loadeddata', mark); };
  }, []);
  useEffect(() => { dirtyRef.current = true; }, [sel]);

  // ---------- actions ----------
  const mainOut = () => Math.max(0, Math.min(outputDuration(editRef.current.segments), outRef.current - introMs(editRef.current)));
  const curSrc = () => outToSrc(editRef.current.segments, mainOut()).src;
  const split = () => commit({ ...editRef.current, segments: splitAt(editRef.current.segments, mainOut()) });
  const freeze = () => commit({ ...editRef.current, segments: addFreeze(editRef.current.segments, mainOut(), 2000) });
  const addChapter = () => {
    const e = editRef.current;
    const n = (e.chapters?.length ?? 0) + 1;
    const ch = { id: newId('chap'), at: Math.round(curSrc()), title: `Chapter ${n}` };
    commit({ ...e, chapters: [...(e.chapters ?? []), ch].sort((a, b) => a.at - b.at) });
    setSel({ type: 'chapter', id: ch.id }); setTab('chapters');
  };
  const addOverlay = async () => {
    const path = await api.openMediaDialog('overlay');
    if (!path) return;
    const kind: OverlayClip['kind'] = /\.(png|jpe?g|webp|gif|svg)$/i.test(path) ? 'image' : 'video';
    let len = 4000;
    if (kind === 'video') { try { const info = await probeVideo(path); len = Math.max(500, info.durationMs); } catch { /* */ } }
    const at = mainOut();
    const clip: OverlayClip = { id: newId('ov'), kind, path, start: Math.round(at), end: Math.round(Math.min(outputDuration(editRef.current.segments), at + len)), offset: 0, mode: 'pip', x: 0.78, y: 0.26, w: 0.32, opacity: 1, radius: 16 };
    commit({ ...editRef.current, overlays: [...(editRef.current.overlays ?? []), clip] });
    selectItem({ type: 'overlay', id: clip.id });
  };
  const importClip = async () => {
    const path = await api.openVideoDialog();
    if (!path) return;
    try {
      const info = await probeVideo(path);
      if (!info.durationMs) throw new Error('empty');
      const name = path.replace(/^.*[\\/]/, '');
      commit(appendClip(editRef.current, { path, name, durationMs: info.durationMs, width: info.width, height: info.height }));
      toast(L(`Clip added at the end: ${name}`, `শেষে ক্লিপ যোগ হলো: ${name}`));
      seekMain(outputDuration(editRef.current.segments) - info.durationMs);
    } catch { toast(L('Could not read that video', 'ওই ভিডিওটা পড়া গেল না')); }
  };
  const rangeOfSel = (s: NonNullable<Sel>): { start: number; end: number } | null => {
    const e = editRef.current;
    const lists: Record<string, Array<{ id: string; start: number; end: number }> | undefined> = { zoom: e.zooms, annotation: e.annotations, spot: e.spotlights, crange: e.cursorRanges, tpl: e.templates, camlayout: e.camLayouts, fx: e.fx, caption: e.captions };
    if (s.type === 'segment') { const g = e.segments.find((x) => x.id === s.id); return g && !g.freeze ? { start: g.srcStart, end: g.srcEnd } : null; }
    return lists[s.type]?.find((x) => x.id === s.id) ?? null;
  };
  const rippleSel = (s0?: NonNullable<Sel>) => {
    const s = s0 ?? selRef.current; if (!s) return;
    const r = rangeOfSel(s); if (!r) { deleteSel(); return; }
    if (s.type === 'segment') { commit({ ...editRef.current, segments: deleteSegment(editRef.current.segments, s.id) }); setSel(null); return; }
    const e = rippleDelete(editRef.current, r.start, r.end);
    commit(deleteMany(e, [s])); setSel(null); toast(t('del') + ' · ripple');
  };
  const addMarkerAt = (src: number) => { const r = addMarker(editRef.current, src); commit(r.edit); toast('Marker'); };
  const deleteSel = () => {
    if (multiRef.current.length) { commit(deleteMany(editRef.current, multiRef.current)); setMulti([]); setSel(null); return; }
    const s = selRef.current, e = editRef.current;
    if (!s && zoomSelAllRef.current) { commit({ ...e, zooms: [] }); setZoomSelAll(false); return; }
    if (!s) return;
    if (s.type === 'segment') commit({ ...e, segments: deleteSegment(e.segments, s.id) });
    if (s.type === 'zoom') commit({ ...e, zooms: e.zooms.filter((z) => z.id !== s.id) });
    if (s.type === 'annotation') commit({ ...e, annotations: e.annotations.filter((a) => a.id !== s.id) });
    if (s.type === 'overlay') commit({ ...e, overlays: (e.overlays ?? []).filter((a) => a.id !== s.id) });
    if (s.type === 'voice') commit({ ...e, voiceovers: (e.voiceovers ?? []).filter((a) => a.id !== s.id) });
    if (s.type === 'caption') commit({ ...e, captions: (e.captions ?? []).filter((a) => a.id !== s.id) });
    if (s.type === 'chapter') commit({ ...e, chapters: (e.chapters ?? []).filter((a) => a.id !== s.id) });
    if (s.type === 'spot') commit({ ...e, spotlights: (e.spotlights ?? []).filter((a) => a.id !== s.id) });
    if (s.type === 'crange') commit({ ...e, cursorRanges: (e.cursorRanges ?? []).filter((a) => a.id !== s.id) });
    if (s.type === 'tpl') commit({ ...e, templates: (e.templates ?? []).filter((a) => a.id !== s.id) });
    if (s.type === 'camlayout') commit({ ...e, camLayouts: (e.camLayouts ?? []).filter((a) => a.id !== s.id) });
    if (s.type === 'transition') commit({ ...e, transitions: (e.transitions ?? []).filter((a) => a.id !== s.id) });
    if (s.type === 'fx') commit({ ...e, fx: (e.fx ?? []).filter((a) => a.id !== s.id) });
    if (s.type === 'marker') commit({ ...e, markers: (e.markers ?? []).filter((a) => a.id !== s.id) });
    setSel(null);
  };
  const selectItem = (s: Sel) => {
    setSel(s); if (multiRef.current.length) setMulti([]);
    if (s) setTab('selection');
    if (s && ['annotation', 'zoom', 'spot', 'crange', 'tpl', 'camlayout', 'fx'].includes(s.type)) {
      const e = editRef.current;
      const lists: Record<string, Array<{ id: string; start: number; end: number }>> = { zoom: e.zooms, annotation: e.annotations, spot: e.spotlights ?? [], crange: e.cursorRanges ?? [], tpl: e.templates ?? [], camlayout: e.camLayouts ?? [], fx: e.fx ?? [] };
      const item = lists[s.type].find((a) => a.id === s.id);
      const src = curSrc();
      if (item && (src < item.start || src > item.end)) { const o = srcToOut(e.segments, Math.min(item.end, item.start + 600)); if (o != null) seekMain(o); }
    }
  };
  const addZoom = () => {
    const src = curSrc();
    const c = trackRef.current ? trackAt(trackRef.current, src) : null;
    const z = normalizeRegion({ id: newId('zoom'), start: src, end: src + 2500, depth: 2, focus: c ?? { x: 0.5, y: 0.5 }, followCursor: false }, durationMs);
    commit({ ...editRef.current, zooms: [...editRef.current.zooms, z] });
    selectItem({ type: 'zoom', id: z.id });
  };
  const addAnnotation = (kind: Annotation['kind']) => {
    const src = curSrc();
    const base = { id: newId('note'), kind, start: src, end: Math.min(durationMs, src + 3000) };
    const a: Annotation = kind === 'text'
      ? { ...base, x: 0.06, y: 0.06, w: 0.3, h: 0.1, text: t('text') === 'Text' ? 'Click here ✨' : 'এখানে ক্লিক করুন ✨', color: '#ffc94a', fontSize: 44 }
      : kind === 'arrow'
        ? { ...base, x: 0.3, y: 0.3, w: 0, h: 0, x2: 0.45, y2: 0.45, color: '#ff8a3d' }
        : { ...base, x: 0.4, y: 0.4, w: 0.2, h: 0.12, color: '#000000', blurMode: 'blur', strength: 0.6 };
    commit({ ...editRef.current, annotations: [...editRef.current.annotations, a] });
    setSel({ type: 'annotation', id: a.id }); setTab('selection');
  };

  // keyboard
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.code === 'Space') { e.preventDefault(); toggle(); }
      else if (e.ctrlKey && e.key.toLowerCase() === 'z' && !e.shiftKey) { e.preventDefault(); undo(); }
      else if (e.ctrlKey && (e.key.toLowerCase() === 'y' || (e.key.toLowerCase() === 'z' && e.shiftKey))) { e.preventDefault(); redo(); }
      else if (e.ctrlKey && e.key.toLowerCase() === 's') { e.preventDefault(); save(); toast(t('saved')); }
      else if ((e.key === 'Delete' || e.key === 'Backspace') && e.shiftKey) { e.preventDefault(); rippleSel(); }
      else if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); deleteSel(); }
      else if (e.key === '?') { e.preventDefault(); setShowKeys((v) => !v); }
      else if (e.key.toLowerCase() === 'b' && !e.ctrlKey) addMarkerAt(curSrc());
      else if (e.key === '[' || e.key === ']') { const m = nextMarker(editRef.current, curSrc(), e.key === ']' ? 1 : -1); if (m != null) seekSrc(m); }
      else if (e.key.toLowerCase() === 'n' && !e.ctrlKey) setSnap((v) => !v);
      else if (e.key.toLowerCase() === 's' && !e.ctrlKey) split();
      else if (e.key.toLowerCase() === 'f' && !e.ctrlKey) freeze();
      else if (e.key.toLowerCase() === 'm' && !e.ctrlKey) addChapter();
      else if (e.key.toLowerCase() === 'z' && !e.ctrlKey && !e.altKey) addZoom();
      else if (e.key === 'ArrowLeft') seekOut(outRef.current - (e.shiftKey ? 5000 : 1000 / 30));
      else if (e.key === 'ArrowRight') seekOut(outRef.current + (e.shiftKey ? 5000 : 1000 / 30));
      else if (e.ctrlKey && e.key.toLowerCase() === 'a') { e.preventDefault(); setZoomSelAll(true); setTab('selection'); setSel(null); }
      else if (e.key === 'Home') seekOut(0);
      else if (e.key === 'Escape') { setSel(null); setMulti([]); setShowKeys(false); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ---------- overlays (edit handles on the preview) ----------
  const cssScale = box.w / cw;
  const unzoomed: ZoomState = { scale: 1, cx: 0.5, cy: 0.5, amount: 0 };
  // the real content rect from the last frame (camera layouts / device frames move it); fallback before the first frame
  const layoutRect = (!previewShorts && lastRender.current?.rect) || computeLayout(cw, ch, edit, file.videoSize.width || 16, file.videoSize.height || 9);
  const toCss = (p: { x: number; y: number }) => { const q = videoToCanvas(unzoomed, layoutRect, p.x, p.y); return { x: q.x * cssScale, y: q.y * cssScale }; };
  const fromCss = (x: number, y: number) => canvasToVideo(unzoomed, layoutRect, x / cssScale, y / cssScale);
  const overlayDrag = (e: React.PointerEvent, onMove: (dxV: number, dyV: number) => void, key: string) => {
    e.stopPropagation(); e.preventDefault();
    const el = e.currentTarget as HTMLElement;
    el.setPointerCapture(e.pointerId);
    const sx = e.clientX, sy = e.clientY;
    const mv = (ev: PointerEvent) => {
      const a = fromCss(0, 0), b = fromCss(ev.clientX - sx, ev.clientY - sy);
      onMove(b.x - a.x, b.y - a.y);
    };
    const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); };
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up);
    void key;
  };
  const clamp01 = (v: number) => Math.max(0, Math.min(1, v));

  let overlay: React.ReactNode = null;
  if (!playing && sel) {
    if (sel.type === 'zoom') {
      const z = edit.zooms.find((x) => x.id === sel.id);
      if (z && !z.followCursor) {
        const half = 0.5 / z.depth;
        const fx = Math.max(half, Math.min(1 - half, z.focus.x)), fy = Math.max(half, Math.min(1 - half, z.focus.y));
        const a = toCss({ x: fx - half, y: fy - half }), b = toCss({ x: fx + half, y: fy + half });
        const c = toCss(z.focus);
        const orig = { ...z.focus };
        const moveFocus = (e: React.PointerEvent) => overlayDrag(e, (dx, dy) => {
          commit({ ...editRef.current, zooms: editRef.current.zooms.map((x) => (x.id === z.id ? { ...x, auto: false, focus: { x: clamp01(orig.x + dx), y: clamp01(orig.y + dy) } } : x)) }, 'focus-' + z.id);
        }, 'focus');
        overlay = <>
          <div className="handle" style={{ left: a.x, top: a.y, width: b.x - a.x, height: b.y - a.y, borderColor: 'var(--orange)' }} onPointerDown={moveFocus} />
          <div className="cross" style={{ left: c.x, top: c.y }} onPointerDown={moveFocus} />
        </>;
      }
    } else if (sel.type === 'annotation') {
      const an = edit.annotations.find((x) => x.id === sel.id);
      const src = curSrc();
      if (an && src >= an.start && src <= an.end) {
        const upd = (patch: Partial<Annotation>) => commit({ ...editRef.current, annotations: editRef.current.annotations.map((x) => (x.id === an.id ? { ...x, ...patch } : x)) }, 'move-' + an.id);
        if (an.kind === 'arrow') {
          const p0 = toCss({ x: an.x, y: an.y }), p1 = toCss({ x: an.x2 ?? an.x, y: an.y2 ?? an.y });
          const o = { x: an.x, y: an.y, x2: an.x2 ?? an.x, y2: an.y2 ?? an.y };
          overlay = <>
            <div className="dot-h" style={{ left: p0.x, top: p0.y }} onPointerDown={(e) => overlayDrag(e, (dx, dy) => upd({ x: clamp01(o.x + dx), y: clamp01(o.y + dy) }), 'a0')} />
            <div className="dot-h" style={{ left: p1.x, top: p1.y, background: 'var(--orange)' }} onPointerDown={(e) => overlayDrag(e, (dx, dy) => upd({ x2: clamp01(o.x2 + dx), y2: clamp01(o.y2 + dy) }), 'a1')} />
          </>;
        } else {
          let w: number, h: number, p: { x: number; y: number };
          let o = { x: an.x, y: an.y, w: an.w, h: an.h };
          if (an.kind === 'text') {
            const c = canvasRef.current?.getContext('2d');
            const bx = c ? textBox(c, an, cw, ch, refScale(cw, ch)) : { w: 200, h: 60 };
            p = { x: an.x * box.w, y: an.y * box.h };
            w = bx.w * cssScale; h = bx.h * cssScale;
          } else { p = toCss({ x: an.x, y: an.y }); const q = toCss({ x: an.x + an.w, y: an.y + an.h }); w = q.x - p.x; h = q.y - p.y; }
          void o;
          o = { x: an.x, y: an.y, w: an.w, h: an.h };
          const moveText = (e: React.PointerEvent) => {
            e.stopPropagation(); e.preventDefault();
            const el = e.currentTarget as HTMLElement; el.setPointerCapture(e.pointerId); const sx = e.clientX, sy = e.clientY;
            const mv = (ev: PointerEvent) => upd({ x: clamp01(o.x + (ev.clientX - sx) / box.w), y: clamp01(o.y + (ev.clientY - sy) / box.h) });
            const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); };
            el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up);
          };
          overlay = (
            <div className="handle" style={{ left: p.x, top: p.y, width: w, height: h }} onPointerDown={an.kind === 'text' ? moveText : (e) => overlayDrag(e, (dx, dy) => upd({ x: clamp01(o.x + dx), y: clamp01(o.y + dy) }), 'move')}>
              {an.kind === 'blur' && <div className="grip" onPointerDown={(e) => overlayDrag(e, (dx, dy) => upd({ w: Math.max(0.02, o.w + dx), h: Math.max(0.02, o.h + dy) }), 'resize')} />}
            </div>
          );
        }
      }
    }
  }
  // v1.3: cursor path editing (path of the selected cursor range + a handle that straightens it)
  if (!playing && sel?.type === 'crange' && tel?.cursorMapped) {
    const r = edit.cursorRanges?.find((x) => x.id === sel.id);
    if (r && !r.hide) {
      const raw = cursorPath(tel.samples, r.start, r.end).map(toCss);
      const edited = cursorPath(applyCursorRanges(tel.samples, edit.cursorRanges), r.start, r.end).map(toCss);
      const a = raw[0], b = raw[raw.length - 1];
      const mid = raw[Math.floor(raw.length / 2)] ?? a;
      const chord = { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2 };
      const st = r.straighten ?? 0;
      const handle = { x: mid.x + (chord.x - mid.x) * st, y: mid.y + (chord.y - mid.y) * st };
      const full = Math.hypot(mid.x - chord.x, mid.y - chord.y) || 1;
      overlay = <>
        <svg className="cpath" width={box.w} height={box.h}>
          <path d={'M' + raw.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join('L')} className="raw" />
          <line x1={a.x} y1={a.y} x2={b.x} y2={b.y} className="chord" />
          <path d={'M' + edited.map((p) => `${p.x.toFixed(1)},${p.y.toFixed(1)}`).join('L')} className="ed" />
          <circle cx={a.x} cy={a.y} r={4} className="end" /><circle cx={b.x} cy={b.y} r={4} className="end" />
        </svg>
        <div className="dot-h" style={{ left: handle.x, top: handle.y, background: 'var(--ind)' }} data-tip="Drag toward the dashed line to straighten"
          onPointerDown={(e) => {
            e.stopPropagation(); e.preventDefault();
            const el = e.currentTarget as HTMLElement; el.setPointerCapture(e.pointerId);
            const rect = el.parentElement!.getBoundingClientRect();
            const mv = (ev: PointerEvent) => {
              const p = { x: ev.clientX - rect.left, y: ev.clientY - rect.top };
              // projection of the pointer on the mid -> chord segment = straightness
              const vx = chord.x - mid.x, vy = chord.y - mid.y;
              const k = Math.max(0, Math.min(1, ((p.x - mid.x) * vx + (p.y - mid.y) * vy) / (full * full)));
              commit({ ...editRef.current, cursorRanges: (editRef.current.cursorRanges ?? []).map((x) => (x.id === r.id ? { ...x, straighten: Math.round(k * 100) / 100 } : x)) }, 'straighten-' + r.id);
            };
            const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); };
            el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up);
          }} />
      </>;
    }
  }
  // v1.3: drag lower thirds / callouts on the preview
  if (!playing && sel?.type === 'tpl') {
    const it = edit.templates?.find((x) => x.id === sel.id);
    const src = curSrc();
    if (it && it.kind !== 'title' && src >= it.start && src <= it.end) {
      const o = { x: it.x, y: it.y };
      overlay = <div className="handle" style={{ left: it.x * box.w - 8, top: it.y * box.h - 40 * (box.h / 1080) - 8, width: Math.max(60, box.w * 0.28), height: Math.max(30, 120 * (box.h / 1080)) }}
        onPointerDown={(e) => {
          e.stopPropagation(); e.preventDefault();
          const el = e.currentTarget as HTMLElement; el.setPointerCapture(e.pointerId); const sx = e.clientX, sy = e.clientY;
          const mv = (ev: PointerEvent) => commit({ ...editRef.current, templates: (editRef.current.templates ?? []).map((x) => (x.id === it.id ? { ...x, x: clamp01(o.x + (ev.clientX - sx) / box.w), y: clamp01(o.y + (ev.clientY - sy) / box.h) } : x)) }, 'tplmove-' + it.id);
          const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); };
          el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up);
        }} />;
    }
  }
  // webcam bubble drag (whenever paused and nothing else is being edited)
  let camHandle: React.ReactNode = null;
  if (!playing && media.webcam && edit.webcam.show && !overlay && layoutAt(edit.camLayouts, curSrc()).to === 'pip' && layoutAt(edit.camLayouts, curSrc()).from === 'pip') {
    const wc = edit.webcam;
    const d = wc.size * box.h * (wc.shrinkOnZoom ? 1 - 0.35 * (lastRender.current?.zoom.amount ?? 0) : 1);
    const w = wc.shape === 'circle' ? d : d * 1.333;
    const o = { x: wc.x, y: wc.y };
    camHandle = <div style={{ position: 'absolute', left: wc.x * box.w - w / 2, top: wc.y * box.h - d / 2, width: w, height: d, cursor: 'move', borderRadius: wc.shape === 'circle' ? '50%' : 12 }}
      onPointerDown={(e) => {
        e.preventDefault(); const el = e.currentTarget; el.setPointerCapture(e.pointerId); const sx = e.clientX, sy = e.clientY;
        const mv = (ev: PointerEvent) => commit({ ...editRef.current, webcam: { ...editRef.current.webcam, x: clamp01(o.x + (ev.clientX - sx) / box.w), y: clamp01(o.y + (ev.clientY - sy) / box.h) } }, 'cammove');
        const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); };
        el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up);
      }} />;
  }
  void overlayTick;

  // ---------- export media ----------
  const getMedia = useCallback(async (): Promise<ExportMedia> => ({
    screenPath: media.screen, webcamPath: media.webcam, micPath: media.mic, systemPath: media.system,
    videoW: videoRef.current?.videoWidth || file.videoSize.width, videoH: videoRef.current?.videoHeight || file.videoSize.height,
    telemetry: tel, bgImage: bgRef.current, logo: logoRef.current,
  }), [media, file.videoSize, tel]);

  // self-test bridge
  useEffect(() => {
    testBridge.editor = {
      seekOut, select: selectItem, getEdit: () => editRef.current, getMedia, commit,
      waitReady: () => new Promise<void>((res) => { const v = videoRef.current!; if (v.readyState >= 2) res(); else { v.addEventListener('loadeddata', () => res(), { once: true }); setTimeout(res, 8000); } }),
      videoState: () => { const v = videoRef.current!; return { readyState: v.readyState, w: v.videoWidth, h: v.videoHeight, err: v.error?.message ?? v.error?.code ?? null, src: v.currentSrc.slice(-40) }; },
      setTab, openExport: () => setShowExport(true), closeExport: () => setShowExport(false), setRate,
      sampleCursor: (tt: number) => (tel ? sampleAt(tel.samples, tt) : null),
      seekSrc, getTab: () => tab, undo, redo, combos: () => combosRef.current, telemetry: () => tel,
      reloadSettings: async () => setAppSettings(await api.getSettings()),
      lastRender: () => lastRender.current,
      getMulti: () => multiRef.current, setMulti, deleteSel, rippleSel, addMarkerAt, setShowKeys, setSnap, getSnap: () => snap, setPreviewShorts,
    };
    return () => { testBridge.editor = null; };
  });

  const canUndo = hist.current.canUndo, canRedo = hist.current.canRedo;
  const exportNow = () => { pause(); setShowExport(true); };
  const crumb = (
    <div className="crumb">
      <span className="link" onClick={onHome}>{t('projects')}</span><Icon n="chevr" s={12} /><b title={project.path}>{file.name}</b>
      <span className={'chip ' + (saved ? 'ok' : 'warn')} style={{ marginLeft: 6 }}><i className="dot" />{saved ? t('saved') : t('unsaved')}</span>
    </div>
  );
  const actions = (
    <>
      <button className="btn ghost icon" onClick={undo} disabled={!canUndo} data-tip={t('undo') + ' · Ctrl+Z'}><Icon n="undo" s={14} /></button>
      <button className="btn ghost icon" onClick={redo} disabled={!canRedo} data-tip={t('redo') + ' · Ctrl+Y'}><Icon n="redo" s={14} /></button>
      <button className="btn" onClick={() => { save(); toast(t('saved')); }}><Icon n="save" s={14} />{t('save')}</button>
      <button className="btn accent" style={{ padding: '0 16px' }} onClick={exportNow}><Icon n="export" s={14} />{t('exportVideo')}</button>
    </>
  );
  const toolBtn = (icon: string, label: string, onClick: () => void, tip?: string, extra?: { disabled?: boolean; sel?: boolean }) => (
    <button className={'btn' + (extra?.sel ? ' sel' : '')} onClick={onClick} disabled={extra?.disabled} data-tip={tip}><Icon n={icon} s={14} />{label}</button>
  );
  return (
    <div className="editor">
      {tbLeft ? createPortal(crumb, tbLeft) : null}
      {tbRight ? createPortal(actions, tbRight) : null}
      <section className="center" ref={centerRef}>
        <div className="toolbar">
          {toolBtn('scissors', t('split'), split, 'S')}
          {toolBtn('trash', t('del'), deleteSel, 'Del', { disabled: !sel && !zoomSelAll })}
          <span className="sep" />
          {toolBtn('zoom', t('addZoom'), addZoom, t('addZoomTip') + ' · Z', { sel: sel?.type === 'zoom' })}
          {toolBtn('type', t('addText'), () => addAnnotation('text'))}
          {toolBtn('arrow', t('addArrow'), () => addAnnotation('arrow'))}
          {toolBtn('blur', t('addBlur'), () => addAnnotation('blur'))}
          {toolBtn('snow', t('freeze'), freeze, 'F')}
          {toolBtn('image', t('media'), addOverlay)}
          {toolBtn('film', L('Add clip', 'ক্লিপ যোগ'), importClip, L('Append a video file after the recording', 'রেকর্ডিংয়ের পরে একটি ভিডিও ফাইল যোগ করুন'))}
          {toolBtn('flag', t('chapter'), addChapter, 'M')}
          <span className="sep" />
          {toolBtn('phone', edit.vertical?.enabled ? edit.vertical.aspect : 'TikTok 9:16', () => { if (!editRef.current.vertical?.enabled) commit(convertToVertical(editRef.current)); setPreviewShorts(false); setTab('vertical'); dirtyRef.current = true; }, 'Convert to TikTok / Reels / Shorts (9:16)', { sel: !!edit.vertical?.enabled })}
        </div>
        <div className="preview-wrap" ref={wrapRef}>
          <div className="preview-box" style={{ width: box.w, height: box.h }}>
            <canvas ref={canvasRef} width={cw} height={ch} onClick={() => { if (!sel) toggle(); }} />
            <div className="overlay" style={{ pointerEvents: overlay || camHandle ? 'auto' : 'none' }} onPointerDown={(e) => { if (e.target === e.currentTarget) setSel(null); }}>{overlay}{camHandle}</div>
            {edit.vertical?.enabled && edit.vertical.safeZones && edit.look.aspect === '9:16' && <div className="safezones">{SAFE_ZONES[edit.vertical.platform].blocked.map((z, i) => <div key={i} className="sz" style={{ left: `${z.x * 100}%`, top: `${z.y * 100}%`, width: `${z.w * 100}%`, height: `${z.h * 100}%` }}><span>{z.label}</span></div>)}</div>}
            <div className="stage-chips">
              {(edit.zooms.length > 0) && <span className="chip"><Icon n="zoom" s={12} /><span ref={zoomChipRef}>1.0×</span></span>}
              <span className="chip">{previewShorts ? '9:16' : edit.look.aspect} · {file.videoSize.height || 1080}p{edit.vertical?.enabled ? ' · ' + edit.vertical.mode : ''}</span>
            </div>
          </div>
        </div>
        <div className="transport" style={{ width: Math.max(box.w, 520) }}>
          <div className="time"><span ref={timeRef}>0:00.0</span><span className="tot" ref={totRef} /></div>
          <div className="tp">
            <button className="btn ghost icon" onClick={() => seekOut(0)} data-tip={t('toStart') + ' · Home'}><Icon n="back" s={14} /></button>
            <button className="playbtn" onClick={toggle} aria-label={t('play')} data-tip={t('play') + ' · Space'}><Icon n={playing ? 'pause' : 'play'} s={18} style={playing ? undefined : { marginLeft: 2 }} /></button>
            <button className="btn ghost icon" onClick={() => seekOut(programDuration(editRef.current))} data-tip={t('toEnd')}><Icon n="fwd" s={14} /></button>
          </div>
          <div className="seg inline" data-tip={t('playbackSpeed')}>
            {[0.5, 1, 2].map((r) => <button key={r} className={rate === r ? 'active' : ''} onClick={() => setRate(r)}>{r}×</button>)}
          </div>
          <button className="btn ghost icon" onClick={toggleFullscreen} data-tip={t('fullscreenPrev')}><Icon n="full" s={14} /></button>
        </div>
        <video ref={videoRef} crossOrigin="anonymous" src={mediaUrl(media.screen)} muted playsInline preload="auto" style={{ display: 'none' }} />
        {media.webcam && <video ref={camRef} crossOrigin="anonymous" src={mediaUrl(media.webcam)} muted playsInline preload="auto" style={{ display: 'none' }} />}
        {media.mic && <audio ref={micRef} crossOrigin="anonymous" src={mediaUrl(media.mic)} preload="auto" />}
        {media.system && <audio ref={sysRef} crossOrigin="anonymous" src={mediaUrl(media.system)} preload="auto" />}
        {edit.music?.path && <audio ref={musicRef} crossOrigin="anonymous" src={mediaUrl(edit.music.path)} preload="auto" loop={edit.music.loop} />}
        {(edit.voiceovers ?? []).map((v) => <audio key={v.id} data-vo={v.id} crossOrigin="anonymous" src={mediaUrl(v.path)} preload="auto" />)}
        {(edit.clips ?? []).map((c) => <video key={c.id} data-clip={c.id} crossOrigin="anonymous" src={mediaUrl(c.path)} playsInline preload="auto" style={{ display: 'none' }} />)}
        {(edit.overlays ?? []).filter((o) => o.kind === 'video').map((o) => <video key={o.id} data-ov={o.id} crossOrigin="anonymous" src={mediaUrl(o.path)} muted playsInline preload="auto" style={{ display: 'none' }} />)}
      </section>
      <Inspector tab={tab} setTab={setTab} edit={edit} onChange={commit} sel={sel} setSel={setSel} durationMs={durationMs} telemetry={tel}
        hasWebcam={!!media.webcam} hasMic={!!media.mic} hasSystem={!!media.system} onSettings={setAppSettings} onAddOverlay={addOverlay} onImportClip={importClip}
        ctx={{ edit, onChange: commit, sel, setSel, select: selectItem, durationMs, telemetry: tel, projectDir: project.dir, projectName: file.name, media, settings: appSettings, toast, mainOut, curSrc, zoomSelAll, setZoomSelAll, seekSrc }} />
      <Timeline edit={edit} durationMs={durationMs} sel={sel} onSelect={selectItem} onSeek={seekMain} onChange={commit} playheadRef={playheadRef as any} pxPerSecRef={ppsRef as any}
        thumbUrl={mediaUrl(joinPath(project.dir, 'thumb.jpg')) + '?v=' + thumbVer} screenName={file.media.screen.replace(/^.*[\\/]/, '')} wave={wave} hasWebcam={!!media.webcam}
        snap={snap} setSnap={setSnap} multi={multi} onMulti={(s) => { setMulti((m) => { const base = m.length ? m : (selRef.current ? [selRef.current] : []); return toggleInSelection(base, s); }); }} onShortcuts={() => setShowKeys(true)}
        actions={{ splitAt: (o) => commit({ ...editRef.current, segments: splitAt(editRef.current.segments, o) }), del: (s) => { setSel(s); selRef.current = s; deleteSel(); }, ripple: (s) => rippleSel(s), addMarker: addMarkerAt, seekOut: (o) => seekMain(o) }} />
      {showKeys && <ShortcutsSheet onClose={() => setShowKeys(false)} />}
      {showExport && <ExportDialog edit={edit} getMedia={getMedia} name={file.name} onClose={() => setShowExport(false)} hardware={appSettings?.recording.lowCpu ?? true} settings={appSettings} />}
      {totalOut <= 0 && <div className="busy">{t('loading')}</div>}
    </div>
  );
}
