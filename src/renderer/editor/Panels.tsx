import { useEffect, useState, type ReactNode } from 'react';
import type { EditState, Telemetry, BrandSettings, OverlayClip } from '../../core/types';
import { applyPreset, ZOOM_PRESETS, type ZoomPreset } from '../../core/zoom';
import { autoZoomsFor } from '../../core/defaults';
import { buildDescription, chaptersText, chaptersValidForYouTube, generateLocalChapters, suggestSummary, suggestTitle, type ChapterSuggestion } from '../../core/chapters';
import { programDuration } from '../../core/program';
import { api, fmtTime, onTask, BUILTIN_MUSIC, appFilePath, type AppSettings } from '../api';
import { useT } from '../i18n';
import { useL } from '../L';
import { Icon } from '../icons';
import { Switch } from '../views/Recorder';
import { lastAsr, cutSilencesVad, generateCaptions, cutSilences, cutFillers, translateCaptions, captionsSrt, captionsVtt, makeVoiceover, programChapters, aiChaptersTitle, type Media } from './tools';
import type { Sel } from './Timeline';
import { FontPicker, KineticSection, DubSection } from './Panels13';

export interface PanelCtx {
  edit: EditState;
  onChange: (e: EditState, key?: string) => void;
  sel: Sel;
  setSel: (s: Sel) => void;
  durationMs: number;
  telemetry: Telemetry | null;
  projectDir: string;
  projectName: string;
  media: Media;
  settings: AppSettings | null;
  toast: (m: string) => void;
  mainOut: () => number;
  curSrc: () => number;
  zoomSelAll?: boolean;
  setZoomSelAll?: (v: boolean) => void;
  /** v1.3: jump the playhead to a source time. */
  seekSrc?: (src: number) => void;
  /** v1.3: select an item and show its panel. */
  select?: (s: Sel) => void;
}

export function Slider({ label, value, min, max, step, fmt, onChange }: { label: string; value: number; min: number; max: number; step: number; fmt?: (v: number) => string; onChange: (v: number) => void }) {
  return (
    <div className="slider">
      <div className="top"><span>{label}</span><span>{fmt ? fmt(value) : value}</span></div>
      <input type="range" min={min} max={max} step={step} value={value} onChange={(e) => onChange(parseFloat(e.target.value))} />
    </div>
  );
}
export function Seg<T extends string>({ value, options, onChange }: { value: T; options: Array<[T, ReactNode]>; onChange: (v: T) => void }) {
  return <div className="seg">{options.map(([v, l]) => <button key={v} className={value === v ? 'active' : ''} onClick={() => onChange(v)}>{l}</button>)}</div>;
}
const Row = ({ label, children }: { label: string; children: ReactNode }) => <div className="toggle"><span className="lbl">{label}</span>{children}</div>;
const pct = (v: number) => `${Math.round(v * 100)}%`;
const Busy = ({ label, p }: { label: string; p: number }) => <div className="col" style={{ gap: 4 }}><div className="muted" style={{ fontSize: 12 }}>{label} {p > 0 ? pct(p) : ''}</div><div className="progress"><div style={{ width: `${Math.round(p * 100)}%` }} /></div></div>;

// ---------------- zoom tools (6 + 12) ----------------
export function ZoomTools(c: PanelCtx) {
  const t = useT();
  const { edit, onChange } = c;
  const autoCount = edit.zooms.filter((z) => z.auto).length;
  const preset = (p: ZoomPreset) => onChange({ ...edit, zooms: applyPreset(edit.zooms, p) });
  const regen = (p: ZoomPreset) => onChange({ ...edit, zooms: [...edit.zooms.filter((z) => !z.auto), ...autoZoomsFor(c.durationMs, c.telemetry, p, c.settings?.recording.typingZoom ?? true)] });
  return <>
    <div className="lbl"><Icon n="zoom" s={14} />{t('zoomTools')} · {edit.zooms.length} ({autoCount} auto)</div>
    {c.zoomSelAll && <div className="note">All zooms selected — press Delete or a preset below. <button className="btn small" onClick={() => c.setZoomSelAll?.(false)}><Icon n="x" s={12} /></button></div>}
    <div className="lbl">{t('presets')}</div>
    <div className="row" style={{ flexWrap: 'wrap' }}>{(Object.keys(ZOOM_PRESETS) as ZoomPreset[]).map((p) => <button key={p} className="btn small" onClick={() => preset(p)}>{t(p)} {ZOOM_PRESETS[p].depth}×</button>)}</div>
    {c.telemetry?.cursorMapped && <div className="row" style={{ flexWrap: 'wrap' }}>{(Object.keys(ZOOM_PRESETS) as ZoomPreset[]).map((p) => <button key={p} className="btn small" onClick={() => regen(p)}><Icon n="sparkles" s={14} />{t('regenerate').split(' ')[0]} · {t(p)}</button>)}</div>}
    <div className="row" style={{ flexWrap: 'wrap' }}>
      <button className="btn small danger" disabled={!autoCount} onClick={() => onChange({ ...edit, zooms: edit.zooms.filter((z) => !z.auto) })}><Icon n="trash" s={14} />{t('deleteAuto')}</button>
      <button className="btn small danger" disabled={!edit.zooms.length} onClick={() => { onChange({ ...edit, zooms: [] }); c.setZoomSelAll?.(false); }}><Icon n="trash" s={14} />{t('deleteAll')}</button>
    </div>
    {!!c.telemetry?.keys?.length && <div className="muted" style={{ fontSize: 11 }}><Icon n="keyboard" s={14} />{t('typingZoom')}: {c.telemetry.keys.length} keystrokes recorded</div>}
  </>;
}

