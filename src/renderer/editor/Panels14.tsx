// v1.4 inspector panels: style presets, background gallery (+ custom gradient / my image / video blur), vertical
// convert, cursor gallery, effects gallery, template browser, media bin, collapsible sections, shortcuts sheet.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { EditState, FxItem, TemplateItem, TransitionKind, Transition, VerticalSettings } from '../../core/types';
import { STYLE_PRESETS, applyStyle } from '../../core/styles';
import { BACKGROUNDS, BG_CATS, searchBackgrounds, bgById, customCss, type BgDef } from '../../core/backgrounds';
import { GRADIENTS, gradientCss } from '../../core/gradients';
import { CURSORS, CURSOR_CATS, searchCursors, CLICK_STYLES, BURSTS, cursorDef, type CursorDef } from '../../core/cursors';
import { FX_DEFS, FX_CATS, searchFx, makeFx, fxDef } from '../../core/fx14';
import { TEMPLATES14, TRANSITIONS14, TEMPLATE_CATS, type TemplateDef14 } from '../../core/templates14';
import { TEMPLATES, TRANSITIONS, makeTemplateItem, type TemplateDef } from '../../core/templates';
import { VERTICAL_MODES, convertToVertical, revertVertical, defaultVertical } from '../../core/vertical';
import { segmentOutStarts } from '../../core/timeline';
import { newId } from '../../core/zoom';
import { drawPresetBg } from '../render/backgrounds';
import { drawCursor14, drawClick14 } from '../render/cursorArt14';
import { applyPostFx } from '../render/fx14';
import { drawTemplates } from '../render/templates';
import { api, basename, fmtTime } from '../api';
import { Icon } from '../icons';
import { Switch } from '../views/Recorder';
import { useL } from '../L';
import { Slider, Seg, type PanelCtx } from './Panels';

const Row = ({ label, children }: { label: string; children: ReactNode }) => <div className="toggle"><span className="lbl">{label}</span>{children}</div>;

// ---------------- collapsible section ----------------
export function Sec({ id, title, icon, open, onToggle, children, badge }: { id: string; title: string; icon: string; open: boolean; onToggle: (id: string) => void; children: ReactNode; badge?: ReactNode }) {
  return (
    <section className={'isec' + (open ? ' open' : '')} data-sec={id}>
      <button className="isec-h" onClick={() => onToggle(id)} aria-expanded={open}><Icon n={icon} s={14} /><span className="grow">{title}</span>{badge}<Icon n="chev" s={13} className="chev" /></button>
      {open && <div className="isec-b">{children}</div>}
    </section>
  );
}

