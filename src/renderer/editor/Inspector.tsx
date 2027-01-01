import { useEffect, useRef, useState, type ReactNode } from 'react';
import type { Annotation, Aspect, CursorStyle, EditState, ZoomRegion, Telemetry } from '../../core/types';
import { GRADIENTS, gradientCss } from '../../core/gradients';
import { setSpeed, deleteSegment, segOutLen } from '../../core/timeline';
import { autoZoom, normalizeRegion } from '../../core/zoom';
import { defaultEdit } from '../../core/defaults';
import { api, fmtTime } from '../api';
import { useT } from '../i18n';
import { Icon } from '../icons';
import { Switch } from '../views/Recorder';
import type { Sel } from './Timeline';
import { ZoomTools, CaptionsPanel, AudioPanel, BrandPanel, ChaptersPanel, OverlayPanel, VoicePanel, CaptionItemPanel, type PanelCtx } from './Panels';
import type { AppSettings } from '../api';
import { TranscriptPanel, EffectsPanel, TemplatesPanel, CameraLayoutSection, ChromaControls, SpotPanel, CursorRangePanel, TemplateItemPanel, CamLayoutPanel, TransitionPanel } from './Panels13';
import { useL } from '../L';
import { Sec, StylePresetsPanel, BackgroundPanel, VerticalPanel, CursorGalleryPanel, FxGalleryPanel, FxItemPanel, TemplateBrowserPanel, MediaBinPanel } from './Panels14';

export type ITab = 'selection' | 'look' | 'cursor' | 'camera' | 'audio' | 'captions' | 'brand' | 'chapters' | 'transcript' | 'effects' | 'templates' | 'style' | 'vertical' | 'zoom' | 'fx13' | 'media';

interface Props {
  tab: ITab;
  setTab: (t: ITab) => void;
  edit: EditState;
  onChange: (e: EditState, key?: string) => void;
  sel: Sel;
  setSel: (s: Sel) => void;
  durationMs: number;
  telemetry: Telemetry | null;
  hasWebcam: boolean;
  hasMic: boolean;
  hasSystem: boolean;
  ctx: PanelCtx;
  onSettings: (s: AppSettings) => void;
  onAddOverlay?: () => void;
  onImportClip?: () => void;
}

function Slider({ label, value, min, max, step, fmt, onChange }: { label: string; value: number; min: number; max: number; step: number; fmt?: (v: number) => string; onChange: (v: number) => void }) {
  return (
    <div className="slider">
      <div className="top"><span>{label}</span><span>{fmt ? fmt(value) : value}</span></div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(parseFloat(e.target.value))} />
    </div>
  );
}
function Seg<T extends string>({ value, options, onChange }: { value: T; options: Array<[T, ReactNode]>; onChange: (v: T) => void }) {
  return <div className="seg">{options.map(([v, l]) => <button key={v} className={value === v ? 'active' : ''} onClick={() => onChange(v)}>{l}</button>)}</div>;
}
const SelHead = ({ icon, title, time, bg = 'var(--t-zoom)', fg = 'var(--t-zoom-tx)' }: { icon: string; title: string; time: string; bg?: string; fg?: string }) => (
  <div className="row" style={{ gap: 10 }}><span className="ico28" style={{ background: bg, color: fg }}><Icon n={icon} s={14} /></span><span className="lbl grow" style={{ fontSize: 13.5 }}>{title}</span><span className="chip mono" style={{ fontFamily: 'var(--mono)', fontSize: 11 }}>{time}</span></div>
);
const Row = ({ label, children }: { label: string; children: ReactNode }) => <div className="toggle"><span className="lbl">{label}</span>{children}</div>;

