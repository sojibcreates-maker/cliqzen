import { useEffect, useRef, useState } from 'react';
import type { EditState } from '../../core/types';
import { outputSize, type Resolution } from '../../core/layout';
import { outputDuration } from '../../core/timeline';
import { runExport, ExportCancelled, type ExportMedia, type ExportOptions, type ExportProgress, type ExportResult } from '../export/exporter';
import { api, fmtBytes, fmtTime } from '../api';
import { useT } from '../i18n';
import { Switch } from '../views/Recorder';
import type { Aspect } from '../../core/types';
import { programDuration } from '../../core/program';
import { descriptionTemplate } from '../../core/chapters';
import { programChapters } from './tools';
import { onTask } from '../api';
import { Icon } from '../icons';
import { PLATFORM_PRESETS, bitrateForTarget, estimateBytes, typicalBitrate } from '../../core/exportPresets';
import { exportGuide, guideStepsFor } from './tools13';
import { TARGET_AUDIO_BPS } from '../export/exporter';
import { useL } from '../L';

export function ExportDialog({ edit, getMedia, name, onClose, hardware, settings }: { edit: EditState; getMedia: () => Promise<ExportMedia>; name: string; onClose: () => void; hardware?: boolean; settings?: import('../api').AppSettings | null }) {
  const t = useT();
  const L = useL();
  const [format, setFormat] = useState<'mp4' | 'gif' | 'guide'>('mp4');
  const [presetId, setPresetId] = useState<string | null>(edit.vertical?.enabled ? (edit.vertical.platform === 'shorts' ? 'shorts' : edit.vertical.platform === 'reels' ? 'reels' : 'tiktok') : null);
  const [targetMB, setTargetMB] = useState<number | null>(null);
  const [guide, setGuide] = useState<{ fmt: 'html' | 'pdf' | 'md'; title: string; ai: boolean; busy: { label: string; p: number } | null; done?: { path: string; steps: number }; err?: string }>({ fmt: 'html', title: name, ai: false, busy: null });
  const [share, setShare] = useState<{ pw: string; p: number | null; url?: string; err?: string } | null>(null);
  const [res, setRes] = useState<Resolution>('1080p');
  const [fps, setFps] = useState<30 | 60>(60);
  const [quality, setQuality] = useState<'low' | 'medium' | 'high'>('high');
  const [gifW, setGifW] = useState(800);
  const [gifFps, setGifFps] = useState(15);
  const [loop, setLoop] = useState(true);
  const [shorts, setShorts] = useState(false);
  const [aspect, setAspect] = useState<Aspect | undefined>(undefined);
  const [yt, setYt] = useState<{ title: string; description: string; privacy: 'private' | 'unlisted' | 'public'; p: number | null; id?: string; err?: string } | null>(null);
  const [prog, setProg] = useState<ExportProgress | null>(null);
  const [result, setResult] = useState<(ExportResult & { size: number }) | null>(null);
  const [error, setError] = useState<string | null>(null);
  const signal = useRef({ cancelled: false });
  const running = !!prog && !result && !error;
  const size = outputSize(shorts ? '9:16' : aspect ?? edit.look.aspect, res);
  const dur = programDuration(edit); void outputDuration;

  const start = async () => {
    const ext = format === 'gif' ? 'gif' : 'mp4';
    const safe = name.replace(/[\\/:*?"<>|]+/g, '-');
    const out = await api.saveExportDialog(`${safe}${shorts ? '-shorts' : ''}.${ext}`, ext);
    if (!out) return;
    signal.current = { cancelled: false };
    setError(null); setResult(null); setProg({ phase: 'frames', done: 0, total: 1 });
    const opts: ExportOptions = format === 'gif' ? { kind: 'gif', width: gifW, fps: gifFps, loop, reframe: shorts } : { kind: 'video', resolution: res, fps, quality, reframe: shorts, aspect, hardware, targetBytes: targetMB ? Math.floor(targetMB * 1024 * 1024) : undefined };
    try {
      const media = await getMedia();
      const r = await runExport(edit, media, opts, out, setProg, signal.current);
      const st = await api.stat(r.path);
      setResult({ ...r, size: st?.size ?? 0 });
    } catch (e: any) {
      if (e instanceof ExportCancelled) { setProg(null); return; }
      console.error(e);
      setError(String(e?.message || e));
    }
  };

  const pct = prog ? (prog.phase === 'finalizing' ? 100 : prog.phase === 'audio' ? 2 : Math.round((prog.done / Math.max(1, prog.total)) * 100)) : 0;
  const presetBtn = (icon: string, bg: string, fg: string, title: string, sub: string, on: () => void) => (
    <button className="preset" onClick={on}><span className="ico28" style={{ background: bg, color: fg }}><Icon n={icon} s={15} /></span><span>{title}<small>{sub}</small></span></button>
  );
  return (
    <div className="modal-bg" onPointerDown={(e) => { if (e.target === e.currentTarget && !running) onClose(); }}>
      <div className="modal" role="dialog" aria-label={t('exportTitle')}>
        <div className="mhd">
          <span className="mi"><Icon n="export" s={20} /></span>
          <div className="grow"><h2>{t('exportTitle')}</h2><div className="msub">{t('exportSub')}</div></div>
          {!running && <button className="btn ghost icon" onClick={onClose} aria-label={t('close')}><Icon n="x" s={16} /></button>}
        </div>
        {!running && !result && <>
          <div className="field"><label>{t('presetsExport')}</label>
            <div className="presets p7">
              {PLATFORM_PRESETS.map((pp) => (
                <button key={pp.id} className={'preset' + (presetId === pp.id ? ' on' : '')} onClick={() => {
                  setPresetId(pp.id); setFormat('mp4'); setShorts(edit.vertical?.enabled ? false : pp.reframe); setAspect(pp.reframe || edit.vertical?.enabled ? undefined : pp.aspect); setRes(pp.resolution); setFps(pp.fps);
                  setTargetMB(pp.maxBytes ? Math.floor(pp.maxBytes / (1024 * 1024)) : null);
                }}>
                  <span className="ico28" style={{ background: PRESET_COL[pp.id]?.[0], color: PRESET_COL[pp.id]?.[1] }}><Icon n={pp.icon} s={15} /></span><span>{L(pp.name, pp.bn)}<small>{pp.note}</small></span>
                </button>
              ))}
            </div>
          </div>
          <div className="field"><label>{t('format')}</label>
            <div className="seg"><button className={format === 'mp4' ? 'active' : ''} onClick={() => setFormat('mp4')}><Icon n="film" s={14} />MP4 (H.264)</button><button className={format === 'gif' ? 'active' : ''} onClick={() => setFormat('gif')}><Icon n="gif" s={14} />GIF</button><button className={format === 'guide' ? 'active' : ''} onClick={() => setFormat('guide')}><Icon n="list" s={14} />{L('Step guide', 'ধাপে ধাপে গাইড')}</button></div>
          </div>
          {format !== 'guide' && <div className="toggle"><span className="lbl">{t('shorts')}</span><Switch on={shorts} onChange={setShorts} /></div>}
          {format === 'guide' ? <GuideOptions edit={edit} getMedia={getMedia} name={name} g={guide} setG={setGuide} hasKey={!!settings?.secretsSet?.openai} /> : format === 'mp4' ? <>
            <div className="field"><label>{t('resolution')}</label>
              <div className="seg">{(['720p', '1080p', '1440p', '4k'] as Resolution[]).map((r) => <button key={r} className={res === r ? 'active' : ''} onClick={() => setRes(r)}>{r.toUpperCase()}</button>)}</div>
            </div>
            <div className="two" style={{ display: 'grid', gridTemplateColumns: '1fr 1.4fr', gap: 12 }}>
              <div className="field"><label>{t('fps')}</label>
                <div className="seg">{([30, 60] as const).map((f) => <button key={f} className={fps === f ? 'active' : ''} onClick={() => setFps(f)}>{f} fps</button>)}</div>
              </div>
              <div className="field"><label>{t('quality')}</label>
                <div className="seg">{(['low', 'medium', 'high'] as const).map((q) => <button key={q} className={quality === q ? 'active' : ''} onClick={() => setQuality(q)}>{t(q)}</button>)}</div>
              </div>
            </div>
            <div className="toggle"><span className="lbl">{L('Target file size', 'ফাইলের সর্বোচ্চ আকার')}</span>
              <span className="row" style={{ gap: 6 }}>{targetMB != null && <><input type="number" min={2} max={4000} value={targetMB} style={{ width: 80, height: 30 }} onChange={(e) => setTargetMB(Math.max(1, +e.target.value || 1))} />MB</>}<Switch on={targetMB != null} onChange={(v) => setTargetMB(v ? 25 : null)} /></span></div>
            <div className="sumrow">
              <span className="chip ind">{size.width} × {size.height}</span><span className="chip">{fmtTime(dur)}</span>
              <span className="chip">{shorts ? '9:16 reframe' : aspect ?? edit.look.aspect}</span>{hardware && <span className="chip ok"><i className="dot" />GPU encoder preferred</span>}
              <span className="chip org" data-tip={L('Estimate', 'আনুমানিক')}><Icon n="download" s={12} />{targetMB != null ? `≈ ${fmtBytes(estimateBytes(bitrateForTarget(targetMB * 1048576, dur, TARGET_AUDIO_BPS), dur, TARGET_AUDIO_BPS))} · ${(bitrateForTarget(targetMB * 1048576, dur, TARGET_AUDIO_BPS) / 1e6).toFixed(2)} Mbps` : `≈ ${fmtBytes(estimateBytes(typicalBitrate(size.width, size.height, fps, quality), dur))}`}</span>
            </div>
            {(() => { const pp = PLATFORM_PRESETS.find((x) => x.id === presetId); return pp?.maxSec && dur / 1000 > pp.maxSec ? <div className="note" style={{ color: 'var(--orgtx)' }}>{L(`${pp.name} allows up to ${Math.round(pp.maxSec / 60)} min — this video is ${fmtTime(dur)}.`, `${pp.bn}-এ সর্বোচ্চ ${Math.round(pp.maxSec / 60)} মিনিট — এই ভিডিও ${fmtTime(dur)}।`)}</div> : null; })()}
            {targetMB != null && bitrateForTarget(targetMB * 1048576, dur, TARGET_AUDIO_BPS) < 400_000 && <div className="note" style={{ color: 'var(--orgtx)' }}>{L('Very low bitrate for this length — try 720p or a shorter cut.', 'এই দৈর্ঘ্যের জন্য বিটরেট খুব কম — 720p বা ছোট কাট চেষ্টা করুন।')}</div>}
          </> : <>
            <div className="field"><label>{t('gifWidth')}</label>
              <div className="seg">{[480, 640, 800, 1080].map((w) => <button key={w} className={gifW === w ? 'active' : ''} onClick={() => setGifW(w)}>{w}px</button>)}</div>
            </div>
            <div className="field"><label>{t('fps')}</label>
              <div className="seg">{[10, 15, 24].map((f) => <button key={f} className={gifFps === f ? 'active' : ''} onClick={() => setGifFps(f)}>{f} fps</button>)}</div>
            </div>
            <div className="toggle"><span className="lbl">{t('loop')}</span><Switch on={loop} onChange={setLoop} /></div>
          </>}
          {error && <div className="note" style={{ color: 'var(--danger)', borderColor: 'var(--danger)', background: 'var(--dangert)' }}>{t('exportFailed')}: {error}</div>}
          {format !== 'guide' && <div className="mft">
            <button className="btn ghost" onClick={onClose}>{t('close')}</button>
            <button className="btn accent" onClick={start}><Icon n="export" s={14} />{t('startExport')}</button>
          </div>}
        </>}
        {running && <>
          <div className="between"><b>{t('exporting')}{prog?.pass === 2 ? ' · ' + L('2nd pass (size target)', '২য় পাস (আকার ঠিক করা)') : ''}</b><span className="chip mono" style={{ fontFamily: 'var(--mono)' }}>{prog?.phase === 'frames' ? `${prog.done}/${prog.total}` : prog?.phase} · {pct}%</span></div>
          <div className="progress"><div style={{ width: pct + '%' }} /></div>
          <div className="mft"><button className="btn" onClick={() => { signal.current.cancelled = true; }}>{t('cancel')}</button></div>
        </>}
        {result && <>
          <div className="donebox">
            <span className="di"><Icon n="check" s={20} /></span>
            <div className="grow"><b style={{ fontSize: 14 }}>{t('exportDone')}</b><div className="path">{result.path}</div>
              <div className="sumrow" style={{ marginTop: 6 }}><span className="chip">{fmtBytes(result.size)}</span><span className="chip">{result.videoCodec}{result.audioCodec ? ' + ' + result.audioCodec : ''}</span><span className="chip">{(result.ms / 1000).toFixed(1)} s</span>
                {(result as any).targetBytes && <span className={'chip ' + (result.size <= (result as any).targetBytes ? 'ok' : 'warn')}>{result.size <= (result as any).targetBytes ? '✓ ' : ''}{L('target', 'লক্ষ্য')} {fmtBytes((result as any).targetBytes)} · {(result as any).passes} {L('pass', 'পাস')}</span>}</div>
            </div>
          </div>
          {result.container === 'webm' && format === 'mp4' && <div className="note">{t('fallbackWebm')}</div>}
          <div className="mft">
            <button className="btn" onClick={() => api.showItem(result.path)}><Icon n="folder" s={14} />{t('showInFolder')}</button>
            {result.container !== 'gif' && <button className="btn" onClick={() => setYt({ title: name, description: descriptionTemplate(name, programChapters(edit)), privacy: 'private', p: null })}><Icon n="youtube" s={14} />{t('uploadYoutube')}</button>}
            {result.container !== 'gif' && <button className="btn" onClick={() => setShare(share ?? { pw: '', p: null })}><Icon n="link" s={14} />{L('Share link', 'শেয়ার লিংক')}</button>}
            <button className="btn primary" onClick={onClose}>{t('close')}</button>
          </div>
          {share && <ShareBox file={result.path} title={name} share={share} setShare={setShare} ready={!!settings?.cloudflare?.baseUrl} />}
          {yt && <div className="col" style={{ borderTop: '1px solid var(--line)', paddingTop: 12 }}>
            <input value={yt.title} onChange={(e) => setYt({ ...yt, title: e.target.value })} />
            <textarea rows={4} value={yt.description} onChange={(e) => setYt({ ...yt, description: e.target.value })} />
            <div className="seg">{(['private', 'unlisted', 'public'] as const).map((pv) => <button key={pv} className={yt.privacy === pv ? 'active' : ''} onClick={() => setYt({ ...yt, privacy: pv })}>{pv}</button>)}</div>
            {yt.p != null && <div className="progress"><div style={{ width: `${Math.round(yt.p * 100)}%` }} /></div>}
            {yt.id && <div className="chip ok" style={{ alignSelf: 'flex-start' }}><Icon n="check" s={12} />https://youtu.be/{yt.id}</div>}
            {yt.err && <div className="note" style={{ color: 'var(--danger)' }}>{yt.err}</div>}
            <button className="btn accent" disabled={yt.p != null && !yt.err && !yt.id} onClick={async () => {
              const off = onTask('youtube', (_l, p) => setYt((y) => (y ? { ...y, p } : y)));
              try {
                const st = await api.ytStatus();
                if (!st.connected) await api.ytConnect();
                setYt((y) => (y ? { ...y, p: 0, err: undefined } : y));
                const id = await api.ytUpload(result.path, { title: yt.title, description: yt.description, tags: ['Cliqzen'], privacy: yt.privacy, madeForKids: false });
                setYt((y) => (y ? { ...y, id, p: 1 } : y));
              } catch (e: any) { setYt((y) => (y ? { ...y, err: String(e?.message || e) } : y)); } finally { off(); }
            }}><Icon n="youtube" s={14} />{t('upload')}</button>
          </div>}
        </>}
      </div>
    </div>
  );
}

const PRESET_COL: Record<string, [string, string]> = {
  youtube: ['var(--dangert)', 'var(--danger)'], shorts: ['var(--ico-pink)', 'var(--ico-pinktx)'], tiktok: ['var(--ico-cyan)', 'var(--ico-cyantx)'],
  reels: ['var(--ico-org)', 'var(--ico-orgtx)'], facebook: ['var(--ico-ind)', 'var(--ind)'], whatsapp: ['var(--ico-green)', 'var(--ok)'], email: ['var(--sunk)', 'var(--tx2)'],
};

type GuideState = { fmt: 'html' | 'pdf' | 'md'; title: string; ai: boolean; busy: { label: string; p: number } | null; done?: { path: string; steps: number }; err?: string };
function GuideOptions({ edit, getMedia, name, g, setG, hasKey }: { edit: EditState; getMedia: () => Promise<ExportMedia>; name: string; g: GuideState; setG: (g: GuideState) => void; hasKey: boolean }) {
  const L = useL();
  const [steps, setSteps] = useState<number | null>(null);
  useEffect(() => { getMedia().then((m) => setSteps(guideStepsFor(edit, m.telemetry).length)).catch(() => setSteps(0)); }, [edit, getMedia]);
  const run = async () => {
    const safe = name.replace(/[\\/:*?"<>|]+/g, '-');
    const out = await api.saveExportDialog(`${safe} guide.${g.fmt}`, g.fmt);
    if (!out) return;
    const m = await getMedia();
    setG({ ...g, busy: { label: L('Starting', 'শুরু'), p: 0 }, done: undefined, err: undefined });
    try {
      const r = await exportGuide(m.screenPath, edit, m.telemetry, { format: g.fmt, title: g.title, aiRewrite: g.ai, zoomed: false }, out, (label, p) => setG({ ...g, busy: { label, p } }), hasKey);
      setG({ ...g, busy: null, done: r });
    } catch (e: any) { setG({ ...g, busy: null, err: String(e?.message || e) }); }
  };
  return <>
    <div className="note">{L('Turns the video into a how-to document: one step per click (or chapter), with a frame grab, the click highlighted and the narration as text.', 'ভিডিওকে একটি নির্দেশিকা ডকুমেন্টে রূপান্তর করে: প্রতিটি ক্লিক (বা অধ্যায়) এক ধাপ, ফ্রেমের ছবি, ক্লিকের জায়গা চিহ্নিত ও কথাগুলো লেখা হিসেবে।')}</div>
    <div className="field"><label>{L('Title', 'শিরোনাম')}</label><input value={g.title} onChange={(e) => setG({ ...g, title: e.target.value })} onKeyDown={(e) => e.stopPropagation()} /></div>
    <div className="field"><label>{L('File type', 'ফাইলের ধরন')}</label>
      <div className="seg">{([['html', 'HTML'], ['pdf', 'PDF'], ['md', 'Markdown']] as const).map(([k, l]) => <button key={k} className={g.fmt === k ? 'active' : ''} onClick={() => setG({ ...g, fmt: k })}>{l}</button>)}</div></div>
    <div className="toggle"><span className="lbl">{L('AI rewrite into clear instructions', 'AI দিয়ে পরিষ্কার নির্দেশনায় লেখা')}</span><Switch on={g.ai && hasKey} onChange={(v) => setG({ ...g, ai: v })} /></div>
    {!hasKey && <div className="muted" style={{ fontSize: 11.5, marginTop: -8 }}>{L('Optional — needs an AI key in Settings.', 'ঐচ্ছিক — Settings-এ AI কী লাগবে।')}</div>}
    <div className="sumrow"><span className="chip ind">{steps ?? '…'} {L('steps', 'ধাপ')}</span><span className="chip">{L('frame grabs at each click', 'প্রতি ক্লিকে ফ্রেমের ছবি')}</span></div>
    {g.busy && <div className="col" style={{ gap: 4 }}><div className="muted" style={{ fontSize: 12 }}>{g.busy.label}</div><div className="progress"><div style={{ width: `${Math.round(g.busy.p * 100)}%` }} /></div></div>}
    {g.err && <div className="note" style={{ color: 'var(--danger)', borderColor: 'var(--danger)', background: 'var(--dangert)' }}>{g.err}</div>}
    {g.done && <div className="donebox"><span className="di"><Icon n="check" s={20} /></span><div className="grow"><b>{L('Guide saved', 'গাইড সেভ হয়েছে')} · {g.done.steps} {L('steps', 'ধাপ')}</b><div className="path">{g.done.path}</div></div><button className="btn small" onClick={() => api.showItem(g.done!.path)}><Icon n="folder" s={14} /></button></div>}
    <div className="mft"><button className="btn accent" disabled={!!g.busy || steps === 0} onClick={run}><Icon n="export" s={14} />{L('Export guide', 'গাইড এক্সপোর্ট')}</button></div>
  </>;
}

function ShareBox({ file, title, share, setShare, ready }: { file: string; title: string; share: { pw: string; p: number | null; url?: string; err?: string }; setShare: (s: any) => void; ready: boolean }) {
  const L = useL();
  if (!ready) return <div className="note">{L('Share links use your own Cloudflare account. Set it up once in Settings → Share links (account ID + API token).', 'শেয়ার লিংক আপনার নিজের Cloudflare অ্যাকাউন্ট ব্যবহার করে। একবার Settings → Share links-এ সেট করুন (অ্যাকাউন্ট আইডি + API টোকেন)।')}</div>;
  return <div className="col sharebox">
    {!share.url && <div className="row"><input className="grow" type="password" placeholder={L('Password (optional)', 'পাসওয়ার্ড (ঐচ্ছিক)')} value={share.pw} onChange={(e) => setShare({ ...share, pw: e.target.value })} onKeyDown={(e) => e.stopPropagation()} />
      <button className="btn accent" disabled={share.p != null && !share.err} onClick={async () => {
        const off = onTask('share', (_l, p) => setShare((x: any) => (x ? { ...x, p } : x)));
        try { setShare({ ...share, p: 0, err: undefined }); const r = await api.shareUpload(file, title, share.pw || undefined); setShare({ ...share, p: 1, url: r.url }); }
        catch (e: any) { setShare({ ...share, p: null, err: String(e?.message || e) }); } finally { off(); }
      }}><Icon n="link" s={14} />{L('Create link', 'লিংক তৈরি')}</button></div>}
    {share.p != null && !share.url && <div className="progress"><div style={{ width: `${Math.round(share.p * 100)}%` }} /></div>}
    {share.url && <div className="row"><span className="chip ok grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis' }}><Icon n="check" s={12} />{share.url}</span><button className="btn small" onClick={() => api.clipboard(share.url!)}><Icon n="layers" s={14} />{L('Copy', 'কপি')}</button></div>}
    {share.err && <div className="note" style={{ color: 'var(--danger)' }}>{share.err}</div>}
  </div>;
}