// ---------------- captions (9 + 10) ----------------
export function CaptionsPanel(c: PanelCtx) {
  const t = useT();
  const { edit, onChange } = c;
  const st = edit.captionStyle!;
  const [model, setModel] = useState<'tiny' | 'base' | 'small'>(c.settings?.whisper.model ?? 'base');
  const [engine, setEngine] = useState<'tinyasr' | 'whisper'>(c.settings?.asrEngine ?? 'tinyasr');
  const [lang, setLang] = useState(c.settings?.whisper.language ?? 'auto');
  const [incSys, setIncSys] = useState(false);
  const [busy, setBusy] = useState<{ label: string; p: number } | null>(null);
  const [target, setTarget] = useState('English');
  const [minSil, setMinSil] = useState(800);
  const setSt = (p: Partial<typeof st>, key = 'capstyle') => onChange({ ...edit, captionStyle: { ...st, ...p } }, key);
  const run = async (fn: () => Promise<void>) => { try { await fn(); } catch (e: any) { c.toast(String(e?.message || e)); } finally { setBusy(null); } };
  const caps = edit.captions ?? [];
  return <>
    <div className="lbl"><Icon n="captions" s={14} />{t('generateCaptions')}</div>
    <div className="kv">
      <span className="lbl">Engine</span>
      <Seg value={engine} options={[['tinyasr', 'tinyasr'], ['whisper', 'whisper.cpp']]} onChange={setEngine} />
      {engine === 'whisper' && <><span className="lbl">{t('model')}</span>
      <Seg value={model} options={[['tiny', 'tiny'], ['base', 'base'], ['small', 'small']]} onChange={setModel} /></>}
      <span className="lbl">{t('language')}</span>
      <select value={lang} onChange={(e) => setLang(e.target.value)}>
        <option value="auto">{t('languageAuto')}</option><option value="bn">বাংলা (bn)</option><option value="en">English</option><option value="hi">हिन्दी</option><option value="ar">العربية</option>
      </select>
    </div>
    {c.media.system && c.media.mic && <Row label={t('includeSystem')}><Switch on={incSys} onChange={setIncSys} /></Row>}
    {busy ? <Busy label={busy.label} p={busy.p} /> : (
      <button className="btn primary" onClick={() => run(async () => {
        setBusy({ label: 'Starting', p: 0 });
        const list = await generateCaptions(c.projectDir, c.media, model, lang, incSys, (label, p) => setBusy({ label, p }), engine);
        onChange({ ...edit, captions: list, captionStyle: { ...st, show: true } });
        c.toast(`${list.length} captions` + (engine === 'tinyasr' && lastAsr ? ` · ${lastAsr.lang}${lastAsr.detected ? ' (auto)' : ''}` : ''));
      })}><Icon n="sparkles" s={14} />{t('generateCaptions')}</button>
    )}
    <div className="muted" style={{ fontSize: 11 }}>{engine === 'tinyasr' ? 'tinyasr (on-device, Apache-2.0): Bangla model bundled; other languages download once (~30–38 MB). Auto = tinylid language detection.' : 'whisper.cpp + model download once on first use (tiny 75 MB · base 142 MB · small 466 MB).'}</div>
    {caps.length > 0 && <>
      <Row label={t('burnIn')}><Switch on={st.show} onChange={(v) => setSt({ show: v })} /></Row>
      <div className="caplist">
        {caps.map((cp) => (
          <div className="caprow" key={cp.id}>
            <span className="t" onClick={() => c.setSel({ type: 'caption', id: cp.id })}>{fmtTime(cp.start, true)}</span>
            <input value={cp.text} onChange={(e) => onChange({ ...edit, captions: caps.map((x) => (x.id === cp.id ? { ...x, text: e.target.value, words: undefined } : x)) }, 'cap-' + cp.id)} />
            <button className="btn small ghost" onClick={() => onChange({ ...edit, captions: caps.filter((x) => x.id !== cp.id) })}><Icon n="x" s={12} /></button>
          </div>
        ))}
      </div>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <button className="btn small" onClick={async () => { const p = await api.saveTextDialog(`${c.projectName}.srt`, 'srt', captionsSrt(edit)); if (p) c.toast('Saved ' + p); }}><Icon n="download" s={14} />{t('exportSrt')}</button>
        <button className="btn small" onClick={async () => { const p = await api.saveTextDialog(`${c.projectName}.vtt`, 'vtt', captionsVtt(edit)); if (p) c.toast('Saved ' + p); }}><Icon n="download" s={14} />{t('exportVtt')}</button>
      </div>
      <div className="lbl"><Icon n="globe" s={14} />{t('translateTo')}</div>
      <div className="row">
        <select value={target} onChange={(e) => setTarget(e.target.value)} className="grow">{['English', 'Bangla', 'Hindi', 'Arabic', 'Spanish', 'French', 'German', 'Indonesian', 'Japanese'].map((l) => <option key={l}>{l}</option>)}</select>
        <button className="btn small" disabled={!c.settings?.secretsSet?.openai} title={c.settings?.secretsSet?.openai ? '' : 'Add an AI key in Settings'} onClick={() => run(async () => { setBusy({ label: 'Translating', p: 0 }); onChange({ ...edit, captions: await translateCaptions(caps, target) }); })}>{t('translate')}</button>
      </div>
      <div className="lbl">{t('position')}</div>
      <Seg value={st.position} options={[['top', t('top')], ['middle', t('middle')], ['bottom', t('bottom')]]} onChange={(v) => setSt({ position: v })} />
      <Slider label={t('fontSize')} value={st.fontSize} min={20} max={110} step={1} onChange={(v) => setSt({ fontSize: v }, 'capfs')} />
      <div className="row"><span className="lbl grow">{t('color')}</span><input type="color" value={st.color} onChange={(e) => setSt({ color: e.target.value }, 'capc')} />
        <span className="lbl">{t('bgColor')}</span><input type="color" value={st.bg} onChange={(e) => setSt({ bg: e.target.value }, 'capbg')} /></div>
      <Slider label={t('opacity')} value={st.bgOpacity} min={0} max={1} step={0.05} fmt={pct} onChange={(v) => setSt({ bgOpacity: v }, 'capbo')} />
      <Row label={t('wordHighlight')}><Switch on={st.wordHighlight} onChange={(v) => setSt({ wordHighlight: v })} /></Row>
      {st.wordHighlight && <Row label="Highlight"><input type="color" value={st.highlight} onChange={(e) => setSt({ highlight: e.target.value }, 'caph')} /></Row>}
      <div className="lbl">{t('font')}</div>
      <FontPicker value={st.font} onPick={(f) => setSt({ font: f }, 'capfont')} />
      <KineticSection {...c} />
    </>}
    <div className="lbl" style={{ marginTop: 6 }}><Icon n="scissors" s={14} />Auto-cut</div>
    <Slider label={t('minSilence')} value={minSil} min={300} max={3000} step={100} fmt={(v) => `${(v / 1000).toFixed(1)}s`} onChange={setMinSil} />
    <div className="row" style={{ flexWrap: 'wrap' }}>
      <button className="btn small" onClick={() => run(async () => {
        setBusy({ label: 'Analysing audio', p: 0 });
        const r = await cutSilences(edit, c.media, minSil, (p) => setBusy({ label: 'Analysing audio', p }));
        onChange({ ...edit, segments: r.segments });
        c.toast(`Removed ${r.removed.length} silent parts (${(r.removed.reduce((n, x) => n + x.end - x.start, 0) / 1000).toFixed(1)} s)`);
      })}><Icon n="volx" s={14} />{t('cutSilences')}</button>
      <button className="btn small" data-tip="Silero VAD inside tinyasr finds the speech; gaps are cut" onClick={() => run(async () => {
        setBusy({ label: 'VAD', p: 0 });
        const r = await cutSilencesVad(edit, c.projectDir, c.media, lang, minSil, c.durationMs, (label, p) => setBusy({ label, p }));
        onChange({ ...edit, segments: r.segments });
        c.toast(`VAD: removed ${r.removed.length} silent parts`);
      })}><Icon n="volx" s={14} />Silence cut (VAD)</button>
      <button className="btn small" disabled={!caps.some((x) => x.words?.length)} title="Needs captions with word timing" onClick={() => { const r = cutFillers(edit); onChange({ ...edit, segments: r.segments, captions: r.captions }); c.toast(`Removed ${r.removed} filler words`); }}><Icon n="volx" s={14} />{t('cutFillers')}</button>
    </div>
    <DubSection {...c} />
  </>;
}