// ---------------- thumbnails (canvas → data URL, cached) ----------------
const thumbCache = new Map<string, string>();
function makeThumb(key: string, w: number, h: number, draw: (ctx: CanvasRenderingContext2D, w: number, h: number) => void) {
  const hit = thumbCache.get(key); if (hit) return hit;
  const c = document.createElement('canvas'); c.width = w; c.height = h;
  const ctx = c.getContext('2d')!; try { draw(ctx, w, h); } catch { /* */ }
  const url = c.toDataURL('image/png'); thumbCache.set(key, url); return url;
}
/** A small sample "screen" used behind effect / template previews. */
function sampleFrame(ctx: CanvasRenderingContext2D, W: number, H: number) {
  const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#5b4cf0'); g.addColorStop(1, '#ff9a2e'); ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
  ctx.fillStyle = '#ffffff'; ctx.fillRect(W * 0.08, H * 0.12, W * 0.84, H * 0.7);
  ctx.fillStyle = '#eef0f6'; ctx.fillRect(W * 0.08, H * 0.12, W * 0.84, H * 0.1);
  ['#ff5e7e', '#ffc94a', '#3ddc97'].forEach((c, i) => { ctx.fillStyle = c; ctx.beginPath(); ctx.arc(W * 0.11 + i * W * 0.03, H * 0.17, H * 0.018, 0, Math.PI * 2); ctx.fill(); });
  ctx.fillStyle = '#c9cce0'; for (let i = 0; i < 4; i++) ctx.fillRect(W * 0.14, H * (0.3 + i * 0.1), W * (0.5 - i * 0.07), H * 0.04);
  ctx.fillStyle = '#5b4bd6'; ctx.fillRect(W * 0.66, H * 0.3, W * 0.2, H * 0.3);
}
const bgThumb = (b: BgDef) => makeThumb('bg:' + b.id, 112, 64, (ctx, w, h) => drawPresetBg(ctx, w, h, b, 0));
const cursorThumb = (d: CursorDef, color?: string) => makeThumb('cur:' + d.id + (color ?? ''), 64, 64, (ctx, w, h) => {
  const g = ctx.createLinearGradient(0, 0, w, h); g.addColorStop(0, '#ece8ff'); g.addColorStop(0.5, '#c9c3e6'); g.addColorStop(1, '#5d5880'); ctx.fillStyle = g; ctx.fillRect(0, 0, w, h);
  const hot = d.hot ?? [0, 0]; drawCursor14(ctx, d, w / 2 - 12 * 1.6 + hot[0] * 1.6, h / 2 - 12 * 1.6 + hot[1] * 1.6, 38, 0, 1, color);
});
const fxThumb = (id: string) => makeThumb('fx:' + id, 128, 72, (ctx, w, h) => {
  sampleFrame(ctx, w, h);
  const layer = (() => { const m = new Map<string, HTMLCanvasElement>(); return (n: string, lw: number, lh: number) => { let c = m.get(n); if (!c || c.width !== lw || c.height !== lh) { c = document.createElement('canvas'); c.width = lw; c.height = lh; m.set(n, c); } return c; }; })();
  const it: FxItem = { id: 'p', effectId: id, start: 0, end: 4000, intensity: 1, color: fxDef(id)?.color };
  applyPostFx(ctx, w, h, [it], id.includes('burst') || id === 'confetti' ? 500 : id === 'flash' ? 100 : 1600, layer as any, { x: w * 0.6, y: h * 0.45 });
});
function tplThumb(def: TemplateDef) {
  return makeThumb('tpl:' + def.id, 160, 90, (ctx, W, H) => {
    sampleFrame(ctx, W, H);
    const it = makeTemplateItem(def, 0, 99999);
    const item: TemplateItem = def.kind === 'callout' ? { ...it, x: 0.35, y: 0.42 } : def.kind === 'lower' ? { ...it, x: 0.05, y: 0.74 } : def.kind === 'social' ? { ...it, x: 0.05, y: 0.2 } : def.kind === 'progress' ? { ...it, end: 2000 } : it;
    const t = def.kind === 'progress' ? 1100 : Math.min(item.end - 400, item.start + (def.kind === 'title' || def.kind === 'outro' ? 1500 : 1200));
    drawTemplates(ctx, [item], t, W, H, def.kind === 'title' || def.kind === 'outro' ? 0.15 : 0.22);
  });
}
function transThumb(kind: TransitionKind) {
  return makeThumb('tr:' + kind, 128, 72, (ctx, W, H) => {
    ctx.fillStyle = '#1c1a3d'; ctx.fillRect(0, 0, W, H);
    const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#5b4cf0'); g.addColorStop(1, '#ff9a2e');
    ctx.save(); ctx.fillStyle = g;
    switch (kind) {
      case 'iris': case 'ink': ctx.beginPath(); ctx.arc(W / 2, H / 2, H * 0.34, 0, Math.PI * 2); ctx.fill(); break;
      case 'wipeDown': ctx.fillRect(0, 0, W, H * 0.55); break;
      case 'wipeDiag': ctx.beginPath(); ctx.moveTo(0, 0); ctx.lineTo(W * 0.9, 0); ctx.lineTo(0, H * 1.2); ctx.closePath(); ctx.fill(); break;
      case 'blinds': for (let i = 0; i < 6; i++) ctx.fillRect(0, i * H / 6, W, H / 12); break;
      case 'pixelate': for (let y = 0; y < H; y += 12) for (let x = 0; x < W; x += 12) { ctx.globalAlpha = ((x + y) / 12) % 3 ? 1 : 0.6; ctx.fillRect(x, y, 11, 11); } break;
      case 'flash': ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, W, H); ctx.fillStyle = g; ctx.globalAlpha = 0.4; ctx.fillRect(0, 0, W, H); break;
      case 'glitch': case 'rgbSplit': ctx.globalCompositeOperation = 'lighter'; ctx.fillStyle = '#ff0040'; ctx.fillRect(W * 0.15, H * 0.2, W * 0.7, H * 0.6); ctx.fillStyle = '#00e5ff'; ctx.fillRect(W * 0.2, H * 0.24, W * 0.7, H * 0.6); break;
      case 'spinZoom': ctx.translate(W / 2, H / 2); ctx.rotate(0.6); ctx.fillRect(-W * 0.22, -H * 0.22, W * 0.44, H * 0.44); break;
      case 'zoomThrough': ctx.globalAlpha = 0.35; ctx.fillRect(W * 0.05, H * 0.05, W * 0.9, H * 0.9); ctx.globalAlpha = 1; ctx.fillRect(W * 0.35, H * 0.35, W * 0.3, H * 0.3); break;
      default: { const dx = kind === 'whipLeft' || kind === 'pushLeft' ? -W * 0.25 : kind === 'whipRight' ? W * 0.25 : 0; const dy = kind === 'slideDown' ? H * 0.25 : 0; ctx.filter = kind.startsWith('whip') ? 'blur(3px)' : 'none'; ctx.fillRect(W * 0.15 + dx, H * 0.15 + dy, W * 0.7, H * 0.7); }
    }
    ctx.restore();
  });
}
function useFavs(key: string): [string[], (id: string) => void] {
  const [f, setF] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(key) || '[]'); } catch { return []; } });
  const toggle = (id: string) => setF((x) => { const n = x.includes(id) ? x.filter((y) => y !== id) : [...x, id]; localStorage.setItem(key, JSON.stringify(n)); return n; });
  return [f, toggle];
}
const Search = ({ value, onChange, ph }: { value: string; onChange: (v: string) => void; ph: string }) => (
  <label className="isearch"><Icon n="search" s={13} /><input value={value} onChange={(e) => onChange(e.target.value)} placeholder={ph} />{value && <button onClick={() => onChange('')}><Icon n="x" s={11} /></button>}</label>
);
const Chips = <T extends string>({ value, items, onChange }: { value: T; items: Array<{ id: T; label: string }>; onChange: (v: T) => void }) => (
  <div className="ichips">{items.map((i) => <button key={i.id} className={value === i.id ? 'on' : ''} onClick={() => onChange(i.id)}>{i.label}</button>)}</div>
);

