import { useEffect, useRef, useState } from 'react';
import { api, type AppSettings } from '../api';
import { Icon } from '../icons';

/** Live drawing / highlighter overlay (captured in the recording). Ctrl+Shift+D toggles it. */
export function DrawOverlay() {
  const cv = useRef<HTMLCanvasElement>(null);
  const [tool, setTool] = useState<'pen' | 'highlighter' | 'arrow'>('pen');
  const [color, setColor] = useState('#ff4d5e');
  const [fade, setFade] = useState(true);
  const strokes = useRef<Array<{ pts: Array<[number, number]>; tool: string; color: string; t: number }>>([]);
  const drawing = useRef(false);
  useEffect(() => {
    const c = cv.current!; const resize = () => { c.width = innerWidth * devicePixelRatio; c.height = innerHeight * devicePixelRatio; };
    resize(); addEventListener('resize', resize);
    const off = api.on('draw:state', (on: boolean) => { if (!on) strokes.current = []; });
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') api.drawToggle(false); if (e.key.toLowerCase() === 'c') strokes.current = []; };
    addEventListener('keydown', key);
    let raf = 0;
    const loop = () => {
      raf = requestAnimationFrame(loop);
      const ctx = c.getContext('2d')!; const d = devicePixelRatio;
      ctx.clearRect(0, 0, c.width, c.height);
      const now = Date.now();
      strokes.current = strokes.current.filter((s) => !fade || drawing.current || now - s.t < 4000);
      for (const s of strokes.current) {
        const age = fade ? Math.max(0, Math.min(1, (4000 - (now - s.t)) / 800)) : 1;
        ctx.globalAlpha = (s.tool === 'highlighter' ? 0.35 : 1) * age;
        ctx.strokeStyle = s.color; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
        ctx.lineWidth = (s.tool === 'highlighter' ? 26 : 5) * d;
        ctx.beginPath(); s.pts.forEach(([x, y], i) => (i ? ctx.lineTo(x * d, y * d) : ctx.moveTo(x * d, y * d))); ctx.stroke();
        if (s.tool === 'arrow' && s.pts.length > 1) {
          const [x1, y1] = s.pts[s.pts.length - 1], [x0, y0] = s.pts[Math.max(0, s.pts.length - 6)];
          const a = Math.atan2(y1 - y0, x1 - x0), h = 22;
          ctx.beginPath(); ctx.moveTo(x1 * d, y1 * d);
          ctx.lineTo((x1 - Math.cos(a - 0.5) * h) * d, (y1 - Math.sin(a - 0.5) * h) * d);
          ctx.moveTo(x1 * d, y1 * d); ctx.lineTo((x1 - Math.cos(a + 0.5) * h) * d, (y1 - Math.sin(a + 0.5) * h) * d); ctx.stroke();
        }
      }
      ctx.globalAlpha = 1;
    };
    loop();
    return () => { cancelAnimationFrame(raf); off(); removeEventListener('keydown', key); removeEventListener('resize', resize); };
  }, [fade]);
  const down = (e: React.PointerEvent) => { drawing.current = true; strokes.current.push({ pts: [[e.clientX, e.clientY]], tool, color, t: Date.now() }); };
  const move = (e: React.PointerEvent) => { if (!drawing.current) return; const s = strokes.current[strokes.current.length - 1]; s.pts.push([e.clientX, e.clientY]); s.t = Date.now(); };
  const up = () => { drawing.current = false; };
  return (
    <div style={{ position: 'fixed', inset: 0, cursor: 'crosshair' }}>
      <canvas ref={cv} style={{ width: '100%', height: '100%' }} onPointerDown={down} onPointerMove={move} onPointerUp={up} />
      <div className="drawbar">
        {(['pen', 'highlighter', 'arrow'] as const).map((t) => <button key={t} className={tool === t ? 'on' : ''} title={t} onClick={() => setTool(t)}><Icon n={t === 'pen' ? 'pen' : t === 'highlighter' ? 'highlighter' : 'arrow'} s={16} /></button>)}
        <span className="sep" />
        {['#ff4d5e', '#ffc94a', '#3ddc97', '#5b8cff', '#ffffff'].map((c) => <button key={c} className={'sw' + (color === c ? ' on' : '')} style={{ background: c }} onClick={() => setColor(c)} aria-label={c} />)}
        <span className="sep" />
        <button className={fade ? 'on' : ''} onClick={() => setFade(!fade)} title="Fade strokes"><Icon n="hourglass" s={16} /></button>
        <button onClick={() => (strokes.current = [])} title="Clear (C)"><Icon n="eraser" s={16} /></button>
        <button className="x" onClick={() => api.drawToggle(false)} title="Close (Esc / Ctrl+Shift+D)"><Icon n="x" s={16} /></button>
      </div>
    </div>
  );
}