// v1.4: vertical icon rail with grouped, collapsible sections (nothing wraps or clips at any width / DPI),
// contextual selection panel, and a properties search across every section.
type GroupId = 'edit' | 'style' | 'camera' | 'cursor' | 'text' | 'effects' | 'templates' | 'audio' | 'export';
const GROUPS: Array<{ id: GroupId; icon: string; en: string; bn: string; tabs: ITab[] }> = [
  { id: 'edit', icon: 'target', en: 'Edit', bn: 'এডিট', tabs: ['selection', 'transcript'] },
  { id: 'style', icon: 'palette', en: 'Look', bn: 'লুক', tabs: ['style', 'look', 'vertical'] },
  { id: 'camera', icon: 'webcam', en: 'Camera', bn: 'ক্যামেরা', tabs: ['camera'] },
  { id: 'cursor', icon: 'pointer', en: 'Cursor', bn: 'কার্সর', tabs: ['cursor', 'zoom'] },
  { id: 'text', icon: 'captions', en: 'Text', bn: 'লেখা', tabs: ['captions', 'brand'] },
  { id: 'effects', icon: 'sparkles', en: 'Effects', bn: 'ইফেক্ট', tabs: ['effects', 'fx13'] },
  { id: 'templates', icon: 'layers', en: 'Templates', bn: 'টেমপ্লেট', tabs: ['templates'] },
  { id: 'audio', icon: 'wave', en: 'Audio', bn: 'অডিও', tabs: ['audio'] },
  { id: 'export', icon: 'box', en: 'Project', bn: 'প্রজেক্ট', tabs: ['chapters', 'media'] },
];
const groupOf = (t: ITab) => GROUPS.find((g) => g.tabs.includes(t)) ?? GROUPS[0];