// ---------------- style presets ----------------
export function StylePresetsPanel(c: PanelCtx) {
  const L = useL();
  return <div className="stylegrid">{STYLE_PRESETS.map((s) => {
    const bg = s.bg.type === 'preset' ? bgById(s.bg.presetId) : null;
    const img = bg ? bgThumb(bg) : null;
    return <button key={s.id} className={'stylecard' + (c.edit.styleId === s.id ? ' on' : '')} data-style={s.id} onClick={() => { c.onChange(applyStyle(c.edit, s.id)); c.toast(L(`Style: ${s.name}`, `স্টাইল: ${s.bn}`)); }}>
      <span className="sw" style={{ backgroundImage: img ? `url(${img})` : s.bg.type === 'gradient' ? gradientCss(GRADIENTS.find((g) => g.id === s.bg.gradientId) ?? GRADIENTS[0]) : undefined, backgroundColor: s.bg.type === 'solid' ? s.bg.color : undefined, backgroundSize: 'cover' }}>
        <i style={{ borderRadius: Math.min(10, (s.look.radius ?? 12) / 2.4), boxShadow: `0 ${4 * (s.look.shadow ?? 0.5)}px ${12 * (s.look.shadow ?? 0.5)}px rgba(0,0,0,${0.15 + 0.3 * (s.look.shadow ?? 0.5)})` }} />
      </span>
      <b>{L(s.name, s.bn)}</b>
    </button>;
  })}</div>;
}

