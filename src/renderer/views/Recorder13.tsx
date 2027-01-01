// v1.3 recorder additions: Android phone over USB (bundled scrcpy) and clip mode with retakes.
import { useEffect, useRef, useState } from 'react';
import { api, fmtTime } from '../api';
import { useL } from '../L';
import { Icon } from '../icons';
import { Switch } from './Recorder';
import type { TakeInfo } from '../../core/retake';
import { testBridge } from '../selftest';

export interface PhoneStatus { scrcpy: boolean; adb: boolean; platformOk: boolean; devices: Array<{ serial: string; state: string; model?: string }>; error: string | null; running: boolean }

export function PhonePanel({ onDone, toast }: { onDone: (folder: string, file: string, durationMs: number) => void; toast: (m: string) => void }) {
  const L = useL();
  const [st, setSt] = useState<PhoneStatus | null>(null);
  const [serial, setSerial] = useState('');
  const [maxSize, setMaxSize] = useState(1920);
  const [audio, setAudio] = useState(true);
  const [touches, setTouches] = useState(true);
  const [rec, setRec] = useState<{ folder: string; file: string; t0: number } | null>(null);
  const [now, setNow] = useState(Date.now());
  const [log, setLog] = useState('');
  const poll = useRef<number | null>(null);
  const refresh = () => api.phoneStatus().then((s: PhoneStatus) => { setSt(s); const ok = s.devices.find((d) => d.state === 'device'); if (ok && !serial) setSerial(ok.serial); }).catch((e: any) => setSt({ scrcpy: false, adb: false, platformOk: false, devices: [], error: String(e?.message || e), running: false }));
  useEffect(() => { refresh(); poll.current = window.setInterval(() => { if (!rec) refresh(); }, 3000); return () => { if (poll.current) clearInterval(poll.current); }; // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [rec]);
  useEffect(() => { if (!rec) return; const id = setInterval(() => setNow(Date.now()), 500); return () => clearInterval(id); }, [rec]);
  useEffect(() => { const off = api.on('phone:exit', (e: { code: number | null; log: string; folder: string }) => { setLog(e.log); if (rec && e.folder === rec.folder) { const r = rec; setRec(null); onDone(r.folder, r.file, Date.now() - r.t0); } }); return () => { off(); }; }, [rec, onDone]);
  useEffect(() => { testBridge.phone = { status: () => st, refresh }; });
  const ready = st?.devices.some((d) => d.state === 'device');
  const unauth = st?.devices.some((d) => d.state === 'unauthorized');
  const start = async () => {
    try { const r = await api.phoneStart({ serial: serial || undefined, maxSize: maxSize || undefined, audio, showTouches: touches }); setRec({ folder: r.folder, file: r.file, t0: Date.now() }); setLog(''); }
    catch (e: any) { toast(String(e?.message || e)); }
  };
  const stop = async () => { const r = await api.phoneStop(); if (r && rec) { const x = rec; setRec(null); onDone(x.folder, r.file, r.durationMs); } };
  const steps: Array<[string, string, string]> = [
    ['phone', L('Turn on Developer options', 'ডেভেলপার অপশন চালু করুন'), L('Settings → About phone → tap "Build number" 7 times.', 'Settings → About phone → "Build number"-এ ৭ বার ট্যাপ করুন।')],
    ['settings', L('Enable USB debugging', 'USB ডিবাগিং চালু করুন'), L('Settings → System → Developer options → USB debugging: on.', 'Settings → System → Developer options → USB debugging চালু।')],
    ['link', L('Connect the USB cable', 'USB কেবল লাগান'), L('Use a data cable (not charge-only). Choose "File transfer" if the phone asks.', 'ডেটা কেবল ব্যবহার করুন (শুধু চার্জিং নয়)। ফোন জিজ্ঞেস করলে "File transfer" বেছে নিন।')],
    ['check', L('Tap "Allow" on the phone', 'ফোনে "Allow" চাপুন'), L('Tick "Always allow from this computer" so it does not ask again.', '"Always allow from this computer" টিক দিন, তাহলে আর জিজ্ঞেস করবে না।')],
  ];
  return <>
    <section className="pick phone">
      <div className="ph">
        <div><div className="step">{L('Android phone · USB', 'অ্যান্ড্রয়েড ফোন · USB')}</div><h1>{L('Record your phone screen', 'ফোনের স্ক্রিন রেকর্ড করুন')}</h1></div>
        <div className="grow" />
        <button className="btn" style={{ height: 40 }} onClick={refresh}><Icon n="refresh" s={14} />{L('Refresh', 'রিফ্রেশ')}</button>
      </div>
      <div className="phonegrid">
        <div className="phonemock"><div className="pm"><div className="pmcam" />{rec ? <div className="pmrec"><i />{fmtTime(now - rec.t0)}</div> : <Icon n="phone" s={42} />}</div></div>
        <div className="col" style={{ gap: 12 }}>
          {!st ? <div className="note">{L('Checking…', 'দেখা হচ্ছে…')}</div> : !st.platformOk ? <div className="note">{L('Phone recording uses the bundled scrcpy.exe and works on Windows.', 'ফোন রেকর্ডিং বান্ডেল করা scrcpy.exe ব্যবহার করে — উইন্ডোজে কাজ করে।')}</div>
            : !st.scrcpy ? <div className="note" style={{ color: 'var(--danger)' }}>{L('scrcpy is missing from the app folder (resources\\scrcpy). Reinstall Cliqzen.', 'অ্যাপ ফোল্ডারে scrcpy নেই (resources\\scrcpy)। Cliqzen আবার ইনস্টল করুন।')}</div> : null}
          {st?.devices.length ? st.devices.map((d) => (
            <label key={d.serial} className={'devrow' + (serial === d.serial ? ' sel' : '')}>
              <input type="radio" checked={serial === d.serial} onChange={() => setSerial(d.serial)} disabled={d.state !== 'device'} />
              <Icon n="phone" s={16} /><b className="grow">{d.model || d.serial}</b>
              <span className={'chip sm ' + (d.state === 'device' ? 'ok' : 'warn')}>{d.state === 'device' ? L('ready', 'প্রস্তুত') : d.state === 'unauthorized' ? L('tap Allow on phone', 'ফোনে Allow চাপুন') : d.state}</span>
            </label>
          )) : st?.platformOk && <div className="note">{L('No phone found yet. Follow the steps on the right, then it appears here automatically.', 'এখনো কোনো ফোন পাওয়া যায়নি। ডানের ধাপগুলো মানুন, তারপর এখানে নিজে থেকেই দেখাবে।')}{st.error ? <div className="muted" style={{ fontSize: 11, marginTop: 4 }}>{st.error.slice(0, 160)}</div> : null}</div>}
          {unauth && <div className="note" style={{ color: 'var(--orgtx)' }}>{L('Your phone is asking "Allow USB debugging?" — tap Allow.', 'আপনার ফোনে "Allow USB debugging?" দেখাচ্ছে — Allow চাপুন।')}</div>}
          <div className="kv"><span className="lbl">{L('Quality', 'মান')}</span>
            <div className="seg">{[[1280, '720p'], [1920, '1080p'], [0, L('Full', 'সম্পূর্ণ')]].map(([v, l]) => <button key={String(v)} className={maxSize === v ? 'active' : ''} onClick={() => setMaxSize(v as number)}>{l}</button>)}</div></div>
          <div className="toggle"><span className="lbl">{L('Phone audio (Android 11+)', 'ফোনের অডিও (Android 11+)')}</span><Switch on={audio} onChange={setAudio} /></div>
          <div className="toggle"><span className="lbl">{L('Show touches', 'টাচ দেখান')}</span><Switch on={touches} onChange={setTouches} /></div>
          {rec ? <button className="startbtn stop" onClick={stop}><span className="sq" />{L('Stop phone recording', 'ফোন রেকর্ডিং থামান')} · {fmtTime(now - rec.t0)}</button>
            : <button className="startbtn" disabled={!ready} onClick={start}><span className="dot" />{L('Start phone recording', 'ফোন রেকর্ডিং শুরু')}</button>}
          <div className="muted" style={{ fontSize: 11.5 }}>{L('A mirror window opens on your PC while it records. The video opens in the editor with a phone frame.', 'রেকর্ডের সময় পিসিতে একটি মিরর উইন্ডো খোলে। ভিডিওটি ফোন ফ্রেমসহ এডিটরে খুলবে।')}</div>
          {log && <details><summary className="muted" style={{ fontSize: 11 }}>scrcpy log</summary><pre className="log">{log}</pre></details>}
        </div>
      </div>
    </section>
    <aside className="card setup">
      <div className="hd"><div><div className="step">{L('First time only', 'শুধু প্রথমবার')}</div><h2>{L('Set up your phone', 'ফোন সেটআপ')}</h2></div></div>
      {steps.map(([ic, h, p], i) => <div className="sec gstep" key={i}><span className="gn">{i + 1}</span><div><div className="gl"><Icon n={ic} s={14} />{h}</div><div className="sub">{p}</div></div></div>)}
      <div className="note"><Icon n="info" s={13} style={{ marginRight: 6 }} />{L('Mirroring uses scrcpy (Apache-2.0) and Android adb, bundled with Cliqzen. Nothing is installed on the phone permanently.', 'মিররিং scrcpy (Apache-2.0) ও অ্যান্ড্রয়েড adb ব্যবহার করে, Cliqzen-এর সাথেই আছে। ফোনে স্থায়ীভাবে কিছু ইনস্টল হয় না।')}</div>
    </aside>
  </>;
}

export interface ClipState { on: boolean; folder: string | null; takes: TakeInfo[]; retake: number | null }
export function TakesPanel({ clip, setClip, onRecord, onStitch, busy }: { clip: ClipState; setClip: (c: ClipState) => void; onRecord: (retake: number | null) => void; onStitch: () => void; busy: boolean }) {
  const L = useL();
  const total = clip.takes.reduce((n, t) => n + t.durationMs, 0);
  useEffect(() => { testBridge.takes = { clip }; });
  return <div className="sec takes">
    <div className="gl between"><span className="row" style={{ gap: 10 }}><span className="ico" style={{ background: 'var(--ico-ind)', color: 'var(--ind)' }}><Icon n="film" s={14} /></span><span>{L('Clip mode · retakes', 'ক্লিপ মোড · রিটেক')}<div className="sub">{L('Record in parts, redo any part', 'ভাগে ভাগে রেকর্ড, যেকোনো অংশ আবার করুন')}</div></span></span>
      <Switch on={clip.on} onChange={(v) => setClip({ ...clip, on: v })} /></div>
    {clip.on && <>
      {clip.takes.length === 0 ? <div className="muted" style={{ fontSize: 12 }}>{L('Press Start to record take 1. When you stop, it is kept here instead of opening the editor.', 'Start চাপলে টেক ১ রেকর্ড হবে। থামালে এডিটর না খুলে এখানে জমা থাকবে।')}</div> : <div className="takelist">
        {clip.takes.map((t, i) => (
          <div key={t.id} className={'take' + (clip.retake === i ? ' re' : '')}>
            <span className="tn">{i + 1}</span><span className="grow">{L('Take', 'টেক')} {i + 1}<small>{fmtTime(t.durationMs, true)}</small></span>
            <button className="btn small icon ghost" data-tip={L('Re-record this take', 'এই টেক আবার রেকর্ড')} disabled={busy} onClick={() => onRecord(i)}><Icon n="refresh" s={13} /></button>
            <button className="btn small icon ghost" data-tip={L('Move up', 'উপরে')} disabled={i === 0 || busy} onClick={() => { const a = [...clip.takes]; [a[i - 1], a[i]] = [a[i], a[i - 1]]; setClip({ ...clip, takes: a }); }}><Icon n="chev" s={13} style={{ transform: 'rotate(180deg)' }} /></button>
            <button className="btn small icon ghost" data-tip={L('Remove', 'সরান')} disabled={busy} onClick={() => setClip({ ...clip, takes: clip.takes.filter((_, j) => j !== i) })}><Icon n="trash" s={13} /></button>
          </div>
        ))}
      </div>}
      {clip.takes.length > 0 && <div className="row">
        <button className="btn small" disabled={busy} onClick={() => onRecord(null)}><Icon n="rec" s={13} />{L('Next take', 'পরের টেক')}</button>
        <span className="grow" />
        <button className="btn small primary" disabled={busy} onClick={onStitch}><Icon n="layers" s={13} />{L('Join', 'জোড়া দিন')} · {fmtTime(total)}</button>
      </div>}
    </>}
  </div>;
}
