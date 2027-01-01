import { useEffect, useRef, useState } from 'react';
import { api, type SourceInfo } from '../api';
import { useT } from '../i18n';
import { testBridge } from '../selftest';
import { Icon } from '../icons';
import { PhonePanel, TakesPanel, type ClipState } from './Recorder13';
import { useL } from '../L';

export interface RecorderConfig { source: SourceInfo | null; micId: string | null; systemAudio: boolean; webcamId: string | null; preferKind?: 'screen' | 'window' }
export interface ScheduleCfg { mode: 'at' | 'in' | 'window'; startAt: string; startInMin: number; stopAfterMin: number; windowMatch: string; armed: boolean; armedAt: number }

export function Switch({ on, onChange }: { on: boolean; onChange: (v: boolean) => void }) {
  return <button className={'switch' + (on ? ' on' : '')} onClick={() => onChange(!on)} aria-pressed={on} />;
}

export function Recorder(p: { cfg: RecorderConfig; setCfg: (c: RecorderConfig) => void; countdown: number; setCountdown: (n: number) => void; onStart: (c: RecorderConfig) => void; schedule: ScheduleCfg; setSchedule: (s: ScheduleCfg) => void; toggleKey?: string; markKey?: string; drawKey?: string;
  clip?: ClipState; setClip?: (c: ClipState) => void; onTake?: (retake: number | null) => void; onStitch?: () => void; clipBusy?: boolean; onPhoneDone?: (folder: string, file: string, durationMs: number) => void; toast?: (m: string) => void; initialTab?: 'screen' | 'window' | 'phone' }) {
  const t = useT();
  const L = useL();
  const [sources, setSources] = useState<SourceInfo[]>([]);
  const [tab, setTab] = useState<'screen' | 'window' | 'phone'>(p.initialTab ?? p.cfg.preferKind ?? p.cfg.source?.kind ?? 'screen');
  const [mics, setMics] = useState<MediaDeviceInfo[]>([]);
  const [cams, setCams] = useState<MediaDeviceInfo[]>([]);
  const camRef = useRef<HTMLVideoElement>(null);
  const meterRef = useRef<HTMLDivElement>(null);
  const { cfg, setCfg } = p;

  const [loading, setLoading] = useState(false);
  const refresh = async () => {
    setLoading(true);
    let list: SourceInfo[] = [];
    for (let attempt = 0; attempt < 3 && !list.length; attempt++) {
      try { list = await api.listSources(); } catch (e) { console.warn('listSources failed', e); }
      if (!list.length) await new Promise((r) => setTimeout(r, 600));
    }
    setLoading(false);
    setSources(list);
    if (!cfg.source || !list.find((s) => s.id === cfg.source!.id)) {
      const want = cfg.preferKind ?? 'screen';
      const first = list.find((s) => s.kind === want) ?? (want === 'window' ? null : list.find((s) => s.kind === 'screen') ?? list[0] ?? null);
      setCfg({ ...cfg, source: first });
    }
  };
  useEffect(() => {
    refresh();
    navigator.mediaDevices?.enumerateDevices().then((d) => {
      setMics(d.filter((x) => x.kind === 'audioinput'));
      setCams(d.filter((x) => x.kind === 'videoinput'));
    }).catch(() => {});
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => { testBridge.recorderReady = sources.length >= 0; }, [sources]);

  // live webcam preview
  useEffect(() => {
    let stream: MediaStream | null = null;
    if (cfg.webcamId) {
      navigator.mediaDevices.getUserMedia({ video: { deviceId: cfg.webcamId === 'default' ? undefined : { exact: cfg.webcamId } } })
        .then((s) => { stream = s; if (camRef.current) camRef.current.srcObject = s; }).catch(() => {});
    }
    return () => stream?.getTracks().forEach((tr) => tr.stop());
  }, [cfg.webcamId]);

  // live microphone level meter (18 bars)
  useEffect(() => {
    let stream: MediaStream | null = null, ctx: AudioContext | null = null, raf = 0, alive = true;
    const bars = () => [...(meterRef.current?.children ?? [])] as HTMLElement[];
    if (cfg.micId) {
      navigator.mediaDevices.getUserMedia({ audio: { deviceId: cfg.micId === 'default' ? undefined : { exact: cfg.micId } } }).then((s) => {
        if (!alive) { s.getTracks().forEach((tr) => tr.stop()); return; }
        stream = s; ctx = new AudioContext();
        const an = ctx.createAnalyser(); an.fftSize = 1024; ctx.createMediaStreamSource(s).connect(an);
        const buf = new Float32Array(an.fftSize); let level = 0;
        const loop = () => {
          raf = requestAnimationFrame(loop);
          if (document.hidden) return;
          an.getFloatTimeDomainData(buf);
          let sum = 0; for (let i = 0; i < buf.length; i++) sum += buf[i] * buf[i];
          const db = 20 * Math.log10(Math.sqrt(sum / buf.length) + 1e-6);
          const v = Math.max(0, Math.min(1, (db + 60) / 54));
          level = v > level ? v : level * 0.9 + v * 0.1;
          const n = Math.round(level * 18);
          bars().forEach((b, i) => { b.className = i < n ? (i >= 15 ? 'on r' : i >= 11 ? 'on y' : 'on') : ''; });
        };
        loop();
      }).catch(() => {});
    } else bars().forEach((b) => { b.className = ''; });
    return () => { alive = false; cancelAnimationFrame(raf); stream?.getTracks().forEach((tr) => tr.stop()); ctx?.close().catch(() => {}); };
  }, [cfg.micId]);

  const shown = sources.filter((s) => s.kind === tab);
  const tabs = (
    <div className="seg inline lg">
      <button className={tab === 'screen' ? 'active' : ''} onClick={() => setTab('screen')}><Icon n="monitor" s={14} />{t('screens')}</button>
      <button className={tab === 'window' ? 'active' : ''} onClick={() => setTab('window')}><Icon n="window" s={14} />{t('windows')}</button>
      <button className={tab === 'phone' ? 'active' : ''} onClick={() => setTab('phone')}><Icon n="phone" s={14} />{L('Phone', 'ফোন')}</button>
    </div>
  );
  if (tab === 'phone') return <div className="recorder"><div className="phonetabs">{tabs}</div><PhonePanel onDone={(f, file, d) => p.onPhoneDone?.(f, file, d)} toast={p.toast ?? (() => {})} /></div>;
  const ready = !!cfg.source;
  const schedModes: Array<['in' | 'at' | 'window', string, string]> = [['in', 'timer', t('timerMode')], ['at', 'clock', t('atTime')], ['window', 'window', t('onWindow')]];
  return (
    <div className="recorder">
      <section className="pick">
        <div className="ph">
          <div><div className="step">{t('step1')}</div><h1>{t('chooseSource')}</h1></div>
          <div className="grow" />
          {tabs}
          <button className="btn" style={{ height: 40 }} onClick={refresh}><Icon n="refresh" s={14} className={loading ? 'spin' : ''} />{t('refresh')}</button>
        </div>
        <div className="slbl">{tab === 'screen' ? t('screens') : t('windows')} <span>· {shown.length} {tab === 'screen' ? t('found') : t('openCount')}</span></div>
        {shown.length === 0 ? <div className="empty">{loading ? t('loading') : t('noSources')}</div> : (
          <div className={'sgrid ' + (tab === 'screen' ? 'screens' : 'wins')}>
            {shown.map((s) => (
              <div key={s.id} className={'src' + (cfg.source?.id === s.id ? ' sel' : '')} onClick={() => setCfg({ ...cfg, source: s, preferKind: s.kind })}>
                <div className="th" style={{ backgroundImage: s.thumbnail ? `url(${s.thumbnail})` : undefined }} />
                {cfg.source?.id === s.id && <span className="radio"><Icon n="check" s={14} /></span>}
                <div className="cap2">
                  {s.kind === 'screen' ? <Icon n="monitor" s={14} /> : <span className="appi"><Icon n="window" s={12} /></span>}
                  <b>{s.name}</b>{s.size && <span>{s.size.width} × {s.size.height}</span>}
                </div>
              </div>
            ))}
          </div>
        )}
      </section>
      <aside className="card setup">
        <div className="hd">
          <div><div className="step">{t('step2')}</div><h2>{t('audioCamTiming')}</h2></div>
          <span className={'chip ' + (ready ? 'ok' : 'warn')}><i className="dot" />{ready ? t('ready') : t('noSource')}</span>
        </div>
        <div className="sec">
          <div className="gl"><span className="ico" style={{ background: 'var(--ico-green)', color: 'var(--ok)' }}><Icon n="mic" s={14} /></span>{t('microphone')}</div>
          <select value={cfg.micId ?? ''} onChange={(e) => setCfg({ ...cfg, micId: e.target.value || null })}>
            <option value="">{t('off')}</option>
            <option value="default">Default</option>
            {mics.filter((m) => m.deviceId && m.deviceId !== 'default').map((m) => <option key={m.deviceId} value={m.deviceId}>{m.label || 'Microphone'}</option>)}
          </select>
          <div className="meter" ref={meterRef}>{Array.from({ length: 18 }, (_, i) => <i key={i} />)}</div>
        </div>
        <div className="sec">
          <div className="gl between">
            <span className="row" style={{ gap: 10 }}><span className="ico" style={{ background: 'var(--ico-ind)', color: 'var(--ind)' }}><Icon n="vol" s={14} /></span><span>{t('systemAudio')}<div className="sub">{t('sysAudioSub')}</div></span></span>
            <Switch on={cfg.systemAudio} onChange={(v) => setCfg({ ...cfg, systemAudio: v })} />
          </div>
        </div>
        <div className="sec">
          <div className="gl"><span className="ico" style={{ background: 'var(--ico-pink)', color: 'var(--ico-pinktx)' }}><Icon n="webcam" s={14} /></span>{t('webcam')}</div>
          <div className="camrow">
            <select className="grow" value={cfg.webcamId ?? ''} onChange={(e) => setCfg({ ...cfg, webcamId: e.target.value || null })}>
              <option value="">{t('off')}</option>
              <option value="default">Default</option>
              {cams.filter((m) => m.deviceId && m.deviceId !== 'default').map((m) => <option key={m.deviceId} value={m.deviceId}>{m.label || 'Camera'}</option>)}
            </select>
            {cfg.webcamId && <video ref={camRef} className="camprev" autoPlay muted playsInline />}
          </div>
        </div>
        <div className="sec">
          <div className="gl"><span className="ico" style={{ background: 'var(--ico-org)', color: 'var(--ico-orgtx)' }}><Icon n="timer" s={14} /></span>{t('countdown')}</div>
          <div className="seg">
            {[0, 3, 5].map((n) => <button key={n} className={p.countdown === n ? 'active' : ''} onClick={() => p.setCountdown(n)}>{n === 0 ? t('off') : `${n} s`}</button>)}
          </div>
        </div>
        <div className="sec">
          <div className="gl"><span className="ico" style={{ background: 'var(--ico-cyan)', color: 'var(--ico-cyantx)' }}><Icon n="calclock" s={14} /></span>{t('schedule')}</div>
          <div className="seg">
            {schedModes.map(([m, ic, label]) => <button key={m} className={p.schedule.mode === m ? 'active' : ''} onClick={() => p.setSchedule({ ...p.schedule, mode: m })}><Icon n={ic} s={14} />{label}</button>)}
          </div>
          <div className="sch">
            {p.schedule.mode === 'in' && <label className="f">{t('startIn')}<input type="number" min={0} step={0.5} value={p.schedule.startInMin} onChange={(e) => p.setSchedule({ ...p.schedule, startInMin: +e.target.value })} /></label>}
            {p.schedule.mode === 'at' && <label className="f">{t('startAt')}<input type="datetime-local" value={p.schedule.startAt} onChange={(e) => p.setSchedule({ ...p.schedule, startAt: e.target.value })} /></label>}
            {p.schedule.mode === 'window' && <label className="f" title={t('autoStartWindow')}>{t('autoStartWindow')}<input placeholder="Chrome, Zoom…" value={p.schedule.windowMatch} onChange={(e) => p.setSchedule({ ...p.schedule, windowMatch: e.target.value })} /></label>}
            <label className="f">{t('stopAfter')}<input type="number" min={0} step={1} value={p.schedule.stopAfterMin} onChange={(e) => p.setSchedule({ ...p.schedule, stopAfterMin: +e.target.value })} /></label>
          </div>
          <button className={'btn' + (p.schedule.armed ? ' primary' : '')} disabled={!cfg.source && p.schedule.mode !== 'window'} onClick={() => p.setSchedule({ ...p.schedule, armed: !p.schedule.armed, armedAt: Date.now() })}>
            <Icon n={p.schedule.armed ? 'pause' : 'play'} s={12} />{p.schedule.armed ? t('disarm') + ' · ' + t('armed') : t('arm')}
          </button>
        </div>
        {p.clip && p.setClip && <TakesPanel clip={p.clip} setClip={p.setClip} onRecord={(i) => p.onTake?.(i)} onStitch={() => p.onStitch?.()} busy={!!p.clipBusy} />}
        <div className="tools2">
          <button className="btn" onClick={() => api.prompterShow()}><Icon n="scroll" s={14} />{t('teleprompter')}</button>
          <button className="btn" onClick={() => api.drawToggle()} data-tip={p.drawKey}><Icon n="pen" s={14} />{t('draw')}</button>
        </div>
        <div className="go">
          <button className="startbtn" disabled={!cfg.source} onClick={() => (p.clip?.on ? p.onTake?.(null) : p.onStart(cfg))}><span className="dot" />{p.clip?.on ? L(`Record take ${p.clip.takes.length + 1}`, `টেক ${p.clip.takes.length + 1} রেকর্ড`) : t('startRecording')}{p.toggleKey && <span className="kbd">{p.toggleKey}</span>}</button>
          <div className="hints">
            {p.markKey && <span><span className="kbd">{p.markKey}</span>{t('markAZoom')}</span>}
            {p.drawKey && <span><span className="kbd">{p.drawKey}</span>{t('draw').toLowerCase()}</span>}
          </div>
        </div>
      </aside>
    </div>
  );
}
