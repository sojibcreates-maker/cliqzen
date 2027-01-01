// Screenshot tool: region / window / full / scrolling capture, then annotate (arrow, text, blur, highlight,
// numbered steps) and copy or save. Global hotkey Ctrl+Shift+S opens the region picker from anywhere.
import { useCallback, useEffect, useRef, useState } from 'react';
import { api, mediaUrl, joinPath, basename, onTask, type SourceInfo } from '../api';
import { useL } from '../L';
import { Icon } from '../icons';
import { testBridge } from '../selftest';

export type ShotTool = 'arrow' | 'text' | 'blur' | 'highlight' | 'step';
export type ShotAnn =
  | { t: 'arrow'; x1: number; y1: number; x2: number; y2: number; color: string }
  | { t: 'text'; x: number; y: number; text: string; color: string }
  | { t: 'blur'; x: number; y: number; w: number; h: number }
  | { t: 'highlight'; x: number; y: number; w: number; h: number; color: string }
  | { t: 'step'; x: number; y: number; n: number; color: string };

const COLORS = ['#ff5e3a', '#ffb020', '#5b4bd6', '#16a36a', '#14142b', '#ffffff'];

/** Draw annotations over the image (image pixel coordinates). Used for the on-screen canvas and the saved PNG. */
export function drawShot(ctx: CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D, img: CanvasImageSource, w: number, h: number, anns: ShotAnn[]) {
  ctx.clearRect(0, 0, w, h);
  ctx.drawImage(img, 0, 0, w, h);
  const u = Math.max(1, Math.min(w, h) / 900);
  for (const a of anns) {
    ctx.save();
    if (a.t === 'blur') {
      const x = Math.min(a.x, a.x + a.w), y = Math.min(a.y, a.y + a.h), bw = Math.abs(a.w), bh = Math.abs(a.h);
      if (bw > 2 && bh > 2) {
        const block = Math.max(6, Math.round(12 * u));
        const tw = Math.max(1, Math.round(bw / block)), th = Math.max(1, Math.round(bh / block));
        const c = new OffscreenCanvas(tw, th); const cx = c.getContext('2d')!;
        cx.drawImage(img, x, y, bw, bh, 0, 0, tw, th);
        ctx.imageSmoothingEnabled = false; ctx.drawImage(c, 0, 0, tw, th, x, y, bw, bh);
      }
    } else if (a.t === 'highlight') {
      ctx.globalCompositeOperation = 'multiply'; ctx.globalAlpha = 0.45; ctx.fillStyle = a.color;
      ctx.fillRect(Math.min(a.x, a.x + a.w), Math.min(a.y, a.y + a.h), Math.abs(a.w), Math.abs(a.h));
    } else if (a.t === 'arrow') {
      const lw = 7 * u, ang = Math.atan2(a.y2 - a.y1, a.x2 - a.x1), head = lw * 3.4;
      ctx.lineCap = 'round'; ctx.lineJoin = 'round';
      const path = () => {
        ctx.beginPath(); ctx.moveTo(a.x1, a.y1); ctx.lineTo(a.x2 - Math.cos(ang) * head * 0.7, a.y2 - Math.sin(ang) * head * 0.7); ctx.stroke();
        ctx.beginPath(); ctx.moveTo(a.x2, a.y2);
        ctx.lineTo(a.x2 - Math.cos(ang - 0.45) * head, a.y2 - Math.sin(ang - 0.45) * head); ctx.lineTo(a.x2 - Math.cos(ang + 0.45) * head, a.y2 - Math.sin(ang + 0.45) * head);
        ctx.closePath(); ctx.fill(); ctx.stroke();
      };
      ctx.strokeStyle = '#fff'; ctx.fillStyle = '#fff'; ctx.lineWidth = lw + 4 * u; path();
      ctx.strokeStyle = a.color; ctx.fillStyle = a.color; ctx.lineWidth = lw; path();
    } else if (a.t === 'text') {
      const fs = 34 * u;
      ctx.font = `700 ${fs}px Inter, "Noto Sans Bengali", "Segoe UI", system-ui, sans-serif`; ctx.textBaseline = 'middle';
      const tw = ctx.measureText(a.text).width;
      ctx.fillStyle = a.color; ctx.shadowColor = 'rgba(0,0,0,.3)'; ctx.shadowBlur = 10 * u;
      const pad = fs * 0.45, r = fs * 0.4;
      ctx.beginPath(); ctx.roundRect(a.x, a.y - fs * 0.8, tw + pad * 2, fs * 1.6, r); ctx.fill();
      ctx.shadowColor = 'transparent'; ctx.fillStyle = a.color === '#ffffff' || a.color === '#ffb020' ? '#14142b' : '#ffffff';
      ctx.fillText(a.text, a.x + pad, a.y);
    } else if (a.t === 'step') {
      const r = 22 * u;
      ctx.fillStyle = a.color; ctx.shadowColor = 'rgba(0,0,0,.35)'; ctx.shadowBlur = 8 * u;
      ctx.beginPath(); ctx.arc(a.x, a.y, r, 0, Math.PI * 2); ctx.fill();
      ctx.shadowColor = 'transparent'; ctx.lineWidth = 3 * u; ctx.strokeStyle = '#fff'; ctx.stroke();
      ctx.fillStyle = '#fff'; ctx.font = `800 ${r * 1.05}px Inter, system-ui`; ctx.textAlign = 'center'; ctx.textBaseline = 'middle';
      ctx.fillText(String(a.n), a.x, a.y + 1);
    }
    ctx.restore();
  }
}