// ---------------- background gallery ----------------
type BgTab = 'all' | 'fav' | 'classic' | 'custom' | 'mine' | (typeof BG_CATS)[number]['id'];
export function BackgroundPanel(c: PanelCtx) {
  const L = useL();
  const { edit, onChange } = c; const bg = edit.look.background;
  const [tab, setTab] = useState<BgTab>('all');
  const [q, setQ] = useState('');
  const [favs, toggleFav] = useFavs('cliqzen.bgfav');
  const setBg = (patch: Partial<typeof bg>, key = 'bg') => onChange({ ...edit, look: { ...edit.look, background: { ...bg, ...patch } } }, key);
  const list = tab === 'classic' || tab === 'custom' || tab === 'mine' ? [] : searchBackgrounds(q, tab, favs);
  const stops = bg.stops ?? ['#5b4bd6', '#ff8a3d'];
  const tabs: Array<{ id: BgTab; label: string }> = [...BG_CATS.map((x) => ({ id: x.id as BgTab, label: L(x.name, x.bn) })), { id: 'classic', label: L('Classic', 'ক্লাসিক') }, { id: 'custom', label: L('Custom', 'কাস্টম') }, { id: 'mine', label: L('My image / video', 'আমার ছবি / ভিডিও') }];
  const current = bg.type === 'preset' ? bgById(bg.presetId)?.name : bg.type === 'custom' ? L('Custom gradient', 'কাস্টম গ্রেডিয়েন্ট') : bg.type === 'video' ? L('Blur of my video', 'আমার ভিডিওর ব্লার') : bg.type === 'image' ? L('My image', 'আমার ছবি') : bg.type === 'solid' ? L('Solid', 'একরঙা') : GRADIENTS.find((g) => g.id === bg.gradientId)?.name;
  return <>
    <div className="between"><span className="muted" style={{ fontSize: 11.5 }}>{BACKGROUNDS.length + GRADIENTS.length} {L('backgrounds', 'ব্যাকগ্রাউন্ড')}</span>{current && <span className="chip org" style={{ height: 22 }}>{current}</span>}</div>
    <Search value={q} onChange={(v) => { setQ(v); if (v && (tab === 'classic' || tab === 'custom' || tab === 'mine')) setTab('all'); }} ph={L('Search backgrounds…', 'ব্যাকগ্রাউন্ড খুঁজুন…')} />
    <Chips value={tab} items={tabs} onChange={setTab} />
    {list.length > 0 && <div className="bggrid">{list.map((b) => (
      <div key={b.id} className={'bgcard' + (bg.type === 'preset' && bg.presetId === b.id ? ' sel' : '')} title={L(b.name, b.bn)} data-bg={b.id}>
        <img src={bgThumb(b)} alt="" onClick={() => setBg({ type: 'preset', presetId: b.id })} />
        {b.animated && <span className="anim">▶</span>}
        <button className={'fav' + (favs.includes(b.id) ? ' on' : '')} onClick={() => toggleFav(b.id)} aria-label="favourite"><Icon n="heart" s={11} /></button>
        <span className="nm">{L(b.name, b.bn)}</span>
      </div>
    ))}</div>}
    {tab === 'fav' && !list.length && <div className="note">{L('Tap the heart on a background to keep it here.', 'ব্যাকগ্রাউন্ডের হার্টে চাপ দিলে এখানে থাকবে।')}</div>}
    {(tab === 'classic') && <>
      <div className="swatches">{GRADIENTS.map((g) => <div key={g.id} title={g.name} className={'swatch' + (bg.type === 'gradient' && bg.gradientId === g.id ? ' sel' : '')} style={{ background: gradientCss(g) }} onClick={() => setBg({ type: 'gradient', gradientId: g.id })} />)}</div>
      <div className="row"><input type="color" value={bg.color} onChange={(e) => setBg({ type: 'solid', color: e.target.value }, 'bgcolor')} />{['#0f1022', '#ffffff', '#5b4bd6', '#ff8a3d', '#ffc94a', '#111827', '#e5e7eb'].map((col) => <div key={col} className="swatch" style={{ background: col, width: 26 }} onClick={() => setBg({ type: 'solid', color: col })} />)}</div>
    </>}
    {tab === 'custom' && <div className="col">
      <div className="gradprev" style={{ background: customCss(stops, bg.angle ?? 135, !!bg.radial) }} onClick={() => setBg({ type: 'custom', stops })} />
      <div className="row" style={{ flexWrap: 'wrap' }}>
        {stops.map((col, i) => <span key={i} className="stopc"><input type="color" value={col} onChange={(e) => { const n = [...stops]; n[i] = e.target.value; setBg({ type: 'custom', stops: n }, 'bgstops'); }} />{stops.length > 2 && <button className="btn small ghost" onClick={() => setBg({ type: 'custom', stops: stops.filter((_, j) => j !== i) })}><Icon n="x" s={10} /></button>}</span>)}
        {stops.length < 5 && <button className="btn small" onClick={() => setBg({ type: 'custom', stops: [...stops, '#ffc94a'] })}><Icon n="plus" s={12} />{L('Colour', 'রং')}</button>}
      </div>
      <Slider label={L('Angle', 'কোণ')} value={bg.angle ?? 135} min={0} max={360} step={5} fmt={(v) => `${v}°`} onChange={(v) => setBg({ type: 'custom', stops, angle: v }, 'bgangle')} />
      <Row label={L('Radial', 'বৃত্তাকার')}><Switch on={!!bg.radial} onChange={(v) => setBg({ type: 'custom', stops, radial: v })} /></Row>
    </div>}
    {tab === 'mine' && <div className="col">
      <button className={'btn' + (bg.type === 'image' ? ' primary' : '')} onClick={async () => { const f = await api.openImageDialog(); if (f) setBg({ type: 'image', imagePath: f }); }}><Icon n="image" s={14} />{L('Use my image…', 'আমার ছবি ব্যবহার…')}</button>
      {bg.imagePath && <div className="muted" style={{ fontSize: 11, wordBreak: 'break-all' }}>{basename(bg.imagePath)}</div>}
      <button className={'btn' + (bg.type === 'video' ? ' primary' : '')} onClick={() => setBg({ type: 'video' })}><Icon n="video" s={14} />{L('Blur of my video', 'আমার ভিডিওর ব্লার')}</button>
      {bg.type === 'video' && <Slider label={L('Blur', 'ব্লার')} value={bg.blur ?? 0.5} min={0} max={1} step={0.05} fmt={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setBg({ blur: v }, 'bgblur')} />}
    </div>}
  </>;
}