/** Teleprompter: scrolling script, always on top, excluded from screen capture. */
export function Teleprompter() {
  const [s, setS] = useState<AppSettings | null>(null);
  const [playing, setPlaying] = useState(false);
  const [edit, setEdit] = useState(false);
  const box = useRef<HTMLDivElement>(null);
  useEffect(() => { api.getSettings().then(setS); }, []);
  useEffect(() => {
    if (!playing || !s) return;
    let raf = 0, last = performance.now();
    const loop = (t: number) => { raf = requestAnimationFrame(loop); const el = box.current; if (el) el.scrollTop += ((t - last) / 1000) * s.teleprompter.speed; last = t; };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [playing, s]);
  if (!s) return null;
  const tp = s.teleprompter;
  const save = async (patch: Partial<typeof tp>) => setS(await api.setSettings({ teleprompter: { ...tp, ...patch } }));
  return (
    <div className="prompter">
      <div className="pbar">
        <span className="ttl"><img src="./logo.png" alt="" />Teleprompter</span>
        <button className="play" onClick={() => setPlaying(!playing)} title="Play / pause"><Icon n={playing ? 'pause' : 'play'} s={13} /></button>
        <button onClick={() => { if (box.current) box.current.scrollTop = 0; }} title="Back to top"><Icon n="totop" s={14} /></button>
        <label>Speed <input type="range" min={5} max={200} value={tp.speed} onChange={(e) => save({ speed: +e.target.value })} /></label>
        <label>Size <input type="range" min={18} max={80} value={tp.fontSize} onChange={(e) => save({ fontSize: +e.target.value })} /></label>
        <button className={tp.mirror ? 'on' : ''} onClick={() => save({ mirror: !tp.mirror })} title="Mirror"><Icon n="flip" s={14} /></button>
        <button className={edit ? 'on' : ''} onClick={() => setEdit(!edit)} title="Edit script"><Icon n={edit ? 'check' : 'edit'} s={14} /></button>
        <div style={{ flex: 1 }} />
        <button className="x" onClick={() => api.prompterClose()} title="Close"><Icon n="x" s={14} /></button>
      </div>
      {edit ? <textarea className="ptext" value={tp.text} onChange={(e) => save({ text: e.target.value })} />
        : <div ref={box} className="pscroll" style={{ fontSize: tp.fontSize, transform: tp.mirror ? 'scaleX(-1)' : undefined }}><div style={{ height: '40%' }} />{tp.text}<div style={{ height: '80%' }} /></div>}
      <div className="pnote"><Icon n="eye" s={11} />Hidden from recordings</div>
    </div>
  );
}

/** Floating webcam preview on the chosen monitor (excluded from capture; the webcam is recorded separately). */
export function CamPreview() {
  const v = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    let stream: MediaStream | null = null;
    const off = api.on('campreview:device', async (id: string) => {
      stream?.getTracks().forEach((t) => t.stop());
      stream = await navigator.mediaDevices.getUserMedia({ video: { deviceId: id && id !== 'default' ? { exact: id } : undefined } }).catch(() => null);
      if (v.current && stream) v.current.srcObject = stream;
    });
    return () => { off(); stream?.getTracks().forEach((t) => t.stop()); };
  }, []);
  return <div className="campv"><video ref={v} autoPlay muted playsInline /></div>;
}