export function ShotView({ saveFolder, hotkey, autoRegion, onAutoDone }: { saveFolder: string; hotkey: string; autoRegion?: number; onAutoDone?: () => void }) {
  const L = useL();
  const [img, setImg] = useState<{ path: string; bmp: ImageBitmap } | null>(null);
  const [anns, setAnns] = useState<ShotAnn[]>([]);
  const [past, setPast] = useState<ShotAnn[][]>([]);
  const [tool, setTool] = useState<ShotTool>('arrow');
  const [color, setColor] = useState(COLORS[0]);
  const [busy, setBusy] = useState<string | null>(null);
  const [wins, setWins] = useState<SourceInfo[]>([]);
  const [recent, setRecent] = useState<string[]>([]);
  const [msg, setMsg] = useState('');
  const [pending, setPending] = useState<{ x: number; y: number; cx: number; cy: number } | null>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const wrapRef = useRef<HTMLDivElement>(null);
  const [view, setView] = useState({ w: 800, h: 450 });
  const dir = joinPath(saveFolder, 'Screenshots');

  const refreshRecent = useCallback(() => { api.list(dir).then((l: string[]) => setRecent(l.filter((f) => /\.png$/i.test(f)).sort().reverse().slice(0, 8))).catch(() => {}); }, [dir]);
  useEffect(() => { refreshRecent(); api.listSources().then((l: SourceInfo[]) => setWins(l.filter((s) => s.kind === 'window'))).catch(() => {}); }, [refreshRecent]);

  const open = async (path: string) => {
    const bmp = await createImageBitmap(await (await fetch(mediaUrl(path) + '?t=' + Date.now())).blob());
    setImg({ path, bmp }); setAnns([]); setPast([]); refreshRecent();
  };
  const capture = async (mode: 'full' | 'window' | 'region' | 'scroll', sourceId?: string) => {
    setBusy(mode === 'scroll' ? L('Scrolling capture — keep your hands off the mouse', 'স্ক্রলিং ক্যাপচার — মাউস ধরবেন না') : L('Capturing…', 'ক্যাপচার হচ্ছে…'));
    const off = onTask('shot', (_l, n) => setBusy(`${L('Captured', 'ক্যাপচার')} ${n + 1}…`));
    try { const r = await api.shotCapture(mode, { sourceId }); if (r) await open(r.path); }
    catch (e: any) { setMsg(String(e?.message || e)); } finally { off(); setBusy(null); }
  };
  useEffect(() => { if (autoRegion) { capture('region').finally(() => onAutoDone?.()); } // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoRegion]);

  // fit the image in the stage
  useEffect(() => {
    const el = wrapRef.current; if (!el || !img) return;
    const fit = () => {
      const W = el.clientWidth - 32, H = el.clientHeight - 32;
      const a = img.bmp.width / img.bmp.height;
      let w = W, h = W / a; if (h > H) { h = H; w = H * a; }
      setView({ w: Math.max(50, Math.floor(w)), h: Math.max(50, Math.floor(h)) });
    };
    fit();
    const ro = new ResizeObserver(fit); ro.observe(el); return () => ro.disconnect();
  }, [img]);
  useEffect(() => {
    const c = canvasRef.current; if (!c || !img) return;
    c.width = img.bmp.width; c.height = img.bmp.height;
    drawShot(c.getContext('2d')!, img.bmp, c.width, c.height, anns);
  }, [img, anns]);

  const commit = (next: ShotAnn[]) => { setPast((p) => [...p.slice(-60), anns]); setAnns(next); };
  const undo = () => { setPast((p) => { if (!p.length) return p; setAnns(p[p.length - 1]); return p.slice(0, -1); }); };
  const toImg = (e: { clientX: number; clientY: number }) => {
    const r = canvasRef.current!.getBoundingClientRect();
    return { x: ((e.clientX - r.left) / r.width) * img!.bmp.width, y: ((e.clientY - r.top) / r.height) * img!.bmp.height };
  };
  const onDown = (e: React.PointerEvent) => {
    if (!img) return;
    const p = toImg(e);
    if (tool === 'text') { const r = canvasRef.current!.getBoundingClientRect(); const wr = wrapRef.current!.getBoundingClientRect(); setPending({ x: p.x, y: p.y, cx: e.clientX - wr.left, cy: e.clientY - wr.top + 0 * r.top }); return; }
    if (tool === 'step') { const n = anns.filter((a) => a.t === 'step').length + 1; commit([...anns, { t: 'step', x: p.x, y: p.y, n, color }]); return; }
    const el = e.currentTarget as HTMLElement; el.setPointerCapture(e.pointerId);
    const base = anns;
    const make = (q: { x: number; y: number }): ShotAnn => tool === 'arrow' ? { t: 'arrow', x1: p.x, y1: p.y, x2: q.x, y2: q.y, color }
      : tool === 'blur' ? { t: 'blur', x: p.x, y: p.y, w: q.x - p.x, h: q.y - p.y } : { t: 'highlight', x: p.x, y: p.y, w: q.x - p.x, h: q.y - p.y, color: color === '#ff5e3a' ? '#ffd24d' : color };
    setPast((pp) => [...pp.slice(-60), base]);
    const mv = (ev: PointerEvent) => setAnns([...base, make(toImg(ev))]);
    const up = () => { el.removeEventListener('pointermove', mv); el.removeEventListener('pointerup', up); };
    el.addEventListener('pointermove', mv); el.addEventListener('pointerup', up);
  };
  const pngBytes = async () => {
    const c = canvasRef.current!;
    const blob: Blob = await new Promise((r) => c.toBlob((b) => r(b!), 'image/png'));
    return blob.arrayBuffer();
  };
  const copy = async () => { await api.shotCopy(await pngBytes()); setMsg(L('Copied to clipboard', 'ক্লিপবোর্ডে কপি হয়েছে')); };
  const save = async () => {
    const name = basename(img!.path).replace(/\.png$/i, '') + ' (annotated).png';
    const out = await api.saveExportDialog(name, 'png');
    if (!out) return;
    await api.writeBinary(out, await pngBytes()); setMsg(L('Saved ', 'সেভ হয়েছে ') + basename(out)); refreshRecent();
  };
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      const tag = (e.target as HTMLElement)?.tagName; if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.ctrlKey && e.key.toLowerCase() === 'z') { e.preventDefault(); undo(); }
      if (e.ctrlKey && e.key.toLowerCase() === 'c' && img) { e.preventDefault(); copy(); }
    };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  });
  useEffect(() => { testBridge.shot = { open, setAnns, getAnns: () => anns, capture, pngBytes }; return () => { testBridge.shot = undefined; }; });
  useEffect(() => { if (!msg) return; const id = setTimeout(() => setMsg(''), 3000); return () => clearTimeout(id); }, [msg]);

  const tools: Array<[ShotTool, string, string]> = [['arrow', 'arrow', L('Arrow', 'তীর')], ['text', 'type', L('Text', 'লেখা')], ['blur', 'blur', L('Blur', 'ঝাপসা')], ['highlight', 'highlighter', L('Highlight', 'হাইলাইট')], ['step', 'list', L('Steps', 'ধাপ')]];
  return (
    <div className="shot">
      <div className="shotbar">
        <div className="grow"><div className="step">{L('Screenshot', 'স্ক্রিনশট')}</div><h1>{L('Capture & annotate', 'ক্যাপচার ও চিহ্নিত করুন')}</h1></div>
        <button className="btn accent" onClick={() => capture('region')}><Icon n="crop" s={15} />{L('Region', 'অংশ')}<span className="kbd">{hotkey}</span></button>
        <button className="btn" onClick={() => capture('full')}><Icon n="monitor" s={15} />{L('Full screen', 'পুরো স্ক্রিন')}</button>
        <select className="winsel" value="" onChange={(e) => { if (e.target.value) capture('window', e.target.value); }}>
          <option value="">{L('Window…', 'উইন্ডো…')}</option>
          {wins.map((w) => <option key={w.id} value={w.id}>{w.name.slice(0, 50)}</option>)}
        </select>
        <button className="btn" onClick={() => capture('scroll')} data-tip={L('Select an area, Cliqzen scrolls it and stitches one tall image', 'একটি অংশ বেছে নিন, Cliqzen নিজে স্ক্রল করে লম্বা ছবি জোড়া দেবে')}><Icon n="scroll" s={15} />{L('Scrolling', 'স্ক্রলিং')}</button>
      </div>
      <div className="shotbody">
        <div className="shotstage" ref={wrapRef}>
          {img ? <canvas ref={canvasRef} style={{ width: view.w, height: view.h, cursor: tool === 'text' ? 'text' : 'crosshair' }} onPointerDown={onDown} />
            : <div className="shotempty"><div className="pi"><Icon n="crop" s={28} /></div><h2>{L('Take a screenshot', 'স্ক্রিনশট নিন')}</h2><p>{L('Press', 'চাপুন')} <span className="kbd">{hotkey}</span> {L('anywhere, or pick a capture mode above.', 'যেকোনো জায়গা থেকে, অথবা উপরে একটি মোড বেছে নিন।')}</p></div>}
          {pending && <input className="shottext" autoFocus style={{ left: pending.cx, top: pending.cy }} placeholder={L('Type, then Enter', 'লিখে Enter চাপুন')}
            onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Enter') { const v = (e.target as HTMLInputElement).value.trim(); if (v) commit([...anns, { t: 'text', x: pending.x, y: pending.y, text: v, color }]); setPending(null); } if (e.key === 'Escape') setPending(null); }}
            onBlur={(e) => { const v = e.target.value.trim(); if (v) commit([...anns, { t: 'text', x: pending.x, y: pending.y, text: v, color }]); setPending(null); }} />}
          {busy && <div className="busy"><div><div className="spinner" />{busy}</div></div>}
        </div>
        <aside className="card shotside">
          <div className="lbl">{L('Annotate', 'চিহ্নিত করুন')}</div>
          <div className="shottools">{tools.map(([k, ic, l]) => <button key={k} className={'btn' + (tool === k ? ' sel' : '')} onClick={() => setTool(k)}><Icon n={ic} s={15} />{l}</button>)}</div>
          <div className="row">{COLORS.map((c) => <button key={c} className={'swatch' + (color === c ? ' sel' : '')} style={{ background: c, width: 26, height: 26 }} onClick={() => setColor(c)} />)}</div>
          <div className="row">
            <button className="btn small" disabled={!past.length} onClick={undo}><Icon n="undo" s={14} />{L('Undo', 'আনডু')}</button>
            <button className="btn small" disabled={!anns.length} onClick={() => commit([])}><Icon n="eraser" s={14} />{L('Clear', 'মুছুন')}</button>
          </div>
          <div className="col">
            <button className="btn primary" disabled={!img} onClick={copy}><Icon n="layers" s={15} />{L('Copy', 'কপি')} <span className="kbd">Ctrl C</span></button>
            <button className="btn" disabled={!img} onClick={save}><Icon n="save" s={15} />{L('Save PNG…', 'PNG সেভ…')}</button>
            <button className="btn ghost" onClick={() => api.openPath(dir)}><Icon n="folder" s={15} />{L('Screenshots folder', 'স্ক্রিনশট ফোল্ডার')}</button>
          </div>
          {img && <div className="muted" style={{ fontSize: 11.5 }}>{img.bmp.width} × {img.bmp.height}px · {basename(img.path)}</div>}
          {recent.length > 0 && <><div className="lbl" style={{ marginTop: 6 }}>{L('Recent', 'সাম্প্রতিক')}</div>
            <div className="shotrecent">{recent.map((f) => <button key={f} title={f} onClick={() => open(joinPath(dir, f))} style={{ backgroundImage: `url("${mediaUrl(joinPath(dir, f))}")` }} />)}</div></>}
          {msg && <div className="chip ok" style={{ alignSelf: 'flex-start' }}><Icon n="check" s={12} />{msg}</div>}
        </aside>
      </div>
    </div>
  );
}