// ---------------- vertical / TikTok convert ----------------
export function VerticalPanel(c: PanelCtx & { compact?: boolean }) {
  const L = useL();
  const { edit, onChange } = c;
  const v: VerticalSettings = edit.vertical ?? { ...defaultVertical(), enabled: false };
  const set = (p: Partial<VerticalSettings>, key = 'vertical') => onChange(convertToVertical(edit, { ...v, ...p }), key);
  return <>
    <div className="row" style={{ gap: 6 }}>
      {(['9:16', '1:1', '4:5'] as const).map((a) => <button key={a} className={'btn small' + (v.enabled && v.aspect === a ? ' primary' : '')} onClick={() => set({ aspect: a })}><span className="ar" style={{ width: a === '9:16' ? 9 : a === '1:1' ? 13 : 11, height: a === '9:16' ? 16 : a === '1:1' ? 13 : 14 }} />{a}</button>)}
    </div>
    <div className="vmodes">{VERTICAL_MODES.map((m) => (
      <button key={m.id} className={'vmode' + (v.enabled && v.mode === m.id ? ' on' : '')} data-mode={m.id} onClick={() => set({ mode: m.id })}>
        <span className={'vm-ic ' + m.id}><i /><b /></span><span>{L(m.name, m.bn)}</span>
      </button>
    ))}</div>
    {v.enabled && <>
      {(v.mode === 'follow' || v.mode === 'split') && <Slider label={L('Extra zoom', 'বাড়তি জুম')} value={v.zoom} min={1} max={2.5} step={0.05} fmt={(x) => `${x.toFixed(2)}×`} onChange={(x) => set({ zoom: x }, 'vzoom')} />}
      {v.mode === 'split' && <Slider label={L('Screen height', 'স্ক্রিনের উচ্চতা')} value={v.split} min={0.35} max={0.8} step={0.01} fmt={(x) => `${Math.round(x * 100)}%`} onChange={(x) => set({ split: x }, 'vsplit')} />}
      <Row label={L('Safe-zone guides', 'সেফ-জোন গাইড')}><Switch on={v.safeZones} onChange={(x) => set({ safeZones: x })} /></Row>
      <Seg value={v.platform} options={[['tiktok', 'TikTok'], ['reels', 'Reels'], ['shorts', 'Shorts']]} onChange={(x) => set({ platform: x })} />
      <button className="btn" onClick={() => onChange(revertVertical(edit))}><Icon n="undo" s={14} />{L(`Back to ${v.prevAspect ?? '16:9'}`, `${v.prevAspect ?? '16:9'}-এ ফিরুন`)}</button>
    </>}
    {!v.enabled && <div className="muted" style={{ fontSize: 11.5 }}>{L('Pick a layout — the preview updates live; export picks the TikTok preset.', 'একটি লেআউট বাছুন — প্রিভিউ সঙ্গে সঙ্গে বদলায়; এক্সপোর্টে টিকটক প্রিসেট বাছাই হয়।')}</div>}
  </>;
}

// ---------------- cursor gallery ----------------
export function CursorGalleryPanel(c: PanelCtx) {
  const L = useL();
  const { edit, onChange } = c; const cur = edit.cursor;
  const [cat, setCat] = useState('all'); const [q, setQ] = useState('');
  const setCur = (p: Partial<typeof cur>, key = 'cursor') => onChange({ ...edit, cursor: { ...cur, ...p } }, key);
  const list = searchCursors(q, cat);
  // live preview: the chosen cursor moving along a loop with clicks
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    let raf = 0; const t0 = performance.now();
    const img = new Image(); if (cur.customPath) img.src = `cliqzen-media://file/${encodeURIComponent(cur.customPath)}`;
    const loop = () => {
      const cv = ref.current; if (!cv) return; const ctx = cv.getContext('2d')!; const W = cv.width, H = cv.height;
      const t = (performance.now() - t0) / 1000; ctx.clearRect(0, 0, W, H);
      ctx.fillStyle = getComputedStyle(cv).getPropertyValue('--sunk') || '#f5f0e8'; ctx.fillRect(0, 0, W, H);
      const x = W * (0.5 + 0.32 * Math.sin(t * 0.9)), y = H * (0.5 + 0.28 * Math.sin(t * 1.7));
      const ph = (t % 1.6) / 0.6; if (ph < 1) drawClick14(ctx, cur.clickStyle ?? 'ripple', W * (0.5 + 0.32 * Math.sin((t - (t % 1.6)) * 0.9)), H * (0.5 + 0.28 * Math.sin((t - (t % 1.6)) * 1.7)), 26 * cur.clickSize, cur.clickColor, ph);
      const d = cursorDef(cur.style);
      if (cur.style === 'custom' && img.complete && img.width) ctx.drawImage(img, x, y, 30 * cur.size * img.width / img.height, 30 * cur.size);
      else if (d) drawCursor14(ctx, d, x, y, 24 * cur.size, 0, 1, cur.color);
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop); return () => cancelAnimationFrame(raf);
  }, [cur.style, cur.size, cur.color, cur.clickStyle, cur.clickColor, cur.clickSize, cur.customPath]);
  return <>
    <canvas ref={ref} className="curprev" width={300} height={110} />
    <Search value={q} onChange={setQ} ph={L('Search cursors…', 'কার্সর খুঁজুন…')} />
    <Chips value={cat} items={CURSOR_CATS.map((x) => ({ id: x.id, label: L(x.name, x.bn) }))} onChange={setCat} />
    <div className="curgrid">{list.map((d) => <button key={d.id} className={'curcard' + (cur.style === d.id ? ' sel' : '')} title={L(d.name, d.bn)} data-cursor={d.id} onClick={() => setCur({ style: d.id, show: true })}><img src={cursorThumb(d)} alt="" /></button>)}</div>
    <div className="row" style={{ flexWrap: 'wrap' }}>
      <span className="lbl">{L('Colour', 'রং')}</span><input type="color" value={cur.color ?? '#5b4bd6'} onChange={(e) => setCur({ color: e.target.value }, 'curcolor')} />
      {cur.color && <button className="btn small ghost" onClick={() => setCur({ color: undefined })}>{L('Reset', 'রিসেট')}</button>}
      <button className={'btn small' + (cur.style === 'custom' ? ' primary' : '')} onClick={async () => { const f = await api.openImageDialog(); if (f) setCur({ customPath: f, style: 'custom', show: true }); }}><Icon n="image" s={12} />{L('Import PNG / SVG', 'PNG / SVG আনুন')}</button>
    </div>
    <Slider label={L('Motion trail', 'মোশন ট্রেইল')} value={cur.trail ?? 0} min={0} max={1} step={0.05} fmt={(v) => `${Math.round(v * 100)}%`} onChange={(v) => setCur({ trail: v }, 'ctrail')} />
    <Row label={L('Hide when idle', 'থেমে থাকলে লুকান')}><Switch on={!!cur.idleHide} onChange={(v) => setCur({ idleHide: v })} /></Row>
    {cur.idleHide && <Slider label={L('Idle after', 'থেমে থাকার পর')} value={(cur.idleMs ?? 1500) / 1000} min={0.5} max={5} step={0.25} fmt={(v) => `${v.toFixed(2)} s`} onChange={(v) => setCur({ idleMs: Math.round(v * 1000) }, 'cidle')} />}
    <div className="lbl">{L('Click animation', 'ক্লিক অ্যানিমেশন')}</div>
    <Chips value={cur.clickStyle ?? 'ripple'} items={CLICK_STYLES.map((x) => ({ id: x.id, label: L(x.name, x.bn) }))} onChange={(v) => setCur({ clickStyle: v, clickEffect: v === 'none' ? 'none' : cur.clickEffect === 'none' ? 'ripple' : cur.clickEffect })} />
    <div className="lbl">{L('Burst on click', 'ক্লিকে বার্স্ট')}</div>
    <Chips value={cur.burst ?? 'none'} items={BURSTS.map((x) => ({ id: x.id, label: L(x.name, x.bn) }))} onChange={(v) => setCur({ burst: v })} />
    <div className="muted" style={{ fontSize: 11 }}>{L('Per-range styles: add a cursor edit on the Effects track and choose a style there. Hand / I-beam states are used when the recording has cursor-type data.', 'নির্দিষ্ট অংশে আলাদা স্টাইল: ইফেক্ট ট্র্যাকে কার্সর এডিট যোগ করে সেখানে স্টাইল বাছুন।')}</div>
  </>;
}