export function Inspector(p: Props) {
  const t = useT();
  const L = useL();
  const { edit, onChange } = p;
  const look = edit.look, cur = edit.cursor, cam = edit.webcam;
  const setLook = (patch: Partial<typeof look>, key = 'look') => onChange({ ...edit, look: { ...look, ...patch } }, key);
  const setCur = (patch: Partial<typeof cur>, key = 'cursor') => onChange({ ...edit, cursor: { ...cur, ...patch } }, key);
  const setCam = (patch: Partial<typeof cam>, key = 'cam') => onChange({ ...edit, webcam: { ...cam, ...patch } }, key);
  const [q, setQ] = useState('');
  const [openMap, setOpenMap] = useState<Record<string, boolean>>({});
  const bodyRef = useRef<HTMLDivElement>(null);
  const group = groupOf(p.tab);
  useEffect(() => { bodyRef.current?.scrollTo({ top: 0 }); setOpenMap((m) => ({ ...m, [p.tab]: true })); }, [p.tab]);
  useEffect(() => { if (p.sel) setOpenMap((m) => ({ ...m, selection: true })); }, [p.sel]);
  const isOpen = (id: string) => (q ? true : openMap[id] ?? (id === p.tab || (id === 'fx13' && p.tab === 'effects')));
  const toggle = (id: string) => setOpenMap((m) => ({ ...m, [id]: !isOpen(id) }));

  const SECTIONS: Record<ITab, { title: string; icon: string; kw: string; body: () => ReactNode }> = {
    selection: { title: p.sel ? L('Selected item', 'নির্বাচিত আইটেম') : L('Selection & zoom', 'নির্বাচন ও জুম'), icon: 'target', kw: 'selection clip speed zoom segment freeze', body: () => <SelectionPanel {...p} /> },
    transcript: { title: L('Transcript editing', 'ট্রান্সক্রিপ্ট এডিট'), icon: 'type', kw: 'transcript text words cut', body: () => <TranscriptPanel {...p.ctx} seekSrc={p.ctx.seekSrc ?? (() => {})} /> },
    style: { title: L('Style presets', 'স্টাইল প্রিসেট'), icon: 'wand', kw: 'style preset modern glass neon minimal bold pastel theme', body: () => <StylePresetsPanel {...p.ctx} /> },
    look: { title: L('Background & frame', 'ব্যাকগ্রাউন্ড ও ফ্রেম'), icon: 'palette', kw: 'background gradient wallpaper mesh aurora padding radius shadow aspect frame image blur', body: () => <>
      <BackgroundPanel {...p.ctx} />
      <div className="lbl">{t('frame')}</div>
      <Slider label={t('padding')} value={look.padding} min={0} max={0.25} step={0.005} fmt={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setLook({ padding: v }, 'pad')} />
      <Slider label={t('radius')} value={look.radius} min={0} max={60} step={1} fmt={(v) => `${v}px`} onChange={(v) => setLook({ radius: v }, 'rad')} />
      <Slider label={t('shadow')} value={look.shadow} min={0} max={1} step={0.05} fmt={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setLook({ shadow: v }, 'shadow')} />
      <div className="lbl">{t('aspect')}</div>
      <div className="seg ars">{([['16:9', 22, 13], ['9:16', 10, 17], ['1:1', 15, 15], ['4:3', 18, 14], ['4:5', 13, 16]] as Array<[Aspect, number, number]>).map(([a, w, h]) => (
        <button key={a} className={look.aspect === a ? 'active' : ''} onClick={() => setLook({ aspect: a })}><span className="ar" style={{ width: w, height: h }} />{a}</button>
      ))}</div>
    </> },
    vertical: { title: L('TikTok / Reels / Shorts', 'টিকটক / রিলস / শর্টস'), icon: 'phone', kw: 'tiktok reels shorts vertical 9:16 1:1 4:5 split safe zone crop', body: () => <VerticalPanel {...p.ctx} /> },
    cursor: { title: L('Cursor', 'কার্সর'), icon: 'pointer', kw: 'cursor pointer arrow click ripple trail idle custom', body: () => <>
      {!(p.telemetry?.cursorHidden) && <div className="note">{t('cursorNote')}</div>}
      <Row label={t('showCursor')}><Switch on={cur.show} onChange={(v) => setCur({ show: v })} /></Row>
      <CursorGalleryPanel {...p.ctx} />
      <Slider label={t('size')} value={cur.size} min={0.5} max={3} step={0.05} fmt={(v) => `${v.toFixed(2)}×`} onChange={(v) => setCur({ size: v }, 'csize')} />
      <Slider label={t('smoothing')} value={cur.smoothing} min={0} max={1} step={0.05} fmt={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setCur({ smoothing: v }, 'csmooth')} />
      <Slider label={t('motionBlur')} value={cur.motionBlur} min={0} max={1} step={0.05} fmt={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setCur({ motionBlur: v }, 'cblur')} />
      <Row label={t('clickEffect') + ' · ' + t('color')}><input type="color" value={cur.clickColor} onChange={(e) => setCur({ clickColor: e.target.value }, 'ccolor')} /></Row>
      <Slider label={t('clickEffect') + ' · ' + t('size')} value={cur.clickSize} min={0.4} max={3} step={0.05} fmt={(v) => `${v.toFixed(2)}×`} onChange={(v) => setCur({ clickSize: v }, 'clsize')} />
    </> },
    zoom: { title: L('Auto-zoom', 'অটো-জুম'), icon: 'zoom', kw: 'zoom auto preset depth regenerate', body: () => <ZoomTools {...p.ctx} /> },
    camera: { title: t('camera'), icon: 'webcam', kw: 'camera webcam bubble shape mirror green screen chroma layout', body: () => (!p.hasWebcam ? <div className="note">{t('noWebcam')}</div> : <>
      <Row label={t('showWebcam')}><Switch on={cam.show} onChange={(v) => setCam({ show: v })} /></Row>
      <div className="lbl">{t('shape')}</div>
      <Seg value={cam.shape} options={[['circle', t('circle')], ['rounded', t('rounded')]]} onChange={(v) => setCam({ shape: v })} />
      <Slider label={t('size')} value={cam.size} min={0.1} max={0.5} step={0.01} fmt={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setCam({ size: v }, 'camsize')} />
      <Row label={t('shrinkOnZoom')}><Switch on={cam.shrinkOnZoom} onChange={(v) => setCam({ shrinkOnZoom: v })} /></Row>
      <Row label={t('mirror')}><Switch on={cam.mirror} onChange={(v) => setCam({ mirror: v })} /></Row>
      <div className="lbl">{t('bgEffect')}</div>
      <Seg value={edit.camFx?.mode ?? 'none'} options={[['none', t('camNone')], ['blur', t('camBlur')], ['remove', t('camRemove')], ['chroma', L('Green screen', 'গ্রিন স্ক্রিন')]]} onChange={(v) => onChange({ ...edit, camFx: { ...(edit.camFx ?? { color: '#1e1b4b', blur: 12 }), mode: v } as any })} />
      <ChromaControls {...p.ctx} />
      {edit.camFx?.mode === 'blur' && <Slider label={t('strength')} value={edit.camFx.blur} min={4} max={30} step={1} onChange={(v) => onChange({ ...edit, camFx: { ...edit.camFx!, blur: v } }, 'fxblur')} />}
      {edit.camFx?.mode === 'remove' && <Row label={t('color')}><input type="color" value={edit.camFx.color} onChange={(e) => onChange({ ...edit, camFx: { ...edit.camFx!, color: e.target.value } }, 'fxcol')} /></Row>}
      <div className="muted" style={{ fontSize: 12 }}>{t('camHint')}</div>
      <CameraLayoutSection {...p.ctx} />
    </>) },
    captions: { title: t('captions'), icon: 'captions', kw: 'captions subtitles tinyasr whisper transcribe bangla language kinetic silence', body: () => <CaptionsPanel {...p.ctx} /> },
    brand: { title: t('brand'), icon: 'brand', kw: 'brand logo intro outro title font colour', body: () => <BrandPanel {...p.ctx} onSettings={p.onSettings} /> },
    effects: { title: L('Effects library', 'ইফেক্ট লাইব্রেরি'), icon: 'sparkles', kw: 'effects grade glitch vhs grain leak vignette blur shake bars confetti spotlight magnifier lut', body: () => <FxGalleryPanel {...p.ctx} /> },
    fx13: { title: L('Spotlight, tilt, device, keys', 'স্পটলাইট, টিল্ট, ডিভাইস, কী'), icon: 'target', kw: 'spotlight tilt device frame keystrokes cursor edit', body: () => <EffectsPanel {...p.ctx} screenPath={p.ctx.media.screen} /> },
    templates: { title: L('Template library', 'টেমপ্লেট লাইব্রেরি'), icon: 'layers', kw: 'templates lower third callout title intro outro subscribe social progress transition', body: () => <TemplateBrowserPanel {...p.ctx} /> },
    audio: { title: t('audio'), icon: 'wave', kw: 'audio volume music ducking voiceover mute', body: () => <AudioPanel {...p.ctx} /> },
    chapters: { title: t('chapters'), icon: 'flag', kw: 'chapters youtube markers', body: () => <ChaptersPanel {...p.ctx} /> },
    media: { title: L('Media bin', 'মিডিয়া বিন'), icon: 'folder', kw: 'media bin files import overlay', body: () => <MediaBinPanel {...p.ctx} onAddOverlay={p.onAddOverlay} onImportClip={p.onImportClip} /> },
  };
  const ql = q.trim().toLowerCase();
  const shown: ITab[] = ql ? (Object.keys(SECTIONS) as ITab[]).filter((k) => (SECTIONS[k].title + ' ' + SECTIONS[k].kw + ' ' + k).toLowerCase().includes(ql)) : group.tabs;
  return (
    <div className="inspector v14">
      <nav className="irail" aria-label="Inspector">
        {GROUPS.map((g) => <button key={g.id} className={!ql && group.id === g.id ? 'active' : ''} onClick={() => { setQ(''); p.setTab(g.id === 'edit' && p.tab === 'transcript' ? 'transcript' : g.tabs[0]); }} title={L(g.en, g.bn)} data-group={g.id}>
          <Icon n={g.icon} s={17} /><span>{L(g.en, g.bn)}</span>
        </button>)}
      </nav>
      <div className="ipanel">
        <div className="ihead">
          <b>{ql ? L('Search results', 'খোঁজের ফল') : L(group.en, group.bn)}</b>
          <label className="isearch"><Icon n="search" s={13} /><input value={q} onChange={(e) => setQ(e.target.value)} placeholder={L('Search properties…', 'প্রপার্টি খুঁজুন…')} />{q && <button onClick={() => setQ('')}><Icon n="x" s={11} /></button>}</label>
        </div>
        <div className="ibody" ref={bodyRef}>
          {shown.map((k) => <Sec key={k} id={k} title={SECTIONS[k].title} icon={SECTIONS[k].icon} open={isOpen(k)} onToggle={(id) => { toggle(id); if (!isOpen(id) && !ql) p.setTab(id as ITab); }}>{SECTIONS[k].body()}</Sec>)}
          {ql && !shown.length && <div className="note">{L('No matching settings.', 'মিলছে এমন সেটিং নেই।')}</div>}
        </div>
      </div>
    </div>
  );
}