// ---------------- audio: tracks, music (18), voiceover (11) ----------------
export function AudioPanel(c: PanelCtx) {
  const t = useT();
  const { edit, onChange } = c;
  const a = edit.audio, m = edit.music!;
  const [voices, setVoices] = useState<Array<{ id: string; name: string; language?: string }>>([]);
  const [voice, setVoice] = useState(c.settings?.cartesia.voiceId ?? '');
  const [vlang, setVlang] = useState(c.settings?.cartesia.language ?? 'en');
  const [script, setScript] = useState('');
  const [replace, setReplace] = useState(true);
  const [busy, setBusy] = useState(false);
  const setA = (p: Partial<typeof a>, key = 'aud') => onChange({ ...edit, audio: { ...a, ...p } }, key);
  const setM = (p: Partial<typeof m>, key = 'music') => onChange({ ...edit, music: { ...m, ...p } }, key);
  const hasKey = !!c.settings?.secretsSet?.cartesia;
  return <>
    {c.media.mic && <div className="col" style={{ gap: 6 }}>
      <Row label={t('microphone')}><button className={'btn small' + (a.micMuted ? ' danger' : '')} onClick={() => setA({ micMuted: !a.micMuted })}>{a.micMuted ? <><Icon n="volx" s={14} />{t('mute')}</> : <Icon n="vol" s={14} />}</button></Row>
      <Slider label={t('micVolume')} value={a.micVolume} min={0} max={2} step={0.05} fmt={pct} onChange={(v) => setA({ micVolume: v }, 'micv')} />
    </div>}
    {c.media.system && <div className="col" style={{ gap: 6 }}>
      <Row label={t('systemAudio')}><button className={'btn small' + (a.systemMuted ? ' danger' : '')} onClick={() => setA({ systemMuted: !a.systemMuted })}>{a.systemMuted ? <><Icon n="volx" s={14} />{t('mute')}</> : <Icon n="vol" s={14} />}</button></Row>
      <Slider label={t('systemVolume')} value={a.systemVolume} min={0} max={2} step={0.05} fmt={pct} onChange={(v) => setA({ systemVolume: v }, 'sysv')} />
    </div>}
    <div className="lbl"><Icon n="music" s={14} />{t('music')}</div>
    <select value={m.path ?? ''} onChange={(e) => setM({ path: e.target.value || undefined })}>
      <option value="">{t('none2')}</option>
      {BUILTIN_MUSIC.map((b) => <option key={b.id} value={appFilePath(b.file)}>{b.name} (Cliqzen loop)</option>)}
      {m.path && !BUILTIN_MUSIC.some((b) => appFilePath(b.file) === m.path) && <option value={m.path}>{m.path.replace(/^.*[\\/]/, '')}</option>}
    </select>
    <button className="btn small" onClick={async () => { const p = await api.openMediaDialog('audio'); if (p) setM({ path: p }); }}><Icon n="folder" s={14} />{t('chooseMusic')}</button>
    {m.path && <>
      <Slider label={t('volume')} value={m.volume} min={0} max={1} step={0.05} fmt={pct} onChange={(v) => setM({ volume: v }, 'mvol')} />
      <Row label={t('ducking')}><Switch on={m.ducking} onChange={(v) => setM({ ducking: v })} /></Row>
      {m.ducking && <Slider label="Duck amount" value={m.duckAmount} min={0.2} max={0.95} step={0.05} fmt={pct} onChange={(v) => setM({ duckAmount: v }, 'mduck')} />}
      <Row label={t('loopMusic')}><Switch on={m.loop} onChange={(v) => setM({ loop: v })} /></Row>
    </>}
    <div className="lbl" style={{ marginTop: 6 }}><Icon n="speech" s={14} />{t('voiceover')}</div>
    {!hasKey && <div className="note">Add your Cartesia API key in Settings → {t('apiKeys')}.</div>}
    <textarea rows={4} placeholder={t('script')} value={script} onChange={(e) => setScript(e.target.value)} />
    <div className="row">
      <select className="grow" value={voice} onChange={(e) => setVoice(e.target.value)}>
        <option value="">{voices.length ? t('voice') : (c.settings?.cartesia.voiceId ? 'Default voice from Settings' : '—')}</option>
        {voices.map((v) => <option key={v.id} value={v.id}>{v.name}{v.language ? ` (${v.language})` : ''}</option>)}
      </select>
      <button className="btn small" disabled={!hasKey} onClick={async () => { try { setVoices(await api.ttsVoices()); } catch (e: any) { c.toast(String(e?.message || e)); } }}>{t('loadVoices')}</button>
    </div>
    <div className="kv"><span className="lbl">{t('language')}</span>
      <select value={vlang} onChange={(e) => setVlang(e.target.value)}>{[['en', 'English'], ['bn', 'বাংলা'], ['hi', 'हिन्दी'], ['ar', 'Arabic'], ['es', 'Spanish'], ['fr', 'French'], ['de', 'German'], ['ja', 'Japanese']].map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></div>
    <Row label={t('replaceAudio')}><Switch on={replace} onChange={setReplace} /></Row>
    <button className="btn primary" disabled={!hasKey || !script.trim() || busy || !(voice || c.settings?.cartesia.voiceId)} onClick={async () => {
      setBusy(true);
      try {
        const at = c.mainOut();
        const clip = await makeVoiceover(c.projectDir, script.trim(), voice, vlang, at);
        const srcA = c.curSrc();
        const ranges = replace ? [...(a.replaceRanges ?? []), { start: Math.round(srcA), end: Math.round(srcA + clip.durationMs) }] : a.replaceRanges;
        onChange({ ...edit, voiceovers: [...(edit.voiceovers ?? []), clip], audio: { ...a, replaceRanges: ranges } });
        c.toast(`Voiceover added (${(clip.durationMs / 1000).toFixed(1)} s)`);
      } catch (e: any) { c.toast(String(e?.message || e)); } finally { setBusy(false); }
    }}>{busy ? '…' : <><Icon n="sparkles" s={14} />{t('generateInsert')}</>}</button>
    {!!a.replaceRanges?.length && <button className="btn small" onClick={() => setA({ replaceRanges: [] })}><Icon n="undo" s={14} />Unmute replaced ranges ({a.replaceRanges.length})</button>}
  </>;
}

// ---------------- brand kit (17) ----------------
export function BrandPanel(c: PanelCtx & { onSettings: (s: AppSettings) => void }) {
  const t = useT();
  const { edit, onChange } = c;
  const b = edit.brand!;
  const [name, setName] = useState('');
  const setB = (p: Partial<BrandSettings>, key = 'brand') => onChange({ ...edit, brand: { ...b, ...p } }, key);
  const card = (k: 'intro' | 'outro') => {
    const cd = b[k];
    return <div className="col" style={{ gap: 6 }}>
      <Row label={k === 'intro' ? t('intro') : t('outro')}><Switch on={cd.enabled} onChange={(v) => setB({ [k]: { ...cd, enabled: v } } as any)} /></Row>
      {cd.enabled && <>
        <input placeholder={t('title')} value={cd.title} onChange={(e) => setB({ [k]: { ...cd, title: e.target.value } } as any, k + 't')} />
        <input placeholder={t('subtitle')} value={cd.subtitle} onChange={(e) => setB({ [k]: { ...cd, subtitle: e.target.value } } as any, k + 's')} />
        <Slider label={t('duration')} value={cd.durationMs / 1000} min={1} max={8} step={0.5} fmt={(v) => `${v}s`} onChange={(v) => setB({ [k]: { ...cd, durationMs: v * 1000 } } as any, k + 'd')} />
      </>}
    </div>;
  };
  const presets = c.settings?.brandPresets ?? [];
  return <>
    <div className="lbl"><Icon n="brand" s={14} />{t('logo')}</div>
    <div className="row">
      <button className="btn small" onClick={async () => { const p = await api.openMediaDialog('image'); if (p) setB({ logoPath: p }); }}><Icon n="image" s={14} />{t('chooseLogo')}</button>
      {b.logoPath && <button className="btn small ghost" onClick={() => setB({ logoPath: undefined })}>{t('removeLogo')}</button>}
    </div>
    {b.logoPath && <>
      <Seg value={b.logoPos} options={[['tl', <Icon n="arrow" s={14} style={{ transform: 'rotate(-90deg)' }} />], ['tr', <Icon n="arrow" s={14} />], ['bl', <Icon n="arrow" s={14} style={{ transform: 'rotate(180deg)' }} />], ['br', <Icon n="arrow" s={14} style={{ transform: 'rotate(90deg)' }} />]]} onChange={(v) => setB({ logoPos: v })} />
      <Slider label={t('size')} value={b.logoSize} min={0.03} max={0.3} step={0.01} fmt={pct} onChange={(v) => setB({ logoSize: v }, 'lsize')} />
      <Slider label={t('opacity')} value={b.logoOpacity} min={0.1} max={1} step={0.05} fmt={pct} onChange={(v) => setB({ logoOpacity: v }, 'lop')} />
    </>}
    <div className="row"><span className="lbl grow">{t('primary')}</span><input type="color" value={b.primary} onChange={(e) => setB({ primary: e.target.value }, 'bp')} />
      <span className="lbl">{t('secondary')}</span><input type="color" value={b.secondary} onChange={(e) => setB({ secondary: e.target.value }, 'bs')} /></div>
    <div className="lbl">{t('font')}</div>
    <FontPicker value={b.font} onPick={(f) => setB({ font: f }, 'bf')} />
    <datalist id="fontlist">{['Segoe UI', 'Segoe UI Variable Display', 'Nirmala UI', 'Arial', 'Bahnschrift', 'Georgia', 'Consolas', 'Verdana', 'Trebuchet MS', 'Impact'].map((f) => <option key={f} value={f} />)}</datalist>
    {card('intro')}
    {card('outro')}
    <div className="lbl">{t('presets')}</div>
    <div className="row"><input className="grow" placeholder={t('presetName')} value={name} onChange={(e) => setName(e.target.value)} />
      <button className="btn small" disabled={!name.trim()} onClick={async () => { const s = await api.setSettings({ brandPresets: [...presets.filter((p) => p.name !== name.trim()), { name: name.trim(), brand: b }] }); c.onSettings(s); setName(''); c.toast(t('saved')); }}>{t('savePreset')}</button></div>
    {presets.map((p) => (
      <div className="row" key={p.name}>
        <span className="grow">{p.name}</span>
        <button className="btn small" onClick={() => setB({ ...p.brand })}>{t('applyPreset')}</button>
        <button className="btn small ghost" onClick={async () => c.onSettings(await api.setSettings({ brandPresets: presets.filter((x) => x.name !== p.name) }))}><Icon n="x" s={12} /></button>
      </div>
    ))}
  </>;
}

// ---------------- chapters (14) + v1.6 generate chapters & title ----------------
export function ChaptersPanel(c: PanelCtx) {
  const t = useT();
  const L = useL();
  const { edit, onChange } = c;
  const chs = edit.chapters ?? [];
  const [sug, setSug] = useState<(ChapterSuggestion & { source: 'local' | 'ai' }) | null>(null);
  const [descOverride, setDescOverride] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const prog = programChapters(edit);
  const text = chaptersText(prog);
  const valid = chaptersValidForYouTube(prog.length && prog[0].at > 0 ? [{ at: 0 }, ...prog] : prog, programDuration(edit));
  const hasKey = !!c.settings?.secretsSet?.openai;
  // Suggested chapters are source ms; the description/preview use program time.
  const sugProg = sug ? programChapters({ ...edit, chapters: sug.chapters.map((ch, i) => ({ id: 'sug' + i, at: ch.at, title: ch.title })) }) : [];
  const description = descOverride ?? (sug ? buildDescription({ title: sug.title, summary: sug.summary, chapters: sugProg, tags: sug.tags }) : '');
  const copy = (value: string) => { api.clipboard(value); c.toast(t('copy') + ' ✓'); };

  const generate = async () => {
    const caps = edit.captions ?? [];
    const local: ChapterSuggestion = {
      title: suggestTitle(caps, c.projectName),
      summary: suggestSummary(caps),
      chapters: generateLocalChapters(caps, c.durationMs),
      tags: [],
    };
    setDescOverride(null);
    setSug({ ...local, source: 'local' });
    if (!caps.length) c.toast(L('No captions yet — generate captions first for chapters.', 'এখনো ক্যাপশন নেই — অধ্যায়ের জন্য আগে ক্যাপশন তৈরি করুন।'));
    if (!hasKey || !caps.length) return;
    setBusy(true);
    try {
      const ai = await aiChaptersTitle(edit, c.projectName, c.durationMs);
      setSug({
        title: ai.title || local.title,
        summary: ai.summary || local.summary,
        chapters: ai.chapters.length ? ai.chapters : local.chapters,
        tags: ai.tags,
        source: 'ai',
      });
    } catch {
      c.toast(L('AI failed — using local chapters.', 'AI হয়নি — লোকাল অধ্যায় ব্যবহার হচ্ছে।'));
    } finally { setBusy(false); }
  };

  return <>
    <div className="lbl"><Icon n="flag" s={14} />{t('chapterList')}</div>
    <button className="btn small" onClick={() => onChange({ ...edit, chapters: [...chs, { id: 'chap_' + Date.now().toString(36), at: Math.round(c.curSrc()), title: `Chapter ${chs.length + 1}` }].sort((a, b) => a.at - b.at) })}>＋ {t('addChapterHere')} (M)</button>
    {chs.map((ch) => (
      <div className="caprow" key={ch.id}>
        <span className="t">{fmtTime(ch.at)}</span>
        <input value={ch.title} onChange={(e) => onChange({ ...edit, chapters: chs.map((x) => (x.id === ch.id ? { ...x, title: e.target.value } : x)) }, 'ch-' + ch.id)} />
        <button className="btn small ghost" onClick={() => onChange({ ...edit, chapters: chs.filter((x) => x.id !== ch.id) })}><Icon n="x" s={12} /></button>
      </div>
    ))}
    {text && <>
      <textarea rows={Math.min(8, prog.length + 2)} readOnly value={text} />
      {!valid && <div className="muted" style={{ fontSize: 11 }}>{L('YouTube needs ≥ 3 chapters, each ≥ 10 s, starting at 00:00.', 'ইউটিউবের জন্য ≥ ৩টি অধ্যায় লাগবে, প্রতিটি ≥ ১০ সেকেন্ড, 00:00 থেকে শুরু।')}</div>}
      <button className="btn small" onClick={() => copy(text)}><Icon n="layers" s={14} />{t('copyChapters')}</button>
    </>}
    <div className="lbl"><Icon n="wand" s={14} />{L('Chapters & title', 'অধ্যায় ও শিরোনাম')}</div>
    <button className="btn primary" disabled={busy} onClick={generate}>
      {busy ? '…' : <><Icon n="sparkles" s={14} />{L('Generate chapters & title', 'অধ্যায় ও শিরোনাম তৈরি করুন')}</>}
    </button>
    <div className="muted" style={{ fontSize: 11 }}>
      {hasKey
        ? L('Made from your captions; AI improves it with your key.', 'ক্যাপশন থেকে তৈরি; আপনার কী দিয়ে AI আরও ভালো করবে।')
        : L('Works offline from your captions — no AI key needed.', 'ক্যাপশন থেকে অফলাইনে তৈরি — AI কী লাগবে না।')}
    </div>
    {sug && <>
      <div className="row">
        <span className="lbl grow">{L('Suggested title', 'প্রস্তাবিত শিরোনাম')}</span>
        <span className={'chip sm' + (sug.source === 'ai' ? ' ok' : '')}>{sug.source === 'ai' ? 'AI' : L('local', 'লোকাল')}</span>
      </div>
      <input value={sug.title} onChange={(e) => setSug({ ...sug, title: e.target.value })} />
      <span className="lbl">{L('Summary', 'সারসংক্ষেপ')}</span>
      <textarea rows={3} value={sug.summary} onChange={(e) => setSug({ ...sug, summary: e.target.value })} />
      {!!sugProg.length && <>
        <span className="lbl">{L('Suggested chapters', 'প্রস্তাবিত অধ্যায়')} · {sugProg.length}</span>
        <div className="caplist">
          {sugProg.map((ch, i) => (
            <div className="caprow" key={i}><span className="t">{fmtTime(ch.at)}</span><span className="grow">{ch.title}</span></div>
          ))}
        </div>
        <button className="btn small" onClick={() => {
          onChange({ ...edit, chapters: sug.chapters.map((ch, i) => ({ id: 'chap_' + Date.now().toString(36) + '_' + i, at: Math.round(ch.at), title: ch.title })) });
          c.toast(L('Chapters applied.', 'অধ্যায় প্রয়োগ হয়েছে।'));
        }}><Icon n="check" s={14} />{L('Apply chapters', 'অধ্যায় প্রয়োগ করুন')}{chs.length ? L(' (replaces markers)', ' (আগের মার্কার বদলাবে)') : ''}</button>
      </>}
      <span className="lbl">{t('description')}</span>
      <textarea rows={7} value={description} onChange={(e) => setDescOverride(e.target.value)} />
      {!!sug.tags.length && <div className="muted" style={{ fontSize: 11 }}>{sug.tags.map((tag) => '#' + tag).join(' ')}</div>}
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <button className="btn small" disabled={!sug.title.trim()} onClick={() => copy(sug.title)}><Icon n="layers" s={14} />{L('Copy title', 'শিরোনাম কপি')}</button>
        <button className="btn small" disabled={!description.trim()} onClick={() => copy(description)}><Icon n="layers" s={14} />{L('Copy description', 'বর্ণনা কপি')}</button>
      </div>
    </>}
  </>;
}

// ---------------- selection panels for new item types ----------------
export function OverlayPanel(c: PanelCtx & { id: string }) {
  const t = useT();
  const { edit, onChange } = c;
  const o = edit.overlays?.find((x) => x.id === c.id);
  if (!o) return null;
  const upd = (p: Partial<OverlayClip>, key?: string) => onChange({ ...edit, overlays: edit.overlays!.map((x) => (x.id === o.id ? { ...x, ...p } : x)) }, key);
  return <>
    <div className="lbl"><Icon n="image" s={14} />{t('overlay')} · {fmtTime(o.start, true)} → {fmtTime(o.end, true)}</div>
    <div className="muted" style={{ fontSize: 11, wordBreak: 'break-all' }}>{o.path}</div>
    <Seg value={o.mode} options={[['pip', t('pip')], ['full', t('full')]]} onChange={(v) => upd({ mode: v })} />
    {o.mode === 'pip' && <>
      <Slider label={t('size')} value={o.w} min={0.1} max={0.9} step={0.01} fmt={pct} onChange={(v) => upd({ w: v }, 'ovw')} />
      <Slider label="X" value={o.x} min={0} max={1} step={0.01} fmt={pct} onChange={(v) => upd({ x: v }, 'ovx')} />
      <Slider label="Y" value={o.y} min={0} max={1} step={0.01} fmt={pct} onChange={(v) => upd({ y: v }, 'ovy')} />
    </>}
    <Slider label={t('opacity')} value={o.opacity} min={0.1} max={1} step={0.05} fmt={pct} onChange={(v) => upd({ opacity: v }, 'ovo')} />
    {o.kind === 'video' && <Slider label="Start offset" value={(o.offset ?? 0) / 1000} min={0} max={60} step={0.1} fmt={(v) => `${v.toFixed(1)}s`} onChange={(v) => upd({ offset: v * 1000 }, 'ovoff')} />}
    <button className="btn danger" onClick={() => { onChange({ ...edit, overlays: edit.overlays!.filter((x) => x.id !== o.id) }); c.setSel(null); }}><Icon n="trash" s={14} />{t('del')}</button>
  </>;
}

export function VoicePanel(c: PanelCtx & { id: string }) {
  const t = useT();
  const { edit, onChange } = c;
  const v = edit.voiceovers?.find((x) => x.id === c.id);
  if (!v) return null;
  return <>
    <div className="lbl"><Icon n="speech" s={14} />{t('voiceover')} · {fmtTime(v.at, true)} ({(v.durationMs / 1000).toFixed(1)}s)</div>
    <div className="note">{v.text}</div>
    <Slider label={t('volume')} value={v.volume} min={0} max={2} step={0.05} fmt={pct} onChange={(x) => onChange({ ...edit, voiceovers: edit.voiceovers!.map((y) => (y.id === v.id ? { ...y, volume: x } : y)) }, 'vov')} />
    <button className="btn danger" onClick={() => { onChange({ ...edit, voiceovers: edit.voiceovers!.filter((x) => x.id !== v.id) }); c.setSel(null); }}><Icon n="trash" s={14} />{t('del')}</button>
  </>;
}

export function CaptionItemPanel(c: PanelCtx & { id: string }) {
  const t = useT();
  const { edit, onChange } = c;
  const cp = edit.captions?.find((x) => x.id === c.id);
  if (!cp) return null;
  const upd = (p: Partial<typeof cp>, key?: string) => onChange({ ...edit, captions: edit.captions!.map((x) => (x.id === cp.id ? { ...x, ...p } : x)) }, key);
  return <>
    <div className="lbl"><Icon n="captions" s={14} />{fmtTime(cp.start, true)} → {fmtTime(cp.end, true)}</div>
    <textarea rows={3} value={cp.text} onChange={(e) => upd({ text: e.target.value, words: undefined }, 'capt-' + cp.id)} />
    <Slider label="Start" value={cp.start / 1000} min={0} max={c.durationMs / 1000} step={0.05} fmt={(v) => `${v.toFixed(2)}s`} onChange={(v) => upd({ start: Math.min(v * 1000, cp.end - 100) }, 'caps-' + cp.id)} />
    <Slider label="End" value={cp.end / 1000} min={0} max={c.durationMs / 1000} step={0.05} fmt={(v) => `${v.toFixed(2)}s`} onChange={(v) => upd({ end: Math.max(v * 1000, cp.start + 100) }, 'cape-' + cp.id)} />
    <button className="btn danger" onClick={() => { onChange({ ...edit, captions: edit.captions!.filter((x) => x.id !== cp.id) }); c.setSel(null); }}><Icon n="trash" s={14} />{t('del')}</button>
  </>;
}

export function useSettings() {
  const [s, setS] = useState<AppSettings | null>(null);
  useEffect(() => { api.getSettings().then(setS); }, []);
  return [s, setS] as const;
}
export { onTask };
