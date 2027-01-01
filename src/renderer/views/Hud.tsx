import { useEffect, useRef, useState } from 'react';
import { api, fmtTime } from '../api';
import { dicts } from '../i18n';
import { Icon } from '../icons';

interface HudState { phase: 'countdown' | 'recording' | 'paused' | 'idle'; n?: number; startEpoch?: number; lang?: 'en' | 'bn' }

export function Hud() {
  const [st, setSt] = useState<HudState>({ phase: 'idle' });
  const [elapsed, setElapsed] = useState(0);
  const [flash, setFlash] = useState(false);
  const [lang, setLang] = useState<'en' | 'bn'>('en');
  useEffect(() => {
    const off1 = api.on('hud:state', (s: HudState) => {
      if (s.lang) setLang(s.lang);
      setSt((prev) => ({ ...prev, ...s }));
    });
    const off2 = api.on('hud:flash', () => { setFlash(true); setTimeout(() => setFlash(false), 400); });
    return () => { off1(); off2(); };
  }, []);
  const accRef = useRef(0);
  const lastRef = useRef(Date.now());
  const phaseRef = useRef(st.phase);
  useEffect(() => { phaseRef.current = st.phase; if (st.phase === 'countdown') { accRef.current = 0; setElapsed(0); } }, [st.phase]);
  useEffect(() => {
    const id = setInterval(() => {
      const now = Date.now();
      if (phaseRef.current === 'recording') accRef.current += now - lastRef.current;
      lastRef.current = now;
      setElapsed(accRef.current);
    }, 200);
    return () => clearInterval(id);
  }, []);
  const t = dicts[lang];
  if (st.phase === 'countdown') {
    return <div className="hud"><img src="./logo.png" /><div className="count">{st.n}</div><button onClick={() => api.hudCommand('cancel')}><Icon n="x" s={14} />{t.cancel}</button></div>;
  }
  const paused = st.phase === 'paused';
  return (
    <div className={'hud' + (flash ? ' flash' : '')}>
      <div className={'dot' + (paused ? ' paused' : '')} />
      <div className="t">{fmtTime(elapsed)}</div>
      <div style={{ flex: 1 }} />
      <button title={t.hudMark + ' (Ctrl+Alt+Z)'} onClick={() => api.hudCommand('mark')}><Icon n="zoom" s={16} /></button>
      <button onClick={() => api.hudCommand(paused ? 'resume' : 'pause')}><Icon n={paused ? 'play' : 'pause'} s={14} />{paused ? t.resume : t.pause}</button>
      <button className="stop" onClick={() => api.hudCommand('stop')}><Icon n="stop" s={14} />{t.stop}</button>
    </div>
  );
}
