import { useContext, useEffect, useMemo, useRef, useState } from 'react';
import { fmtTime, api, mediaUrl, dirname, joinPath } from '../api';
import { useT, LangContext, dicts } from '../i18n';
import { Icon } from '../icons';
import { useL } from '../L';
import { relTime, useTf, projectBack, type RecentItem } from '../ui';
import type { RecorderConfig } from './Recorder';

type Mode = 'screen' | 'window' | 'webcam';
type Sort = 'last' | 'name' | 'oldest';

export function Home(p: {
  userName: string; recent: RecentItem[]; refreshRecent: () => void; pinned: string[]; togglePin: (path: string) => void; toggleKey: string;
  sourceKind: 'screen' | 'window' | null;
  onRecord: (preset?: (c: RecorderConfig) => RecorderConfig, startNow?: boolean) => void;
  onOpen: () => void; onImport: (path?: string) => void; onOpenPath: (path: string) => void; onRecover: (folder: string) => void;
  onShot?: () => void; onPhone?: () => void;
}) {
  const t = useT();
  const L = useL();
  const tf = useTf();
  const lang = useContext(LangContext);
  const [rec, setRec] = useState<Array<{ folder: string; startedAt: string; size: number }>>([]);
  const [mode, setMode] = useState<Mode>(() => (p.sourceKind === 'window' ? 'window' : 'screen'));
  const [q, setQ] = useState('');
  const [sort, setSort] = useState<Sort>(() => (localStorage.getItem('cliqzen.sort') as Sort) || 'last');
  const [af, setAf] = useState<string>('all');
  const [layout, setLayout] = useState<'grid' | 'list'>(() => (localStorage.getItem('cliqzen.layout') as 'grid' | 'list') || 'grid');
  const [menu, setMenu] = useState<string | null>(null);
  const [drag, setDrag] = useState(false);
  const searchRef = useRef<HTMLInputElement>(null);
  useEffect(() => { api.recoveryList().then(setRec); }, []);
  useEffect(() => { localStorage.setItem('cliqzen.sort', sort); localStorage.setItem('cliqzen.layout', layout); }, [sort, layout]);
  useEffect(() => {
    const k = (e: KeyboardEvent) => { if (e.ctrlKey && e.key.toLowerCase() === 'k') { e.preventDefault(); searchRef.current?.focus(); } if (e.key === 'Escape') setMenu(null); };
    const c = () => setMenu(null);
    window.addEventListener('keydown', k); window.addEventListener('click', c);
    return () => { window.removeEventListener('keydown', k); window.removeEventListener('click', c); };
  }, []);
  const remove = async (path: string) => { await api.removeRecent(path); if (p.pinned.includes(path)) p.togglePin(path); p.refreshRecent(); };

  const shown = useMemo(() => {
    const needle = q.trim().toLowerCase();
    const list = p.recent.filter((r) => (!needle || r.name.toLowerCase().includes(needle) || r.path.toLowerCase().includes(needle)) && (af === 'all' || (r.aspect ?? '16:9') === af || (af === 'other' && !['16:9', '9:16', '1:1'].includes(r.aspect ?? '16:9'))));
    const time = (r: RecentItem) => new Date(r.updatedAt).getTime() || 0;
    if (sort === 'name') list.sort((a, b) => a.name.localeCompare(b.name, lang));
    else if (sort === 'oldest') list.sort((a, b) => time(a) - time(b));
    else list.sort((a, b) => time(b) - time(a));
    return list;
  }, [p.recent, q, sort, lang, af]);

  const preset = (m: Mode) => (c: RecorderConfig): RecorderConfig => {
    if (m === 'window') return { ...c, preferKind: 'window', source: c.source?.kind === 'window' ? c.source : null };
    const keep = c.source?.kind === 'screen' ? c.source : null;
    return { ...c, preferKind: 'screen', source: keep, webcamId: m === 'webcam' ? (c.webcamId ?? 'default') : c.webcamId };
  };
  const start = () => p.onRecord(preset(mode), mode !== 'window' && p.sourceKind === 'screen');

  const onDrop = (e: React.DragEvent) => {
    e.preventDefault(); setDrag(false);
    const f = e.dataTransfer.files?.[0];
    if (!f) return;
    const path = api.pathForFile(f);
    if (!path) return;
    if (/\.cliqzen$/i.test(path)) p.onOpenPath(path); else p.onImport(path);
  };

  const thumb = (r: RecentItem) => mediaUrl(joinPath(dirname(r.path), 'thumb.jpg')) + '?v=' + encodeURIComponent(r.updatedAt);
  const Menu = ({ r }: { r: RecentItem }) => menu === r.path ? (
    <div className="menu" onClick={(e) => e.stopPropagation()}>
      <button onClick={() => { setMenu(null); p.onOpenPath(r.path); }}><Icon n="film" s={14} />{t('openBtn')}</button>
      <button onClick={() => { setMenu(null); p.togglePin(r.path); }}><Icon n="pin" s={14} />{p.pinned.includes(r.path) ? t('unpin') : t('pin')}</button>
      <button onClick={() => { setMenu(null); api.showItem(r.path); }}><Icon n="folder" s={14} />{t('showInFolder')}</button>
      <button className="danger" onClick={() => { setMenu(null); remove(r.path); }}><Icon n="trash" s={14} />{t('remove')}</button>
    </div>
  ) : null;
  const moreBtn = (r: RecentItem) => <button className="btn ghost icon small" aria-label="More" onClick={(e) => { e.stopPropagation(); setMenu(menu === r.path ? null : r.path); }}><Icon n="morev" s={14} /></button>;

  return (
    <div className="home" onDragOver={(e) => { e.preventDefault(); setDrag(true); }} onDragLeave={(e) => { if (e.currentTarget === e.target) setDrag(false); }} onDrop={onDrop}>
      <div className="top">
        <div style={{ minWidth: 0 }}><h1>{tf('greeting', { name: p.userName || 'there' }).replace(/\s+,/, ',')}</h1><p>{t('appTagline')}</p></div>
        <label className="search"><Icon n="search" s={14} /><input ref={searchRef} placeholder={t('searchProjects')} value={q} onChange={(e) => setQ(e.target.value)} /><span className="kbd">Ctrl K</span></label>
      </div>

      <div className="herorow">
        <div className="hero">
          <img className="mascot" src="./logo.png" alt="" />
          <Icon n="sparkles" s={24} className="spark" />
          <h2>{t('newRecording')}</h2>
          <div className="sub bn">{dicts.bn.newRecordingSub}</div>
          <div className="modes">
            <button className={'mode' + (mode === 'screen' ? ' on' : '')} onClick={() => setMode('screen')}><Icon n="monitor" s={14} />{t('fullScreen')}</button>
            <button className={'mode' + (mode === 'window' ? ' on' : '')} onClick={() => setMode('window')}><Icon n="window" s={14} />{t('windowMode')}</button>
            <button className={'mode' + (mode === 'webcam' ? ' on' : '')} onClick={() => setMode('webcam')}><Icon n="webcam" s={14} />{t('screenWebcam')}</button>
          </div>
          <div className="cta">
            <button className="btn primary" onClick={start}><Icon n="rec" s={18} />{t('startRecording')}</button>
            {p.toggleKey && <span className="hint"><span className="kbd">{p.toggleKey}</span>{t('fromAnywhere')}</span>}
          </div>
        </div>
        <div className="card qa">
          <div className="q" onClick={p.onOpen}><div className="ico" style={{ background: 'var(--ico-ind)', color: 'var(--ind)' }}><Icon n="folder" s={20} /></div><div><h3>{t('openProject')}</h3><p>{t('openProjectSub')}</p></div><span className="kbd">Ctrl O</span></div>
          <div className="q" onClick={() => p.onImport()}><div className="ico" style={{ background: 'var(--ico-cyan)', color: 'var(--ico-cyantx)' }}><Icon n="film" s={20} /></div><div><h3>{t('importVideo')}</h3><p>{t('importVideoSub')}</p></div><Icon n="chevr" s={14} /></div>
          <div className="q" onClick={() => api.prompterShow()}><div className="ico" style={{ background: 'var(--ico-pink)', color: 'var(--ico-pinktx)' }}><Icon n="scroll" s={20} /></div><div><h3>{t('teleprompter')}</h3><p>{t('teleprompterSub')}</p></div><Icon n="chevr" s={14} /></div>
          <div className="q" onClick={() => api.drawToggle()}><div className="ico" style={{ background: 'var(--ico-org)', color: 'var(--ico-orgtx)' }}><Icon n="pen" s={20} /></div><div><h3>{t('drawOnScreen')}</h3><p>{t('drawSub')}</p></div><Icon n="chevr" s={14} /></div>
          <div className="q" onClick={p.onShot}><div className="ico" style={{ background: 'var(--ico-green)', color: 'var(--ok)' }}><Icon n="crop" s={20} /></div><div><h3>{L('Screenshot', 'স্ক্রিনশট')}</h3><p>{L('Region, window, scrolling + annotate', 'অংশ, উইন্ডো, স্ক্রলিং + চিহ্ন')}</p></div><span className="kbd">Ctrl Shift S</span></div>
          <div className="q" onClick={p.onPhone}><div className="ico" style={{ background: 'var(--ico-ind)', color: 'var(--ind)' }}><Icon n="phone" s={20} /></div><div><h3>{L('Record Android phone', 'অ্যান্ড্রয়েড ফোন রেকর্ড')}</h3><p>{L('USB mirror with a phone frame', 'USB মিরর, ফোন ফ্রেমসহ')}</p></div><Icon n="chevr" s={14} /></div>
        </div>
      </div>

      {rec.map((r) => (
        <div className="banner" key={r.folder}>
          <div className="bi"><Icon n="alert" s={18} /></div>
          <b style={{ whiteSpace: 'nowrap' }}>{t('recoverTitle')}</b>
          <span className="meta grow">{r.folder.replace(/^.*[\\/]/, '')} · {(r.size / 1048576).toFixed(1)} MB{r.startedAt ? ' · ' + new Date(r.startedAt).toLocaleString() : ''}</span>
          <button className="btn ghost" onClick={async () => { await api.recoveryDiscard(r.folder); setRec(await api.recoveryList()); }}>{t('discard')}</button>
          <button className="btn accent" onClick={() => p.onRecover(r.folder)}><Icon n="refresh" s={14} />{t('recover')}</button>
        </div>
      ))}

      <div className="sechead">
        <h2>{t('recent')}</h2><span className="chip">{p.recent.length}</span>
        <div className="seg inline afilter" aria-label="Aspect filter">{[['all', lang === 'bn' ? 'সব' : 'All'], ['16:9', '16:9'], ['9:16', '9:16'], ['1:1', '1:1']].map(([k, l]) => <button key={k} className={af === k ? 'active' : ''} onClick={() => setAf(k)}>{l}</button>)}</div>
        <div className="grow" />
        <select value={sort} onChange={(e) => setSort(e.target.value as Sort)} aria-label="Sort">
          <option value="last">{t('sortLast')}</option><option value="name">{t('sortName')}</option><option value="oldest">{t('sortOldest')}</option>
        </select>
        <div className="seg inline">
          <button className={layout === 'grid' ? 'active' : ''} data-tip={t('gridView')} onClick={() => setLayout('grid')}><Icon n="grid" s={14} /></button>
          <button className={layout === 'list' ? 'active' : ''} data-tip={t('listView')} onClick={() => setLayout('list')}><Icon n="list" s={14} /></button>
        </div>
      </div>

      {p.recent.length > 0 && shown.length === 0 && <div className="empty">{t('noMatch')}</div>}
      {layout === 'grid' ? (
        <div className="pgrid">
          {shown.map((r) => (
            <div className="pc" key={r.path} onClick={() => p.onOpenPath(r.path)} title={r.path}>
              <div className="th" style={{ background: projectBack(r.path) }}>
                {r.durationMs ? <span className="durchip">{fmtTime(r.durationMs)}</span> : null}
                {r.aspect && r.aspect !== '16:9' ? <span className="durchip ar">{r.aspect}</span> : null}
                <div className="scr"><Icon n="film" s={28} /><img src={thumb(r)} alt="" style={{ position: 'absolute', inset: 0 }} onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} /></div>
                <div className="over"><button className="btn primary"><Icon n="film" s={14} />{t('openBtn')}</button></div>
              </div>
              <div className="meta">
                <div><h4>{r.name}</h4><p>{p.pinned.includes(r.path) && <Icon n="pin" s={12} className="pinmark" />}{relTime(r.updatedAt, lang)}</p></div>
                {moreBtn(r)}
              </div>
              <Menu r={r} />
            </div>
          ))}
          <div className={'pc new' + (drag ? ' drag' : '')} onClick={() => p.onRecord(preset(mode))}>
            <div className="plus"><Icon n="plus" s={20} /></div><b>{t('newRecording')}</b><span style={{ fontSize: 12 }}>{t('dropHint')}</span>
          </div>
        </div>
      ) : (
        <div className="plist">
          {shown.map((r) => (
            <div className="pr" key={r.path} onClick={() => p.onOpenPath(r.path)} title={r.path}>
              <div className="th2" style={{ background: projectBack(r.path) }}><img src={thumb(r)} alt="" onError={(e) => { (e.currentTarget as HTMLImageElement).style.display = 'none'; }} /></div>
              <div className="grow"><h4 style={{ fontSize: 13.5, fontWeight: 650 }}>{r.name}</h4><p className="muted" style={{ fontSize: 12, marginTop: 2 }}>{relTime(r.updatedAt, lang)}{r.durationMs ? ' · ' + fmtTime(r.durationMs) : ''}{r.aspect ? ' · ' + r.aspect : ''} · {r.path}</p></div>
              {p.pinned.includes(r.path) && <Icon n="pin" s={14} className="pinmark" />}
              {moreBtn(r)}
              <Menu r={r} />
            </div>
          ))}
          {p.recent.length === 0 && <div className="empty">{t('noRecent')}</div>}
        </div>
      )}
    </div>
  );
}