/** Fullscreen region picker over the frozen screen (its own window). */
export function RegionPicker() {
  const [bg, setBg] = useState<{ dataUrl: string; mode: string } | null>(null);
  const [r, setR] = useState<{ x: number; y: number; w: number; h: number } | null>(null);
  const start = useRef<{ x: number; y: number } | null>(null);
  useEffect(() => { api.regionImage().then(setBg).catch(() => api.regionDone(null)); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => { if (e.key === 'Escape') api.regionDone(null); if (e.key === 'Enter' && r) api.regionDone(norm(r)); };
    window.addEventListener('keydown', onKey); return () => window.removeEventListener('keydown', onKey);
  });
  const norm = (q: { x: number; y: number; w: number; h: number }) => ({ x: Math.min(q.x, q.x + q.w), y: Math.min(q.y, q.y + q.h), w: Math.abs(q.w), h: Math.abs(q.h) });
  const n = r ? norm(r) : null;
  return (
    <div className="regionpick" style={{ backgroundImage: bg ? `url(${bg.dataUrl})` : undefined }}
      onPointerDown={(e) => { start.current = { x: e.clientX, y: e.clientY }; setR({ x: e.clientX, y: e.clientY, w: 0, h: 0 }); (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); }}
      onPointerMove={(e) => { if (start.current) setR({ ...start.current, w: e.clientX - start.current.x, h: e.clientY - start.current.y }); }}
      onPointerUp={() => { start.current = null; if (n && n.w > 3 && n.h > 3) api.regionDone(n); }}>
      <div className="dim" style={n ? { clipPath: `polygon(0 0,100% 0,100% 100%,0 100%,0 0,${n.x}px ${n.y}px,${n.x}px ${n.y + n.h}px,${n.x + n.w}px ${n.y + n.h}px,${n.x + n.w}px ${n.y}px,${n.x}px ${n.y}px)` } : undefined} />
      {n && <div className="sel" style={{ left: n.x, top: n.y, width: n.w, height: n.h }}><span>{Math.round(n.w * devicePixelRatio)} × {Math.round(n.h * devicePixelRatio)}</span></div>}
      <div className="hint">{bg?.mode === 'scroll' ? 'Drag over the area that scrolls · স্ক্রল হওয়া অংশটি টেনে বাছুন' : 'Drag to capture · টেনে অংশ বাছুন'} · Esc</div>
    </div>
  );
}