function SelectionPanel(p: Props) {
  const t = useT();
  const { edit, onChange, sel } = p;
  const regen = () => {
    const tel = p.telemetry;
    const zooms = tel && tel.cursorMapped ? defaultEdit(p.durationMs, tel).zooms : autoZoom([], { durationMs: p.durationMs });
    onChange({ ...edit, zooms });
  };
  if (!sel) {
    return <>
      <div className="note">{t('nothingSelected')}</div>
      {p.telemetry?.cursorMapped && <button className="btn" onClick={regen}><Icon n="sparkles" s={14} />{t('regenerate')}</button>}
      <ZoomTools {...p.ctx} />
      <div className="note" style={{ lineHeight: 1.9 }}>
        <span className="kbd">Space</span> play/pause · <span className="kbd">S</span> split · <span className="kbd">F</span> freeze · <span className="kbd">Z</span> zoom · <span className="kbd">M</span> chapter · <span className="kbd">Del</span> delete<br />
        <span className="kbd">Ctrl A</span> select all zooms · <span className="kbd">Ctrl Z</span>/<span className="kbd">Ctrl Y</span> undo/redo · <span className="kbd">Ctrl S</span> save<br />Double-click the zoom lane to add a zoom.
      </div>
    </>;
  }
  if (sel.type === 'segment') {
    const s = edit.segments.find((x) => x.id === sel.id);
    if (!s) return null;
    if (s.freeze) return <>
      <SelHead icon="snow" title={`${t('freeze')} · ${(s.holdMs! / 1000).toFixed(1)}s`} time={'@ ' + fmtTime(s.srcStart, true)} bg="var(--t-clip)" fg="var(--ind)" />
      <Slider label={t('duration')} value={(s.holdMs ?? 1000) / 1000} min={0.2} max={15} step={0.1} fmt={(v) => `${v.toFixed(1)}s`} onChange={(v) => onChange({ ...edit, segments: edit.segments.map((x) => (x.id === s.id ? { ...x, holdMs: v * 1000 } : x)) }, 'hold-' + s.id)} />
      <button className="btn danger" onClick={() => { onChange({ ...edit, segments: deleteSegment(edit.segments, s.id) }); p.setSel(null); }}><Icon n="trash" s={14} />{t('del')}</button>
    </>;
    return <>
      <SelHead icon="film" title={t('clip')} time={fmtTime(segOutLen(s), true)} bg="var(--t-clip)" fg="var(--ind)" />
      <Slider label={t('speed')} value={s.speed} min={0.25} max={4} step={0.25} fmt={(v) => `${v}×`} onChange={(v) => onChange({ ...edit, segments: setSpeed(edit.segments, s.id, v) }, 'speed-' + s.id)} />
      <div className="row" style={{ flexWrap: 'wrap' }}>{[0.5, 1, 1.5, 2, 3].map((v) => <button key={v} className={'btn small' + (s.speed === v ? ' primary' : '')} onClick={() => onChange({ ...edit, segments: setSpeed(edit.segments, s.id, v) })}>{v}×</button>)}</div>
      <button className="btn danger" disabled={edit.segments.length <= 1} onClick={() => { onChange({ ...edit, segments: deleteSegment(edit.segments, s.id) }); p.setSel(null); }}><Icon n="trash" s={14} />{t('deleteSegment')}</button>
    </>;
  }
  if (sel.type === 'overlay') return <OverlayPanel {...p.ctx} id={sel.id} />;
  if (sel.type === 'voice') return <VoicePanel {...p.ctx} id={sel.id} />;
  if (sel.type === 'caption') return <CaptionItemPanel {...p.ctx} id={sel.id} />;
  if (sel.type === 'spot') return <SpotPanel {...p.ctx} id={sel.id} />;
  if (sel.type === 'crange') return <CursorRangePanel {...p.ctx} id={sel.id} />;
  if (sel.type === 'tpl') return <TemplateItemPanel {...p.ctx} id={sel.id} />;
  if (sel.type === 'camlayout') return <CamLayoutPanel {...p.ctx} id={sel.id} />;
  if (sel.type === 'transition') return <TransitionPanel {...p.ctx} id={sel.id} />;
  if ((sel.type as string) === 'fx') return <FxItemPanel {...p.ctx} id={sel.id} />;
  if (sel.type === 'chapter') {
    const ch = edit.chapters?.find((x) => x.id === sel.id);
    if (!ch) return null;
    return <>
      <SelHead icon="flag" title={t('chapter')} time={fmtTime(ch.at, true)} bg="var(--orgt)" fg="var(--orgtx)" />
      <input value={ch.title} onChange={(e) => onChange({ ...edit, chapters: edit.chapters!.map((x) => (x.id === ch.id ? { ...x, title: e.target.value } : x)) }, 'cht-' + ch.id)} />
      <button className="btn danger" onClick={() => { onChange({ ...edit, chapters: edit.chapters!.filter((x) => x.id !== ch.id) }); p.setSel(null); }}><Icon n="trash" s={14} />{t('del')}</button>
    </>;
  }
  if (sel.type === 'zoom') {
    const z = edit.zooms.find((x) => x.id === sel.id);
    if (!z) return null;
    const upd = (patch: Partial<ZoomRegion>, key?: string) => onChange({ ...edit, zooms: edit.zooms.map((x) => (x.id === z.id ? normalizeRegion({ ...x, ...patch, auto: false }, p.durationMs) : x)) }, key);
    return <>
      <SelHead icon="zoom" title={`${z.auto ? t('autoLbl') : t('manualLbl')} ${t('zoom').toLowerCase()} · ${z.depth.toFixed(1)}×`} time={`${fmtTime(z.start, true)} → ${fmtTime(z.end, true)}`} />
      <Slider label={t('depth')} value={z.depth} min={1.25} max={4} step={0.05} fmt={(v) => `${v.toFixed(2)}×`} onChange={(v) => upd({ depth: v }, 'depth-' + z.id)} />
      <div className="row" style={{ flexWrap: 'wrap' }}>{[1.5, 2, 2.5, 3].map((v) => <button key={v} className={'btn small' + (Math.abs(z.depth - v) < 0.01 ? ' primary' : '')} onClick={() => upd({ depth: v })}>{v}×</button>)}</div>
      <div className="toggle"><span className="lbl">{t('followCursor')}</span><Switch on={z.followCursor} onChange={(v) => upd({ followCursor: v })} /></div>
      {!z.followCursor && <>
        <div className="lbl">{t('focus')}</div>
        <div className="row">
          <span className="muted">X</span><input type="number" min={0} max={100} value={Math.round(z.focus.x * 100)} style={{ width: 70 }} onChange={(e) => upd({ focus: { ...z.focus, x: (+e.target.value || 0) / 100 } })} />
          <span className="muted">Y</span><input type="number" min={0} max={100} value={Math.round(z.focus.y * 100)} style={{ width: 70 }} onChange={(e) => upd({ focus: { ...z.focus, y: (+e.target.value || 0) / 100 } })} />
        </div>
        <div className="muted" style={{ fontSize: 12 }}>{t('focusHint')}</div>
      </>}
      <button className="btn danger" onClick={() => { onChange({ ...edit, zooms: edit.zooms.filter((x) => x.id !== z.id) }); p.setSel(null); }}><Icon n="trash" s={14} />{t('del')}</button>
    </>;
  }
  const a = edit.annotations.find((x) => x.id === sel.id);
  if (!a) return null;
  const upd = (patch: Partial<Annotation>, key?: string) => onChange({ ...edit, annotations: edit.annotations.map((x) => (x.id === a.id ? { ...x, ...patch } : x)) }, key);
  return <>
    <SelHead icon={a.kind === 'text' ? 'type' : a.kind === 'arrow' ? 'arrow' : 'blur'} title={a.kind === 'text' ? t('text') : a.kind === 'arrow' ? t('addArrow') : t('addBlur')} time={`${fmtTime(a.start, true)} → ${fmtTime(a.end, true)}`} bg="var(--t-ann)" fg="var(--t-ann-tx)" />
    {a.kind === 'text' && <>
      <textarea rows={3} value={a.text} onChange={(e) => upd({ text: e.target.value }, 'text-' + a.id)} />
      <Slider label={t('fontSize')} value={a.fontSize ?? 42} min={16} max={120} step={1} onChange={(v) => upd({ fontSize: v }, 'fs-' + a.id)} />
    </>}
    {a.kind !== 'blur' && (
      <div className="row">
        <span className="lbl grow">{t('color')}</span>
        {['#ffffff', '#14142b', '#5b4bd6', '#ff8a3d', '#ffc94a', '#ff4d5e', '#3ddc97'].map((c) => <div key={c} className={'swatch' + (a.color === c ? ' sel' : '')} style={{ background: c, width: 22 }} onClick={() => upd({ color: c })} />)}
        <input type="color" value={a.color} onChange={(e) => upd({ color: e.target.value }, 'col-' + a.id)} />
      </div>
    )}
    {a.kind === 'blur' && <>
      <div className="lbl">{t('blurMode')}</div>
      <Seg value={a.blurMode ?? 'blur'} options={[['blur', t('blur')], ['pixelate', t('pixelate')]]} onChange={(v) => upd({ blurMode: v })} />
      <Slider label={t('strength')} value={a.strength ?? 0.6} min={0.05} max={1} step={0.05} fmt={(v) => `${Math.round(v * 100)}%`} onChange={(v) => upd({ strength: v }, 'str-' + a.id)} />
    </>}
    <Slider label={t('duration')} value={(a.end - a.start) / 1000} min={0.3} max={Math.max(1, (p.durationMs - a.start) / 1000)} step={0.1} fmt={(v) => `${v.toFixed(1)}s`} onChange={(v) => upd({ end: Math.min(p.durationMs, a.start + v * 1000) }, 'dur-' + a.id)} />
    <div className="muted" style={{ fontSize: 12 }}>{t('dragHint')}</div>
    <button className="btn danger" onClick={() => { onChange({ ...edit, annotations: edit.annotations.filter((x) => x.id !== a.id) }); p.setSel(null); }}><Icon n="trash" s={14} />{t('del')}</button>
  </>;
}