// ---------------- effects gallery ----------------
export function FxGalleryPanel(c: PanelCtx) {
  const L = useL();
  const { edit, onChange } = c;
  const [cat, setCat] = useState('all'); const [q, setQ] = useState('');
  const list = searchFx(q, cat);
  const add = (id: string) => { const it = makeFx(id, c.curSrc(), c.durationMs); onChange({ ...edit, fx: [...(edit.fx ?? []), it] }); (c.select ?? c.setSel)({ type: 'fx', id: it.id } as any); };
  return <>
    <Search value={q} onChange={setQ} ph={L('Search effects…', 'ইফেক্ট খুঁজুন…')} />
    <Chips value={cat} items={FX_CATS.map((x) => ({ id: x.id, label: L(x.name, x.bn) }))} onChange={setCat} />
    <div className="muted" style={{ fontSize: 11.5 }}>{FX_DEFS.length} {L('effects · click to add at the playhead (Effects track)', 'ইফেক্ট · ক্লিকে প্লেহেডে যোগ হবে (ইফেক্ট ট্র্যাক)')}</div>
    <div className="tplgrid">{list.map((f) => <button key={f.id} className="tplcard" data-fx={f.id} onClick={() => add(f.id)}><img className="thumb" src={fxThumb(f.id)} alt="" /><span>{L(f.name, f.bn)}</span></button>)}</div>
  </>;
}
export function FxItemPanel(c: PanelCtx & { id: string }) {
  const L = useL();
  const { edit, onChange } = c; const it = edit.fx?.find((x) => x.id === c.id); if (!it) return null;
  const d = fxDef(it.effectId);
  const upd = (p: Partial<FxItem>) => onChange({ ...edit, fx: edit.fx!.map((x) => (x.id === it.id ? { ...x, ...p } : x)) }, 'fx-' + it.id);
  return <>
    <div className="row" style={{ gap: 10 }}><span className="ico28" style={{ background: 'var(--t-fx)', color: 'var(--t-fx-tx)' }}><Icon n="sparkles" s={14} /></span><span className="lbl grow">{d ? L(d.name, d.bn) : it.effectId}</span><span className="chip mono">{fmtTime(it.start, true)} → {fmtTime(it.end, true)}</span></div>
    <Slider label={L('Intensity', 'তীব্রতা')} value={it.intensity} min={0.05} max={1} step={0.05} fmt={(v) => `${Math.round(v * 100)}%`} onChange={(v) => upd({ intensity: v })} />
    {it.effectId.startsWith('duotone') && <Row label={L('Colour', 'রং')}><input type="color" value={it.color ?? '#5b4bd6'} onChange={(e) => upd({ color: e.target.value })} /></Row>}
    <Slider label={L('Duration', 'সময়')} value={(it.end - it.start) / 1000} min={0.2} max={Math.max(1, (c.durationMs - it.start) / 1000)} step={0.1} fmt={(v) => `${v.toFixed(1)} s`} onChange={(v) => upd({ end: Math.round(it.start + v * 1000) })} />
    <button className="btn danger" onClick={() => { onChange({ ...edit, fx: edit.fx!.filter((x) => x.id !== it.id) }); c.setSel(null); }}><Icon n="trash" s={14} />{L('Delete', 'মুছুন')}</button>
  </>;
}

