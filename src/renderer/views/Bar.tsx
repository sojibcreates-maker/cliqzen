// v1.4 floating recorder bar (own window, always on top, frameless, draggable, excluded from captures).
import { useEffect, useRef, useState } from 'react';
import { api } from '../api';
import { Icon } from '../icons';

interface BarState { phase: 'idle' | 'countdown' | 'recording' | 'paused'; n?: number; startEpoch?: number; lang?: 'en' | 'bn'; mic?: boolean; cam?: boolean }
const L = (lang: string, en: string, bn: string) => (lang === 'bn' ? bn : en);
const fmt = (ms: number) => { const s = Math.floor(ms / 1000); return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`; };

export function FloatingBar() {
  const [st, setSt] = useState<BarState>({ phase: 'idle' });
  const [mic, setMic] = useState(true);
  const [cam, setCam] = useState(false);
  const [menu, setMenu] = useState(false);
  const [lang, setLang] = useState<'en' | 'bn'>('en');
  const [level, setLevel] = useState(0);
  const [elapsed, setElapsed] = useState(0);
  const [flash, setFlash] = useState(false);
  const flashTimer = useRef<ReturnType<typeof setTimeout> | null>(null);
  const showFlash = () => { setFlash(true); if (flashTimer.current) clearTimeout(flashTimer.current); flashTimer.current = setTimeout(() => setFlash(false), 1200); };
  const acc = useRef(0), last = useRef(Date.now()), phase = useRef(st.phase);
  useEffect(() => { api.getSettings().then((s: any) => setLang(s.language)).catch(() => {}); }, []);
  useEffect(() => { const off = api.on('bar:state', (s: BarState) => { if (s.lang) setLang(s.lang); setSt((p) => ({ ...p, ...s })); if (s.mic != null) setMic(s.mic); if (s.cam != null) setCam(s.cam); }); return () => { off(); }; }, []);
  useEffect(() => { phase.current = st.phase; if (st.phase === 'countdown' || st.phase === 'idle') { acc.current = 0; setElapsed(0); } }, [st.phase]);
  useEffect(() => { const id = setInterval(() => { const now = Date.now(); if (phase.current === 'recording') acc.current += now - last.current; last.current = now; setElapsed(acc.current); }, 200); return () => clearInterval(id); }, []);
  // live mic level (only while recording/paused — never hold the mic open while idle)
  useEffect(() => {
    if (!mic || (st.phase !== 'recording' && st.phase !== 'paused')) { setLevel(0); return; }
    let stream: MediaStream | null = null, raf = 0, ctx: AudioContext | null = null, dead = false;
    navigator.mediaDevices?.getUserMedia({ audio: true }).then((s) => {
      if (dead) { s.getTracks().forEach((t) => t.stop()); return; }
      stream = s; ctx = new AudioContext(); const an = ctx.createAnalyser(); an.fftSize = 512; ctx.createMediaStreamSource(s).connect(an);
      const buf = new Float32Array(an.fftSize);
      const tick = () => { an.getFloatTimeDomainData(buf); let sum = 0; for (const v of buf) sum += v * v; setLevel(Math.min(1, Math.sqrt(sum / buf.length) * 6)); raf = requestAnimationFrame(tick); };
      tick();
    }).catch(() => {});
    return () => { dead = true; cancelAnimationFrame(raf); stream?.getTracks().forEach((t) => t.stop()); ctx?.close().catch(() => {}); };
  }, [mic, st.phase]);
  useEffect(() => { api.barResize(menu ? 236 : 64); }, [menu]);
  useEffect(() => { const off = api.on('bar:flash', () => showFlash()); return () => { off(); }; }, []);
  const send = (cmd: string, extra: Record<string, unknown> = {}) => api.barCommand({ cmd, mic, cam, ...extra });
  const rec = st.phase === 'recording' || st.phase === 'paused';
  const start = (kind: 'screen' | 'window' | 'region') => { setMenu(false); send('record', { kind }); };
  const bars = Array.from({ length: 6 }, (_, i) => level * 6 > i);
  return (
    <div className="fbar-wrap" style={{ position: 'relative' }}>
      {flash && <div style={{ position: 'absolute', inset: 0, display: 'flex', alignItems: 'center', justifyContent: 'center', pointerEvents: 'none', zIndex: 5 }}>
        <span style={{ background: '#e5484d', color: '#fff', font: '700 12.5px var(--font)', padding: '6px 14px', borderRadius: 999, boxShadow: '0 6px 18px rgba(190,40,45,.35)' }}>✕ {L(lang, 'Mistake marked', 'ভুল চিহ্নিত')}</span>
      </div>}
      <div className={'fbar' + (rec ? ' rec' : '')}>
        <span className="fgrip" title={L(lang, 'Drag', 'টেনে সরান')}><Icon n="grip" s={14} /></span>
        <img src="./logo.png" alt="" className="flogo" />
        {st.phase === 'countdown' ? <div className="fcount">{st.n}</div> : rec ? <>
          <span className={'fdot' + (st.phase === 'paused' ? ' paused' : '')} />
          <span className="ftime">{fmt(elapsed)}</span>
          <button className="fbtn" onClick={() => send(st.phase === 'paused' ? 'resume' : 'pause')} title="Ctrl+Shift+P"><Icon n={st.phase === 'paused' ? 'play' : 'pause'} s={14} />{st.phase === 'paused' ? L(lang, 'Resume', 'চালু') : L(lang, 'Pause', 'বিরতি')}</button>
          <button className="fbtn icon" style={{ color: '#e5484d' }} onClick={async () => { if (await api.recMistake()) showFlash(); }} title={L(lang, 'Mark mistake / retake · Ctrl+Shift+M', 'ভুল / রিটেক চিহ্নিত · Ctrl+Shift+M')} aria-label={L(lang, 'Mark mistake', 'ভুল চিহ্নিত')}><Icon n="x" s={15} /></button>
          <button className="fbtn stop" onClick={() => send('stop')} title="Ctrl+Shift+R"><Icon n="stop" s={13} />{L(lang, 'Stop', 'থামান')}</button>
        </> : <>
          <div className="fsplit">
            <button className="fbtn recbtn" onClick={() => start('screen')} title={L(lang, 'Record full screen · Ctrl+Shift+R', 'পুরো স্ক্রিন রেকর্ড · Ctrl+Shift+R')}><span className="fdot" />{L(lang, 'Record', 'রেকর্ড')}</button>
            <button className="fbtn recbtn caret" onClick={() => setMenu(!menu)} aria-label="source"><Icon n="chev" s={13} /></button>
          </div>
          <span className="ftime muted">00:00</span>
        </>}
        <span className="fsep" />
        <button className={'fbtn icon' + (cam ? ' on' : '')} onClick={() => { const v = !cam; setCam(v); send('cam', { on: v }); }} title={L(lang, 'Webcam bubble', 'ওয়েবক্যাম বাবল')}><Icon n={cam ? 'webcam' : 'camoff'} s={15} /></button>
        <button className={'fbtn icon' + (mic ? ' on' : '')} onClick={() => { const v = !mic; setMic(v); send('mic', { on: v }); }} title={L(lang, 'Microphone', 'মাইক্রোফোন')}><Icon n={mic ? 'mic' : 'micoff'} s={15} /></button>
        <span className="flevel">{bars.map((on, i) => <i key={i} className={on ? 'on' : ''} style={{ height: 5 + i * 2 }} />)}</span>
        <span className="fsep" />
        <button className="fbtn icon" onClick={() => send('open')} title={L(lang, 'Open Cliqzen', 'ক্লিকজেন খুলুন')}><Icon n="full" s={14} /></button>
        <button className="fbtn icon" onClick={() => api.barHide()} title={L(lang, 'Hide bar (tray icon brings it back)', 'বার লুকান (ট্রে থেকে আবার আনুন)')}><Icon n="x" s={14} /></button>
      </div>
      {menu && !rec && <div className="fmenu">
        <button onClick={() => start('screen')}><Icon n="monitor" s={15} /><span><b>{L(lang, 'Full screen', 'পুরো স্ক্রিন')}</b><em>{L(lang, 'Primary display', 'প্রধান ডিসপ্লে')}</em></span></button>
        <button onClick={() => start('window')}><Icon n="window" s={15} /><span><b>{L(lang, 'Window…', 'উইন্ডো…')}</b><em>{L(lang, 'Pick an app window', 'একটি অ্যাপ উইন্ডো বাছুন')}</em></span></button>
        <button onClick={() => start('region')}><Icon n="region" s={15} /><span><b>{L(lang, 'Region…', 'অংশ…')}</b><em>{L(lang, 'Drag a rectangle', 'একটি চতুর্ভুজ টানুন')}</em></span></button>
      </div>}
    </div>
  );
}

/** Region picker for recording: drag a rectangle over the screen; Esc cancels. */
export function RegionRecPicker() {
  const [a, setA] = useState<{ x: number; y: number } | null>(null);
  const [b, setB] = useState<{ x: number; y: number } | null>(null);
  useEffect(() => { const k = (e: KeyboardEvent) => { if (e.key === 'Escape') api.regionRecDone(null); }; window.addEventListener('keydown', k); return () => window.removeEventListener('keydown', k); }, []);
  const r = a && b ? { x: Math.min(a.x, b.x), y: Math.min(a.y, b.y), w: Math.abs(a.x - b.x), h: Math.abs(a.y - b.y) } : null;
  return (
    <div className="regrec" onPointerDown={(e) => { setA({ x: e.clientX, y: e.clientY }); setB({ x: e.clientX, y: e.clientY }); }}
      onPointerMove={(e) => { if (a) setB({ x: e.clientX, y: e.clientY }); }}
      onPointerUp={() => { if (r && r.w > 20 && r.h > 20) api.regionRecDone({ x: r.x / innerWidth, y: r.y / innerHeight, w: r.w / innerWidth, h: r.h / innerHeight }); else { setA(null); setB(null); } }}>
      {!r && <div className="regrec-hint">Drag to choose the area to record · Esc to cancel</div>}
      {r && <div className="regrec-box" style={{ left: r.x, top: r.y, width: r.w, height: r.h }}><span>{Math.round(r.w * devicePixelRatio)} × {Math.round(r.h * devicePixelRatio)}</span></div>}
    </div>
  );
}