// ---------------- template browser (v1.3 + v1.4, categories + search) ----------------
export function TemplateBrowserPanel(c: PanelCtx) {
  const L = useL();
  const { edit, onChange } = c;
  const [cat, setCat] = useState('all'); const [q, setQ] = useState('');
  const all: TemplateDef[] = useMemo(() => [...TEMPLATES14, ...TEMPLATES], []);
  const s = q.trim().toLowerCase();
  const list = cat === 'transition' ? [] : all.filter((t) => (cat === 'all' || t.kind === cat) && (!s || t.name.toLowerCase().includes(s) || t.bn.includes(s) || t.kind.includes(s)));
  const trans = [...TRANSITIONS14, ...TRANSITIONS].filter((t) => (cat === 'all' || cat === 'transition') && (!s || t.name.toLowerCase().includes(s) || t.bn.includes(s)));
  const add = (def: TemplateDef) => { const it = makeTemplateItem(def, def.kind === 'progress' ? 0 : c.curSrc(), c.durationMs); const item = def.kind === 'progress' ? { ...it, start: 0, end: c.durationMs } : it; onChange({ ...edit, templates: [...(edit.templates ?? []), item] }); (c.select ?? c.setSel)({ type: 'tpl', id: item.id }); };
  const addTransition = (kind: TransitionKind) => {
    const starts = segmentOutStarts(edit.segments); const out = c.mainOut();
    let idx = edit.segments.findIndex((_, i) => i > 0 && starts[i] >= out - 1); if (idx < 0) idx = edit.segments.length - 1;
    if (idx <= 0) { c.toast(L('Split the clip first (S) — transitions go on cuts between clips.', 'আগে ক্লিপ ভাগ করুন (S) — ট্রানজিশন বসে দুই ক্লিপের মাঝে।')); return; }
    const seg = edit.segments[idx]; const tr: Transition = { id: newId('tr'), segId: seg.id, kind, ms: 600 };
    onChange({ ...edit, transitions: [...(edit.transitions ?? []).filter((x) => x.segId !== seg.id), tr] }); (c.select ?? c.setSel)({ type: 'transition', id: tr.id });
  };
  return <>
    <Search value={q} onChange={setQ} ph={L('Search templates…', 'টেমপ্লেট খুঁজুন…')} />
    <Chips value={cat} items={TEMPLATE_CATS.map((x) => ({ id: x.id, label: L(x.name, x.bn) }))} onChange={setCat} />
    <div className="muted" style={{ fontSize: 11.5 }}>{all.length + TRANSITIONS14.length + TRANSITIONS.length} {L('templates · click to add, or drag onto the timeline', 'টেমপ্লেট · ক্লিকে যোগ করুন বা টাইমলাইনে টানুন')}</div>
    {list.length > 0 && <div className="tplgrid">{list.map((def) => (
      <button key={def.id} className="tplcard" data-tpl={def.id} draggable onDragStart={(e) => { e.dataTransfer.setData('application/x-cliqzen-tpl', def.id); e.dataTransfer.effectAllowed = 'copy'; }} onClick={() => add(def)}>
        <img className="thumb" src={tplThumb(def)} alt="" /><span>{L(def.name, def.bn)}{(def as TemplateDef14).style ? <em className="new">1.4</em> : null}</span>
      </button>
    ))}</div>}
    {trans.length > 0 && <><div className="lbl">{L('Transitions', 'ট্রানজিশন')}</div><div className="tplgrid">{trans.map((tr) => (
      <button key={tr.id} className="tplcard" data-tr={tr.id} draggable onDragStart={(e) => { e.dataTransfer.setData('application/x-cliqzen-tr', tr.id); e.dataTransfer.effectAllowed = 'copy'; }} onClick={() => addTransition(tr.id)}>
        <img className="thumb" src={transThumb(tr.id)} alt="" /><span>{L(tr.name, tr.bn)}</span>
      </button>
    ))}</div></>}
  </>;
}

// ---------------- media bin ----------------
export function MediaBinPanel(c: PanelCtx & { onAddOverlay?: () => void; onImportClip?: () => void }) {
  const L = useL();
  const { edit, media } = c;
  const rows: Array<{ icon: string; kind: string; path: string; meta?: string }> = [
    { icon: 'monitor', kind: L('Screen', 'স্ক্রিন'), path: media.screen, meta: fmtTime(c.durationMs) },
    ...(media.webcam ? [{ icon: 'webcam', kind: L('Webcam', 'ওয়েবক্যাম'), path: media.webcam }] : []),
    ...(media.mic ? [{ icon: 'mic', kind: L('Microphone', 'মাইক্রোফোন'), path: media.mic }] : []),
    ...(media.system ? [{ icon: 'vol', kind: L('System audio', 'সিস্টেম অডিও'), path: media.system }] : []),
    ...(edit.clips ?? []).map((cl) => ({ icon: 'film', kind: L('Imported clip', 'আনা ক্লিপ'), path: cl.path, meta: fmtTime(cl.durationMs) })),
    ...(edit.overlays ?? []).map((o) => ({ icon: o.kind === 'image' ? 'image' : 'video', kind: L('Overlay', 'ওভারলে'), path: o.path, meta: fmtTime(o.end - o.start) })),
    ...(edit.voiceovers ?? []).map((v) => ({ icon: 'mic', kind: L('Voiceover', 'ভয়েসওভার'), path: v.path, meta: fmtTime(v.durationMs) })),
    ...(edit.music?.path ? [{ icon: 'music', kind: L('Music', 'মিউজিক'), path: edit.music.path }] : []),
    ...(edit.look.background.imagePath ? [{ icon: 'image', kind: L('Background', 'ব্যাকগ্রাউন্ড'), path: edit.look.background.imagePath }] : []),
  ];
  return <>
    <div className="mbin">{rows.map((r, i) => (
      <div key={i} className="mrow"><span className="ico28"><Icon n={r.icon} s={14} /></span><span className="grow"><b>{basename(r.path)}</b><em>{r.kind}{r.meta ? ' · ' + r.meta : ''}</em></span>
        <button className="btn small ghost icon" onClick={() => api.showItem(r.path)} data-tip={L('Show in folder', 'ফোল্ডারে দেখান')}><Icon n="folder" s={13} /></button></div>
    ))}</div>
    {c.onImportClip && <button className="btn primary" onClick={c.onImportClip}><Icon n="film" s={14} />{L('Add video clip at the end', 'শেষে ভিডিও ক্লিপ যোগ করুন')}</button>}
    {c.onAddOverlay && <button className="btn" onClick={c.onAddOverlay}><Icon n="plus" s={14} />{L('Import image / video to the Media track', 'ছবি / ভিডিও মিডিয়া ট্র্যাকে আনুন')}</button>}
  </>;
}

// ---------------- keyboard shortcuts sheet ----------------
export const SHORTCUTS: Array<[string, string, string]> = [
  ['Space', 'Play / pause', 'চালু / বিরতি'], ['S', 'Split at playhead', 'প্লেহেডে ভাগ'], ['Del', 'Delete selected', 'নির্বাচিত মুছুন'], ['Shift+Del', 'Ripple delete (removes the footage too)', 'রিপল ডিলিট (ফুটেজসহ)'],
  ['Shift+Click', 'Add to selection (multi-select)', 'একাধিক নির্বাচন'], ['Z', 'Add zoom', 'জুম যোগ'], ['F', 'Freeze frame', 'ফ্রিজ ফ্রেম'], ['M', 'Chapter', 'অধ্যায়'], ['B', 'Marker', 'মার্কার'],
  ['[ / ]', 'Previous / next marker', 'আগের / পরের মার্কার'], ['N', 'Snap (magnet) on/off', 'স্ন্যাপ চালু/বন্ধ'], ['← / →', 'Step one frame (Shift: 5 s)', 'এক ফ্রেম (Shift: ৫ সে)'],
  ['Home', 'Go to start', 'শুরুতে'], ['Ctrl+Z / Ctrl+Y', 'Undo / redo', 'আনডু / রিডু'], ['Ctrl+S', 'Save', 'সেভ'], ['Ctrl+A', 'Select all zooms', 'সব জুম নির্বাচন'], ['?', 'This cheat-sheet', 'এই তালিকা'],
  ['Ctrl+Shift+R', 'Start / stop recording (global)', 'রেকর্ড শুরু / বন্ধ (গ্লোবাল)'], ['Ctrl+Shift+P', 'Pause / resume recording (global)', 'রেকর্ড বিরতি / চালু (গ্লোবাল)'],
];
export function ShortcutsSheet({ onClose }: { onClose: () => void }) {
  const L = useL();
  return <div className="modal-back" onClick={onClose}><div className="sheet" onClick={(e) => e.stopPropagation()} role="dialog">
    <div className="between"><b style={{ fontSize: 15 }}><Icon n="keyboard" s={16} /> {L('Keyboard shortcuts', 'কিবোর্ড শর্টকাট')}</b><button className="btn ghost icon" onClick={onClose}><Icon n="x" s={14} /></button></div>
    <div className="kgrid">{SHORTCUTS.map(([k, en, bn]) => <div key={k} className="krow"><span className="kbd">{k}</span><span>{L(en, bn)}</span></div>)}</div>
  </div></div>;
}
