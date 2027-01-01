// v1.3 inspector panels: transcript editing + AI co-editor, effects, templates, camera layouts / green screen,
// kinetic captions + Google Fonts, AI dubbing, and selection panels for the new timeline items.
import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import type { CamLayout, CamLayoutBlock, CursorRange, CursorStyle, DeviceFrame, EditState, KineticStyle, SpotlightRegion, TemplateItem, Transition, TransitionKind } from '../../core/types';
import { transcriptWords, isWordCut, cutWords, restoreSrcRange, sentenceOf, wordCutRanges, editCaptionWord } from '../../core/transcript';
import { isFiller } from '../../core/captions';
import { srcToOut, outputDuration, segmentOutStarts, removeSrcRanges } from '../../core/timeline';
import { mistakeCutRanges } from '../../core/mistakes';
import { newId } from '../../core/zoom';
import { TEMPLATES, TRANSITIONS, makeTemplateItem, templateById, type TemplateDef } from '../../core/templates';
import { defaultEffects, defaultCamFx } from '../../core/defaults';
import { trackBoxAt, type RedactTrack } from '../../core/redact';
import type { AiPlan, PlanPreview } from '../../core/aiedit';
import { api, fmtTime } from '../api';
import { useL } from '../L';
import { CURSORS } from '../../core/cursors';
import { Icon } from '../icons';
import { Switch } from '../views/Recorder';
import { Slider, Seg, type PanelCtx } from './Panels';
import { generateCaptions } from './tools';
import { planCommand, previewPlan, generateDub, scanRedactions } from './tools13';
import { drawTemplate } from '../render/templates';

const Row = ({ label, children }: { label: ReactNode; children: ReactNode }) => <div className="toggle"><span className="lbl">{label}</span>{children}</div>;
const pct = (v: number) => `${Math.round(v * 100)}%`;
const Busy = ({ label, p }: { label: string; p: number }) => <div className="col" style={{ gap: 4 }}><div className="muted" style={{ fontSize: 12 }}>{label} {p > 0 ? pct(p) : ''}</div><div className="progress"><div style={{ width: `${Math.round(p * 100)}%` }} /></div></div>;
const Section = ({ icon, title, children, right }: { icon: string; title: string; children?: ReactNode; right?: ReactNode }) => (
  <div className="lbl between" style={{ marginTop: 4 }}><span className="row" style={{ gap: 6 }}><Icon n={icon} s={14} />{title}</span>{right}</div>
);

// ============ 1 + 2: transcript editing and AI co-editor ============
export function TranscriptPanel(c: PanelCtx & { seekSrc: (src: number) => void }) {
  const L = useL();
  const { edit, onChange } = c;
  const words = useMemo(() => transcriptWords(edit.captions), [edit.captions]);
  const cut = useMemo(() => words.map((w) => isWordCut(edit.segments, w)), [words, edit.segments]);
  const [sel, setSel] = useState<Set<number>>(new Set());
  const [anchor, setAnchor] = useState<number | null>(null);
  const [now, setNow] = useState(-1);
  const [busy, setBusy] = useState<{ label: string; p: number } | null>(null);
  const dragging = useRef(false);
  const boxRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const id = setInterval(() => {
      const t = c.curSrc();
      const i = words.findIndex((w) => t >= w.start && t <= w.end + 60);
      setNow(i);
    }, 180);
    return () => clearInterval(id);
  }, [words, c]);
  useEffect(() => { const up = () => { dragging.current = false; }; window.addEventListener('pointerup', up); return () => window.removeEventListener('pointerup', up); }, []);
  const range = (a: number, b: number) => new Set(Array.from({ length: Math.abs(b - a) + 1 }, (_, k) => Math.min(a, b) + k));
  const selIdx = [...sel].sort((a, b) => a - b);
  const selCut = selIdx.length > 0 && selIdx.every((i) => cut[i]);
  const del = () => {
    const live = selIdx.filter((i) => !cut[i]);
    if (!live.length) return;
    onChange({ ...edit, segments: cutWords(edit.segments, words, live) });
    setSel(new Set());
    c.toast(L(`Cut ${live.length} word${live.length > 1 ? 's' : ''}`, `${live.length}টি শব্দ কাটা হলো`));
  };
  const restore = () => {
    let segs = edit.segments;
    for (const r of wordCutRanges(words, selIdx, 120)) segs = restoreSrcRange(segs, r.start, r.end, c.durationMs);
    onChange({ ...edit, segments: segs }); setSel(new Set());
  };
  const fillers = words.map((w, i) => (isFiller(w.text) && !cut[i] ? i : -1)).filter((i) => i >= 0);
  const cutCount = cut.filter(Boolean).length;
  // Per-word caption editing: one selected word -> inline input (timing kept, text rebuilt).
  const [wordEdit, setWordEdit] = useState<{ capId: string; wi: number; value: string } | null>(null);
  const single = selIdx.length === 1 ? words[selIdx[0]] : null;
  const startWordEdit = () => { if (single) setWordEdit({ capId: single.capId, wi: single.wi, value: single.text }); };
  const saveWordEdit = () => {
    if (!wordEdit) return;
    const removed = !wordEdit.value.trim();
    onChange({ ...edit, captions: editCaptionWord(edit.captions ?? [], wordEdit.capId, wordEdit.wi, wordEdit.value) });
    setWordEdit(null);
    if (removed) setSel(new Set()); // indices shift after a deletion
    boxRef.current?.focus();
    c.toast(removed ? L('Word removed — Ctrl Z to undo', 'শব্দ মুছে গেল — আনডু করতে Ctrl Z') : L('Word updated', 'শব্দ বদলানো হলো'));
  };

  // AI co-editor
  const [cmd, setCmd] = useState('');
  const [plan, setPlan] = useState<{ plan: AiPlan; preview: PlanPreview; next: EditState; source: string } | null>(null);
  const hasKey = !!c.settings?.secretsSet?.openai;
  const runCmd = async (command: string) => {
    setBusy({ label: L('Thinking', 'ভাবছি'), p: 0 });
    try {
      const { plan: pl, source } = await planCommand(command, edit, c.durationMs, hasKey);
      const r = previewPlan(edit, pl, c.durationMs);
      setPlan({ plan: pl, preview: r.preview, next: r.edit, source });
    } catch (e: any) { c.toast(String(e?.message || e)); } finally { setBusy(null); }
  };
  const chips: Array<[string, string]> = [
    [L('Remove mistakes', 'ভুল বাদ দাও'), 'remove mistakes, filler words and repeated phrases'],
    [L('Tighten pauses', 'বিরতি ছোট করো'), 'tighten pauses'],
    [L('60 s highlight', '৬০ সেকেন্ডের হাইলাইট'), 'make a 60 second highlight'],
    [L('Add chapters', 'অধ্যায় যোগ করো'), 'add chapters at topic changes'],
  ];
  const mistakes = edit.mistakes ?? [];
  const cutMistakes = () => {
    const ranges = mistakeCutRanges(mistakes, edit.captions, c.durationMs);
    const segments = removeSrcRanges(edit.segments, ranges);
    if (!ranges.length || segments === edit.segments) { c.toast(L('Nothing to cut at those marks', 'ওই চিহ্নগুলোতে কাটার কিছু নেই')); return; }
    onChange({ ...edit, segments, mistakes: [] });
    const secs = (ranges.reduce((n, r) => n + r.end - r.start, 0) / 1000).toFixed(1);
    c.toast(L(`Cut ${mistakes.length} marked mistake${mistakes.length > 1 ? 's' : ''} (−${secs} s) — Ctrl Z to undo`, `${mistakes.length}টি চিহ্নিত ভুল কাটা হলো (−${secs} সেকেন্ড) — আনডু করতে Ctrl Z`));
  };
  return <>
    {mistakes.length > 0 && <>
      <Section icon="x" title={L('Marked mistakes', 'চিহ্নিত ভুল')} right={<span className="chip sm" style={{ color: '#e5484d' }}>✕ {mistakes.length}</span>} />
      <div className="muted" style={{ fontSize: 11.5 }}>{L('Marked while recording (Ctrl+Shift+M). Cutting removes each bad take from the previous pause (or 5 s back without captions) to just after the mark — the retake stays.', 'রেকর্ডিংয়ের সময় চিহ্নিত (Ctrl+Shift+M)। কাটলে প্রতিটি খারাপ অংশ আগের বিরতি থেকে (ক্যাপশন না থাকলে ৫ সেকেন্ড পেছন থেকে) চিহ্নের ঠিক পর পর্যন্ত বাদ যাবে — রিটেক থাকবে।')}</div>
      <div className="chiprow">{mistakes.map((m, i) => <button key={i} className="chip" style={{ color: '#e5484d' }} onClick={() => c.seekSrc(m)} title={L('Jump to mark', 'চিহ্নে যান')}>✕ {fmtTime(m, true)}</button>)}</div>
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <button className="btn small danger" onClick={cutMistakes}><Icon n="scissors" s={14} />{L(`Cut marked mistakes (${mistakes.length})`, `চিহ্নিত ভুল কাটুন (${mistakes.length})`)}</button>
        <button className="btn small ghost" onClick={() => onChange({ ...edit, mistakes: [] })}>{L('Dismiss marks', 'চিহ্ন মুছুন')}</button>
      </div>
    </>}
    <Section icon="type" title={L('Edit by text', 'লেখা দিয়ে এডিট')} right={words.length ? <span className="chip sm">{words.length} {L('words', 'শব্দ')} · {cutCount} {L('cut', 'কাটা')}</span> : null} />
    {!words.length ? <>
      <div className="note">{L('Generate captions to get a transcript. Then select words and press Delete to cut them from the video — like editing a document.', 'ট্রান্সক্রিপ্ট পেতে ক্যাপশন তৈরি করুন। তারপর শব্দ সিলেক্ট করে Delete চাপলেই ভিডিও থেকে কেটে যাবে — ডকুমেন্ট এডিটের মতো।')}</div>
      {busy ? <Busy {...busy} /> : <button className="btn primary" onClick={async () => {
        try {
          setBusy({ label: L('Transcribing', 'ট্রান্সক্রাইব হচ্ছে'), p: 0 });
          const list = await generateCaptions(c.projectDir, c.media, c.settings?.whisper.model ?? 'base', c.settings?.whisper.language ?? 'auto', false, (label, p) => setBusy({ label, p }), c.settings?.asrEngine ?? 'tinyasr');
          onChange({ ...edit, captions: list });
        } catch (e: any) { c.toast(String(e?.message || e)); } finally { setBusy(null); }
      }}><Icon n="sparkles" s={14} />{L('Generate transcript', 'ট্রান্সক্রিপ্ট তৈরি')}</button>}
    </> : <>
      <div className="transcript" ref={boxRef} tabIndex={0} onKeyDown={(e) => {
        if (e.key === 'Delete' || e.key === 'Backspace') { e.preventDefault(); e.stopPropagation(); if (selCut) restore(); else del(); }
        if ((e.key === 'F2' || (!e.ctrlKey && !e.metaKey && !e.altKey && e.key.toLowerCase() === 'e')) && single) { e.preventDefault(); e.stopPropagation(); startWordEdit(); }
        if (e.key === 'Escape') { e.stopPropagation(); setSel(new Set()); }
        if (e.ctrlKey && e.key.toLowerCase() === 'a') { e.preventDefault(); e.stopPropagation(); setSel(range(0, words.length - 1)); }
      }}>
        {words.map((w, i) => (
          <span key={i} className={'w' + (cut[i] ? ' cut' : '') + (sel.has(i) ? ' sel' : '') + (i === now ? ' now' : '') + (isFiller(w.text) ? ' fill' : '')}
            onPointerDown={(e) => {
              e.preventDefault(); boxRef.current?.focus(); setWordEdit(null);
              if (e.shiftKey && anchor != null) setSel(range(anchor, i));
              else if (e.detail === 2) { const [a, b] = sentenceOf(words, i); setSel(range(a, b)); }
              else { setSel(new Set([i])); setAnchor(i); dragging.current = true; c.seekSrc(w.start); }
            }}
            onPointerEnter={() => { if (dragging.current && anchor != null) setSel(range(anchor, i)); }}
            title={fmtTime(w.start, true)}>{w.text}{w.sentenceEnd ? <br /> : ' '}</span>
        ))}
      </div>
      {wordEdit && <div className="row">
        <span className="lbl">{L('Edit word', 'শব্দ বদলান')}</span>
        <input className="grow" autoFocus value={wordEdit.value} placeholder={L('New word (empty removes it)', 'নতুন শব্দ (খালি রাখলে মুছে যাবে)')}
          onFocus={(e) => e.target.select()}
          onChange={(e) => setWordEdit({ ...wordEdit, value: e.target.value })}
          onKeyDown={(e) => {
            e.stopPropagation();
            if (e.key === 'Enter') { e.preventDefault(); saveWordEdit(); }
            if (e.key === 'Escape') { e.preventDefault(); setWordEdit(null); boxRef.current?.focus(); }
          }} />
        <button className="btn primary small" onClick={saveWordEdit}><Icon n="check" s={14} />{L('Save', 'সেভ')}</button>
        <button className="btn small ghost" onClick={() => { setWordEdit(null); boxRef.current?.focus(); }}>{L('Cancel', 'বাতিল')}</button>
      </div>}
      <div className="row" style={{ flexWrap: 'wrap' }}>
        <button className="btn small" disabled={!single} onClick={startWordEdit}><Icon n="edit" s={14} />{L('Edit word', 'শব্দ বদলান')}</button>
        <button className="btn small" disabled={!selIdx.length || selCut} onClick={del}><Icon n="scissors" s={14} />{L('Cut selection', 'সিলেকশন কাটুন')}</button>
        <button className="btn small" disabled={!selIdx.some((i) => cut[i])} onClick={restore}><Icon n="undo" s={14} />{L('Restore', 'ফিরিয়ে আনুন')}</button>
        <button className="btn small" disabled={!fillers.length} onClick={() => setSel(new Set(fillers))}><Icon n="target" s={14} />{L('Select fillers', 'ফিলার সিলেক্ট')} ({fillers.length})</button>
      </div>
      <div className="muted" style={{ fontSize: 11.5 }}>{L('Click a word to jump · drag or Shift-click to select · double-click = sentence · E edits one word · Delete cuts · Ctrl Z undo', 'শব্দে ক্লিক = সেখানে যান · টেনে বা Shift-ক্লিকে সিলেক্ট · ডাবল-ক্লিক = বাক্য · E = এক শব্দ বদলান · Delete = কাটুন · Ctrl Z = আনডু')}</div>
    </>}

    <Section icon="wand" title={L('AI co-editor', 'AI কো-এডিটর')} right={<span className={'chip sm ' + (hasKey ? 'ok' : '')}>{hasKey ? L('AI key ✓', 'AI কী ✓') : L('local mode', 'লোকাল মোড')}</span>} />
    <div className="aibox">
      <textarea rows={2} placeholder={L('Tell me what to change… e.g. "make a 60-second highlight"', 'কী বদলাতে চান লিখুন… যেমন "৬০ সেকেন্ডের হাইলাইট বানাও"')} value={cmd} onChange={(e) => setCmd(e.target.value)}
        onKeyDown={(e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); if (cmd.trim()) runCmd(cmd.trim()); } e.stopPropagation(); }} />
      <button className="btn accent small" disabled={!cmd.trim() || !!busy} onClick={() => runCmd(cmd.trim())}><Icon n="sparkles" s={14} />{L('Run', 'চালান')}</button>
    </div>
    <div className="chiprow">{chips.map(([label, command]) => <button key={label} className="chip" onClick={() => { setCmd(command); runCmd(command); }}>{label}</button>)}</div>
    {busy && words.length > 0 && <Busy {...busy} />}
    {plan && <div className="diffcard">
      <div className="between"><b>{plan.plan.summary || L('Suggested edit', 'প্রস্তাবিত এডিট')}</b><span className="chip sm">{plan.source === 'ai' ? 'AI' : L('local', 'লোকাল')}</span></div>
      <DiffBar edit={edit} next={plan.next} />
      <div className="sumrow"><span className="chip">{fmtTime(plan.preview.beforeMs)} → {fmtTime(plan.preview.afterMs)}</span>{plan.preview.removedMs > 0 && <span className="chip warn">−{(plan.preview.removedMs / 1000).toFixed(1)} s</span>}<span className="chip">{plan.plan.ops.length} {L('changes', 'পরিবর্তন')}</span></div>
      <div className="difflist">{plan.preview.lines.slice(0, 40).map((l, i) => <div key={i} className={'dl ' + l.kind}><span>{l.kind === 'cut' ? '−' : l.kind === 'keep' ? '✓' : '+'}</span>{l.text}</div>)}</div>
      <div className="row"><button className="btn primary small" onClick={() => { onChange(plan.next); setPlan(null); c.toast(L('Applied — Ctrl Z to undo', 'প্রয়োগ হলো — আনডু করতে Ctrl Z')); }}><Icon n="check" s={14} />{L('Apply', 'প্রয়োগ')}</button><button className="btn small ghost" onClick={() => setPlan(null)}>{L('Discard', 'বাতিল')}</button></div>
    </div>}
  </>;
}

/** Kept vs removed portions of the source timeline, before -> after. */
function DiffBar({ edit, next }: { edit: EditState; next: EditState }) {
  const total = Math.max(1, ...edit.segments.map((s) => s.srcEnd), ...next.segments.map((s) => s.srcEnd));
  const strip = (e: EditState) => e.segments.filter((s) => !s.freeze).map((s) => ({ l: s.srcStart / total, w: (s.srcEnd - s.srcStart) / total }));
  return <div className="diffbar">
    <div className="track">{strip(edit).map((r, i) => <i key={i} style={{ left: `${r.l * 100}%`, width: `${r.w * 100}%` }} />)}</div>
    <div className="track after">{strip(next).map((r, i) => <i key={i} style={{ left: `${r.l * 100}%`, width: `${r.w * 100}%` }} />)}</div>
  </div>;
}

// ============ 5 + 13: camera layouts, avoid cursor, green screen ============
export const LAYOUTS: Array<[CamLayout, string, string, string]> = [['pip', 'webcam', 'Bubble', 'বাবল'], ['side', 'grid', 'Side by side', 'পাশাপাশি'], ['full', 'user', 'Camera only', 'শুধু ক্যামেরা'], ['hidden', 'eye', 'Hide camera', 'ক্যামেরা লুকান']];
export function CameraLayoutSection(c: PanelCtx) {
  const L = useL();
  const { edit, onChange } = c;
  const fx = edit.effects ?? defaultEffects();
  const add = (layout: CamLayout) => {
    const at = Math.round(c.curSrc());
    const b: CamLayoutBlock = { id: newId('cam'), start: at, end: Math.min(c.durationMs, at + 3000), layout };
    onChange({ ...edit, camLayouts: [...(edit.camLayouts ?? []), b].sort((a, x) => a.start - x.start) });
    (c.select ?? c.setSel)({ type: 'camlayout', id: b.id });
  };
  return <>
    <Section icon="layers" title={L('Camera layouts', 'ক্যামেরা লেআউট')} />
    <div className="layoutgrid">{LAYOUTS.map(([k, ic, en, bn]) => <button key={k} className="lcard" onClick={() => add(k)} data-tip={L('Add at playhead', 'প্লেহেডে যোগ')}><LayoutGlyph k={k} /><span><Icon n={ic} s={12} />{L(en, bn)}</span></button>)}</div>
    <div className="muted" style={{ fontSize: 11.5 }}>{L('Each click adds a 3 s layout block on the Camera track; layouts animate into each other.', 'প্রতি ক্লিকে ক্যামেরা ট্র্যাকে ৩ সেকেন্ডের লেআউট ব্লক যোগ হয়; লেআউটগুলো অ্যানিমেশনসহ বদলায়।')}</div>
    <Row label={L('Move bubble away from cursor', 'কার্সর এলে বাবল সরে যাবে')}><Switch on={fx.camAvoidCursor} onChange={(v) => onChange({ ...edit, effects: { ...fx, camAvoidCursor: v } })} /></Row>
  </>;
}
function LayoutGlyph({ k }: { k: CamLayout }) {
  return <svg viewBox="0 0 64 36" className="lglyph"><rect x="1" y="1" width="62" height="34" rx="5" className="fr" />
    {k === 'pip' && <><rect x="6" y="5" width="52" height="26" rx="3" className="sc" /><circle cx="52" cy="26" r="6" className="cm" /></>}
    {k === 'side' && <><rect x="4" y="5" width="36" height="26" rx="3" className="sc" /><rect x="44" y="7" width="16" height="22" rx="3" className="cm" /></>}
    {k === 'full' && <rect x="4" y="4" width="56" height="28" rx="3" className="cm" />}
    {k === 'hidden' && <rect x="6" y="5" width="52" height="26" rx="3" className="sc" />}
  </svg>;
}

export function ChromaControls(c: PanelCtx) {
  const L = useL();
  const { edit, onChange } = c;
  const fx = { ...defaultCamFx(), ...(edit.camFx ?? {}) };
  if (fx.mode !== 'chroma') return null;
  const set = (p: Partial<typeof fx>, key = 'chroma') => onChange({ ...edit, camFx: { ...fx, ...p } }, key);
  const hasDropper = typeof (window as any).EyeDropper === 'function';
  return <>
    <div className="row"><span className="lbl grow">{L('Key colour', 'কী রং')}</span>
      {['#00b140', '#00ff00', '#0047bb'].map((col) => <div key={col} className={'swatch' + (fx.keyColor === col ? ' sel' : '')} style={{ background: col, width: 22 }} onClick={() => set({ keyColor: col })} />)}
      <input type="color" value={fx.keyColor} onChange={(e) => set({ keyColor: e.target.value }, 'keycol')} />
      {hasDropper && <button className="btn small icon" data-tip={L('Pick from screen', 'স্ক্রিন থেকে রং নিন')} onClick={async () => { try { const r = await new (window as any).EyeDropper().open(); set({ keyColor: r.sRGBHex }); } catch { /* cancelled */ } }}><Icon n="target" s={14} /></button>}
    </div>
    <Slider label={L('Tolerance', 'টলারেন্স')} value={fx.tolerance ?? 0.32} min={0.05} max={0.8} step={0.01} fmt={pct} onChange={(v) => set({ tolerance: v }, 'tol')} />
    <Slider label={L('Edge softness', 'কিনারা নরম')} value={fx.softness ?? 0.12} min={0.01} max={0.5} step={0.01} fmt={pct} onChange={(v) => set({ softness: v }, 'soft')} />
    <Slider label={L('Spill removal', 'সবুজ আভা সরানো')} value={fx.spill ?? 0.5} min={0} max={1} step={0.05} fmt={pct} onChange={(v) => set({ spill: v }, 'spill')} />
    <div className="lbl">{L('Behind you', 'পেছনে')}</div>
    <Seg value={fx.chromaBg ?? 'transparent'} options={[['transparent', L('See-through', 'স্বচ্ছ')], ['color', L('Colour', 'রং')], ['blur', L('Blur', 'ঝাপসা')]]} onChange={(v) => set({ chromaBg: v })} />
    {fx.chromaBg === 'color' && <Row label={L('Colour', 'রং')}><input type="color" value={fx.color} onChange={(e) => set({ color: e.target.value }, 'chcol')} /></Row>}
    <div className="muted" style={{ fontSize: 11.5 }}>{L('See-through + "Camera only" layout puts you over the screen recording.', '"স্বচ্ছ" + "শুধু ক্যামেরা" লেআউটে আপনি স্ক্রিন রেকর্ডিংয়ের উপর দাঁড়াবেন।')}</div>
  </>;
}

// ============ 9 + 12b: kinetic captions, Google Fonts ============
export const KINETIC: Array<[KineticStyle, string, string]> = [['none', 'Classic', 'সাধারণ'], ['pop', 'Pop', 'পপ'], ['bounce', 'Bounce', 'বাউন্স'], ['karaoke', 'Karaoke', 'কারাওকে'], ['tiktok', 'Big words', 'বড় শব্দ']];
export function KineticSection(c: PanelCtx) {
  const L = useL();
  const { edit, onChange } = c;
  const st = edit.captionStyle!;
  return <>
    <Section icon="captions" title={L('Animated words', 'অ্যানিমেটেড শব্দ')} />
    <div className="kgrid">{KINETIC.map(([k, en, bn]) => (
      <button key={k} className={'kcard' + ((st.kinetic ?? 'none') === k ? ' on' : '')} onClick={() => onChange({ ...edit, captionStyle: { ...st, kinetic: k, show: true } })}>
        <span className={'kprev ' + k}>{k === 'tiktok' ? <b>BIG</b> : <><i>Aa</i> <i className="hl">বাংলা</i></>}</span>{L(en, bn)}
      </button>
    ))}</div>
  </>;
}

export function FontPicker({ value, onPick }: { value: string; onPick: (family: string) => void }) {
  const L = useL();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState('');
  const [bangla, setBangla] = useState(false);
  const [list, setList] = useState<Array<{ family: string; category: string; subsets: string[] }>>([]);
  const [installed, setInstalled] = useState<Array<{ family: string }>>([]);
  const [busy, setBusy] = useState<string | null>(null);
  const [err, setErr] = useState('');
  useEffect(() => { api.fontsInstalled().then(setInstalled).catch(() => {}); }, []);
  useEffect(() => {
    if (!open) return;
    const id = setTimeout(() => { api.fontsSearch(q, bangla ? 'bengali' : undefined).then((r: any) => { setList(r); setErr(''); }).catch((e: any) => setErr(String(e?.message || e))); }, 250);
    return () => clearTimeout(id);
  }, [q, bangla, open]);
  const have = new Set(installed.map((f) => f.family));
  return <div className="col" style={{ gap: 6 }}>
    <div className="row">
      <input className="grow" value={value} list="fontlist13" onChange={(e) => onPick(e.target.value)} />
      <button className={'btn small' + (open ? ' primary' : '')} onClick={() => setOpen(!open)}><Icon n="globe" s={14} />Google Fonts</button>
    </div>
    <datalist id="fontlist13">{[...installed.map((f) => f.family), 'Segoe UI', 'Noto Sans Bengali', 'Inter', 'Nirmala UI', 'Arial', 'Bahnschrift', 'Georgia', 'Impact'].map((f) => <option key={f} value={f} />)}</datalist>
    {open && <div className="fontpick">
      <div className="row"><input className="grow" placeholder={L('Search fonts…', 'ফন্ট খুঁজুন…')} value={q} onChange={(e) => setQ(e.target.value)} onKeyDown={(e) => e.stopPropagation()} /><button className={'btn small' + (bangla ? ' primary' : '')} onClick={() => setBangla(!bangla)}>বাংলা</button></div>
      {err && <div className="note" style={{ color: 'var(--danger)' }}>{err}</div>}
      <div className="fontlist">{list.map((f) => (
        <div key={f.family} className="frow">
          <span className="grow"><b>{f.family}</b><small>{f.category}{f.subsets.includes('bengali') ? ' · বাংলা' : ''}</small></span>
          {have.has(f.family)
            ? <button className="btn small" onClick={() => onPick(f.family)}><Icon n="check" s={12} />{L('Use', 'ব্যবহার')}</button>
            : <button className="btn small" disabled={!!busy} onClick={async () => {
              setBusy(f.family);
              try { const r = await api.fontsDownload(f.family); await loadInstalledFonts([r]); setInstalled(await api.fontsInstalled()); onPick(f.family); }
              catch (e: any) { setErr(String(e?.message || e)); } finally { setBusy(null); }
            }}>{busy === f.family ? '…' : <><Icon n="download" s={12} />{L('Get', 'নিন')}</>}</button>}
        </div>
      ))}</div>
      <div className="muted" style={{ fontSize: 11 }}>{L('Downloaded once to this PC; works offline after.', 'একবার এই পিসিতে ডাউনলোড হয়; পরে অফলাইনেও চলে।')}</div>
    </div>}
  </div>;
}
/** Register downloaded font files with the document so canvas text can use them (preview + export). */
export async function loadInstalledFonts(list?: Array<{ family: string; files: Array<{ weight: number; path: string }> }>) {
  const fonts = list ?? await api.fontsInstalled().catch(() => []);
  const { mediaUrl } = await import('../api');
  for (const f of fonts) for (const file of f.files) {
    try { const ff = new FontFace(f.family, `url("${mediaUrl(file.path)}")`, { weight: String(file.weight) }); await ff.load(); (document.fonts as any).add(ff); } catch (e) { console.warn('font load failed', f.family, e); }
  }
  return fonts.length;
}

// ============ 3: AI dubbing ============
export function DubSection(c: PanelCtx) {
  const L = useL();
  const { edit } = c;
  const langs: Array<[string, string, string]> = [['English', 'en', 'English'], ['Bangla', 'bn', 'বাংলা'], ['Hindi', 'hi', 'हिन्दी'], ['Arabic', 'ar', 'العربية'], ['Spanish', 'es', 'Español'], ['French', 'fr', 'Français'], ['German', 'de', 'Deutsch'], ['Japanese', 'ja', '日本語']];
  const [lang, setLang] = useState('en');
  const [voices, setVoices] = useState<Array<{ id: string; name: string; language?: string }>>([]);
  const [voice, setVoice] = useState(c.settings?.cartesia.voiceId ?? '');
  const [mute, setMute] = useState(true);
  const [already, setAlready] = useState(false);
  const [busy, setBusy] = useState<{ label: string; p: number } | null>(null);
  const hasAi = !!c.settings?.secretsSet?.openai, hasTts = !!c.settings?.secretsSet?.cartesia;
  const dubs = (edit.voiceovers ?? []).filter((v) => v.dub);
  const dubLangs = [...new Set(dubs.map((d) => d.dub!))];
  return <>
    <Section icon="speech" title={L('AI dubbing', 'AI ডাবিং')} />
    {(!hasTts || (!hasAi && !already)) && <div className="note">{L('Needs your Cartesia key (voice) and an AI key (translation) in Settings → API keys.', 'Settings → API keys-এ আপনার Cartesia কী (ভয়েস) ও AI কী (অনুবাদ) লাগবে।')}</div>}
    <div className="kv"><span className="lbl">{L('Language', 'ভাষা')}</span>
      <select value={lang} onChange={(e) => setLang(e.target.value)}>{langs.map(([, code, label]) => <option key={code} value={code}>{label}</option>)}</select></div>
    <div className="row">
      <select className="grow" value={voice} onChange={(e) => setVoice(e.target.value)}>
        <option value="">{voices.length ? L('Voice', 'ভয়েস') : (c.settings?.cartesia.voiceId ? L('Default voice from Settings', 'Settings-এর ডিফল্ট ভয়েস') : '—')}</option>
        {voices.filter((v) => !v.language || v.language === lang || voices.length < 8).map((v) => <option key={v.id} value={v.id}>{v.name}{v.language ? ` (${v.language})` : ''}</option>)}
      </select>
      <button className="btn small" disabled={!hasTts} onClick={async () => { try { setVoices(await api.ttsVoices()); } catch (e: any) { c.toast(String(e?.message || e)); } }}>{L('Load voices', 'ভয়েস আনুন')}</button>
    </div>
    <Row label={L('Captions are already in this language', 'ক্যাপশন আগেই এই ভাষায়')}><Switch on={already} onChange={setAlready} /></Row>
    <Row label={L('Mute original voice', 'আসল কণ্ঠ মিউট')}><Switch on={mute} onChange={setMute} /></Row>
    {busy ? <Busy {...busy} /> : <button className="btn primary" disabled={!hasTts || (!hasAi && !already) || !(edit.captions?.length) || !(voice || c.settings?.cartesia.voiceId)} onClick={async () => {
      const name = langs.find((l) => l[1] === lang)![0];
      try {
        setBusy({ label: L('Starting', 'শুরু হচ্ছে'), p: 0 });
        const r = await generateDub(c.projectDir, edit, { language: name, langCode: lang, voiceId: voice, muteOriginal: mute, alreadyTranslated: already }, (label, p) => setBusy({ label, p }));
        c.onChange(r.edit);
        c.toast(L(`Dub track: ${r.lines} lines${r.squeezed ? ` (${r.squeezed} sped up to fit)` : ''}`, `ডাব ট্র্যাক: ${r.lines} লাইন`));
      } catch (e: any) { c.toast(String(e?.message || e)); } finally { setBusy(null); }
    }}><Icon n="sparkles" s={14} />{L('Generate dub track', 'ডাব ট্র্যাক তৈরি')}</button>}
    {dubLangs.map((d) => <div key={d} className="row"><span className="chip ind grow">{L('Dub', 'ডাব')} · {d} · {dubs.filter((x) => x.dub === d).length} {L('lines', 'লাইন')}</span>
      <button className="btn small ghost" onClick={() => c.onChange({ ...edit, voiceovers: (edit.voiceovers ?? []).filter((v) => v.dub !== d), audio: { ...edit.audio, micMuted: false, systemMuted: false } })}><Icon n="trash" s={12} /></button></div>)}
  </>;
}

// ============ 6 / 7 / 8 / 11 / 12 / 18: effects tab ============
export const DEVICES: Array<[DeviceFrame, string, string]> = [['none', 'None', 'নেই'], ['laptop', 'Laptop', 'ল্যাপটপ'], ['browser', 'Browser', 'ব্রাউজার'], ['phone', 'Phone', 'ফোন'], ['phoneNotch', 'Phone (notch)', 'ফোন (নচ)'], ['tablet', 'Tablet', 'ট্যাবলেট']];
export function EffectsPanel(c: PanelCtx & { screenPath: string }) {
  const L = useL();
  const { edit, onChange } = c;
  const fx = edit.effects ?? defaultEffects();
  const setFx = (p: Partial<typeof fx>, key = 'fx') => onChange({ ...edit, effects: { ...fx, ...p } }, key);
  const keysRecorded = c.telemetry?.keyEvents?.length ?? 0;
  const addSpot = () => {
    const at = Math.round(c.curSrc());
    const r: SpotlightRegion = { id: newId('spot'), start: at, end: Math.min(c.durationMs, at + 3000), radius: 0.16, dim: 0.62, softness: 0.45 };
    onChange({ ...edit, spotlights: [...(edit.spotlights ?? []), r] }); (c.select ?? c.setSel)({ type: 'spot', id: r.id });
  };
  const addCursorRange = () => {
    const at = Math.round(c.curSrc());
    const r: CursorRange = { id: newId('cur'), start: at, end: Math.min(c.durationMs, at + 2000), straighten: 0, smooth: 0 };
    onChange({ ...edit, cursorRanges: [...(edit.cursorRanges ?? []), r] }); (c.select ?? c.setSel)({ type: 'crange', id: r.id });
  };
  return <>
    <Section icon="target" title={L('Spotlight', 'স্পটলাইট')} />
    <div className="row"><button className="btn small" onClick={addSpot}><Icon n="plus" s={14} />{L('Add spotlight at playhead', 'প্লেহেডে স্পটলাইট')}</button><span className="muted" style={{ fontSize: 11.5 }}>{(edit.spotlights ?? []).length} {L('on timeline', 'টাইমলাইনে')}</span></div>

    <Section icon="pointer" title={L('Cursor path', 'কার্সরের পথ')} />
    <div className="row"><button className="btn small" disabled={!c.telemetry?.cursorMapped} onClick={addCursorRange}><Icon n="plus" s={14} />{L('Edit cursor here', 'এখানে কার্সর এডিট')}</button><span className="muted" style={{ fontSize: 11.5 }}>{L('smooth · straighten · hide · style', 'মসৃণ · সোজা · লুকান · স্টাইল')}</span></div>

    <Section icon="layers" title={L('3D tilt', '৩ডি টিল্ট')} right={<Switch on={fx.tilt.enabled} onChange={(v) => setFx({ tilt: { ...fx.tilt, enabled: v } })} />} />
    {fx.tilt.enabled && <Slider label={L('Strength', 'শক্তি')} value={fx.tilt.strength} min={0.1} max={1} step={0.05} fmt={pct} onChange={(v) => setFx({ tilt: { ...fx.tilt, strength: v } }, 'tilt')} />}
    <div className="muted" style={{ fontSize: 11.5, marginTop: -6 }}>{L('Leans the frame toward each zoom, in preview and export.', 'প্রতিটি জুমে ফ্রেম হালকা ঝুঁকে যায় — প্রিভিউ ও এক্সপোর্টে।')}</div>

    <Section icon="monitor" title={L('Device frame', 'ডিভাইস ফ্রেম')} />
    <div className="devgrid">{DEVICES.map(([d, en, bn]) => <button key={d} className={'dcard' + (fx.device === d ? ' on' : '')} onClick={() => setFx({ device: d })}><DeviceGlyph d={d} />{L(en, bn)}</button>)}</div>
    {fx.device !== 'none' && <Seg value={fx.deviceColor} options={[['dark', L('Dark', 'গাঢ়')], ['light', L('Light', 'হালকা')]]} onChange={(v) => setFx({ deviceColor: v })} />}
    {fx.device === 'browser' && <div className="kv"><span className="lbl">{L('Address', 'ঠিকানা')}</span><input value={fx.browserUrl ?? ''} onChange={(e) => setFx({ browserUrl: e.target.value }, 'url')} onKeyDown={(e) => e.stopPropagation()} /></div>}

    <Section icon="keyboard" title={L('Keystrokes', 'কীস্ট্রোক')} right={<Switch on={fx.keys.show} onChange={(v) => setFx({ keys: { ...fx.keys, show: v } })} />} />
    {!keysRecorded && <div className="note">{L('This recording has no key names. Turn on Settings → Recording → "Record key names" before recording to show pressed keys.', 'এই রেকর্ডিংয়ে কী-এর নাম নেই। চাপা কী দেখাতে রেকর্ডের আগে Settings → Recording → "Record key names" চালু করুন।')}</div>}
    {fx.keys.show && <>
      <Seg value={fx.keys.style} options={[['dark', L('Dark', 'গাঢ়')], ['light', L('Light', 'হালকা')], ['accent', L('Accent', 'অ্যাকসেন্ট')]]} onChange={(v) => setFx({ keys: { ...fx.keys, style: v } })} />
      <Seg value={fx.keys.position} options={[['bottom', L('Bottom', 'নিচে')], ['top', L('Top', 'উপরে')], ['bottomLeft', '↙'], ['bottomRight', '↘']]} onChange={(v) => setFx({ keys: { ...fx.keys, position: v } })} />
      <Slider label={L('Size', 'আকার')} value={fx.keys.size} min={0.6} max={2} step={0.05} fmt={(v) => `${v.toFixed(2)}×`} onChange={(v) => setFx({ keys: { ...fx.keys, size: v } }, 'ksize')} />
      <Row label={L('Only shortcuts (hide typing)', 'শুধু শর্টকাট (টাইপিং লুকান)')}><Switch on={fx.keys.onlyShortcuts} onChange={(v) => setFx({ keys: { ...fx.keys, onlyShortcuts: v } })} /></Row>
    </>}

    <RedactionSection {...c} />
  </>;
}
function DeviceGlyph({ d }: { d: DeviceFrame }) {
  return <svg viewBox="0 0 48 32" className="dglyph">
    {d === 'none' && <rect x="8" y="6" width="32" height="20" rx="3" className="sc" />}
    {d === 'laptop' && <><rect x="9" y="4" width="30" height="20" rx="2" className="fr" /><rect x="11" y="6" width="26" height="16" rx="1" className="sc" /><path d="M5 26h38l-3 3H8z" className="fr" /></>}
    {d === 'browser' && <><rect x="5" y="5" width="38" height="23" rx="3" className="fr" /><rect x="7" y="11" width="34" height="15" rx="1" className="sc" /><rect x="13" y="7" width="22" height="2.5" rx="1.2" className="sc" /></>}
    {(d === 'phone' || d === 'phoneNotch') && <><rect x="16" y="2" width="16" height="28" rx="4" className="fr" /><rect x="18" y="4" width="12" height="24" rx="2.5" className="sc" />{d === 'phone' ? <circle cx="24" cy="6" r="1" className="fr" /> : <rect x="21" y="4.6" width="6" height="1.8" rx="0.9" className="fr" />}</>}
    {d === 'tablet' && <><rect x="10" y="3" width="28" height="26" rx="3" className="fr" /><rect x="12.5" y="5.5" width="23" height="21" rx="1.5" className="sc" /></>}
  </svg>;
}

function RedactionSection(c: PanelCtx & { screenPath: string }) {
  const L = useL();
  const { edit, onChange } = c;
  const [busy, setBusy] = useState<{ label: string; p: number } | null>(null);
  const [found, setFound] = useState<Array<RedactTrack & { on: boolean; id: string }> | null>(null);
  const sig = useRef({ cancelled: false });
  const accepted = edit.annotations.filter((a) => a.id.startsWith('red_')).length;
  const KIND: Record<string, string> = { email: L('Email', 'ইমেইল'), phone: L('Phone', 'ফোন'), card: L('Card', 'কার্ড'), password: L('Password', 'পাসওয়ার্ড'), otp: L('Code', 'কোড') };
  return <>
    <Section icon="shield" title={L('Auto redaction', 'অটো রিড্যাকশন')} right={accepted ? <span className="chip sm ok">{accepted} {L('blurred', 'ঝাপসা')}</span> : null} />
    <div className="muted" style={{ fontSize: 11.5 }}>{L('Finds emails, phone numbers, card numbers and password fields on screen (English + বাংলা OCR, offline) and proposes blurs that follow them.', 'স্ক্রিনে ইমেইল, ফোন নম্বর, কার্ড নম্বর ও পাসওয়ার্ড ঘর খুঁজে (ইংরেজি + বাংলা OCR, অফলাইন) চলমান ঝাপসা প্রস্তাব করে।')}</div>
    {busy ? <><Busy {...busy} /><button className="btn small" onClick={() => { sig.current.cancelled = true; }}>{L('Stop', 'থামুন')}</button></> : <button className="btn small" onClick={async () => {
      sig.current = { cancelled: false };
      try {
        setBusy({ label: L('Starting', 'শুরু'), p: 0 });
        const tracks = await scanRedactions(c.screenPath, edit, c.durationMs, (p, label) => setBusy({ label, p }), sig.current);
        setFound(tracks.map((t) => ({ ...t, on: true, id: newId('red') })));
        if (!tracks.length) c.toast(L('Nothing sensitive found', 'সংবেদনশীল কিছু পাওয়া যায়নি'));
      } catch (e: any) { c.toast(String(e?.message || e)); } finally { setBusy(null); }
    }}><Icon n="search" s={14} />{L('Scan for private info', 'গোপন তথ্য খুঁজুন')}</button>}
    {found && found.length > 0 && <div className="redlist">
      {found.map((f, i) => (
        <label key={f.id} className="redrow">
          <input type="checkbox" checked={f.on} onChange={(e) => setFound(found.map((x, j) => (j === i ? { ...x, on: e.target.checked } : x)))} />
          <span className="chip sm org">{KIND[f.kind] ?? f.kind}</span>
          <span className="grow mono">{f.kind === 'password' ? '••••••' : f.text.slice(0, 26)}</span>
          <span className="t" onClick={(e) => { e.preventDefault(); c.seekSrc?.(f.start + 200); }}>{fmtTime(f.start)}</span>
        </label>
      ))}
      <div className="row"><button className="btn primary small" onClick={() => {
        const anns = found.filter((f) => f.on).map((f) => {
          const b0 = trackBoxAt(f.boxes, f.start)!;
          return { id: 'red_' + f.id, kind: 'blur' as const, start: f.start, end: f.end, x: b0.x, y: b0.y, w: b0.w, h: b0.h, color: '#000', blurMode: 'pixelate' as const, strength: 0.75, track: f.boxes.length > 1 ? f.boxes : undefined };
        });
        onChange({ ...edit, annotations: [...edit.annotations.filter((a) => !a.id.startsWith('red_' )), ...anns], redactions: found.map((f) => ({ id: f.id, kind: f.kind, text: f.kind === 'password' ? '' : f.text, start: f.start, end: f.end, ...trackBoxAt(f.boxes, f.start)!, accepted: f.on, track: f.boxes })) });
        setFound(null); c.toast(L(`${anns.length} blurs added`, `${anns.length}টি ঝাপসা যোগ হলো`));
      }}><Icon n="check" s={14} />{L('Blur selected', 'সিলেক্টেড ঝাপসা করুন')} ({found.filter((f) => f.on).length})</button><button className="btn small ghost" onClick={() => setFound(null)}>{L('Cancel', 'বাতিল')}</button></div>
    </div>}
  </>;
}

// ============ 10: template library ============
export function TemplatesPanel(c: PanelCtx) {
  const L = useL();
  const [cat, setCat] = useState<'lower' | 'callout' | 'title' | 'trans'>('lower');
  const { edit, onChange } = c;
  const add = (def: TemplateDef) => {
    const it = makeTemplateItem(def, c.curSrc(), c.durationMs);
    onChange({ ...edit, templates: [...(edit.templates ?? []), it] }); (c.select ?? c.setSel)({ type: 'tpl', id: it.id });
  };
  const addTransition = (kind: TransitionKind) => {
    const starts = segmentOutStarts(edit.segments);
    const out = c.mainOut();
    // the next cut after the playhead (or the nearest one)
    let idx = edit.segments.findIndex((_, i) => i > 0 && starts[i] >= out - 1);
    if (idx < 0) idx = edit.segments.length - 1;
    if (idx <= 0) { c.toast(L('Split the clip first (S) — transitions go on cuts between clips.', 'আগে ক্লিপ ভাগ করুন (S) — ট্রানজিশন বসে দুই ক্লিপের মাঝে।')); return; }
    const seg = edit.segments[idx];
    const tr: Transition = { id: newId('tr'), segId: seg.id, kind, ms: 600 };
    onChange({ ...edit, transitions: [...(edit.transitions ?? []).filter((x) => x.segId !== seg.id), tr] }); (c.select ?? c.setSel)({ type: 'transition', id: tr.id });
  };
  const cats: Array<[typeof cat, string]> = [['lower', L('Lower thirds', 'লোয়ার থার্ড')], ['callout', L('Callouts', 'কলআউট')], ['title', L('Titles', 'টাইটেল')], ['trans', L('Transitions', 'ট্রানজিশন')]];
  return <>
    <Seg value={cat} options={cats.map(([k, l]) => [k, l])} onChange={setCat} />
    <div className="muted" style={{ fontSize: 11.5 }}>{cat === 'trans' ? L('Click to put it on the next cut, or drag onto a cut in the Clip track.', 'ক্লিক করলে পরের কাটে বসবে, অথবা ক্লিপ ট্র্যাকের কাটে টেনে দিন।') : L('Click to add at the playhead, or drag onto the timeline. Text and colours are editable.', 'ক্লিকে প্লেহেডে যোগ হবে, বা টাইমলাইনে টেনে দিন। লেখা ও রং বদলানো যায়।')}</div>
    {cat !== 'trans' ? <div className="tplgrid">{TEMPLATES.filter((t) => t.kind === cat).map((def) => (
      <button key={def.id} className="tplcard" draggable onDragStart={(e) => { e.dataTransfer.setData('application/x-cliqzen-tpl', def.id); e.dataTransfer.effectAllowed = 'copy'; }} onClick={() => add(def)}>
        <TplThumb def={def} /><span>{L(def.name, def.bn)}</span>
      </button>
    ))}</div> : <div className="tplgrid">{TRANSITIONS.map((tr) => (
      <button key={tr.id} className="tplcard" draggable onDragStart={(e) => { e.dataTransfer.setData('application/x-cliqzen-tr', tr.id); e.dataTransfer.effectAllowed = 'copy'; }} onClick={() => addTransition(tr.id)}>
        <TransThumb kind={tr.id} /><span>{L(tr.name, tr.bn)}</span>
      </button>
    ))}</div>}
  </>;
}
function TplThumb({ def }: { def: TemplateDef }) {
  const ref = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    const cv = ref.current; if (!cv) return;
    const W = 320, H = 180; cv.width = W; cv.height = H;
    const ctx = cv.getContext('2d')!;
    const g = ctx.createLinearGradient(0, 0, W, H); g.addColorStop(0, '#5b4cf0'); g.addColorStop(1, '#ff9a2e');
    ctx.fillStyle = g; ctx.fillRect(0, 0, W, H);
    ctx.fillStyle = 'rgba(255,255,255,0.85)'; ctx.fillRect(W * 0.08, H * 0.1, W * 0.84, H * 0.62);
    const it = makeTemplateItem(def, 0, 99999);
    const item: TemplateItem = def.kind === 'callout' ? { ...it, x: def.id === 'co-ring' || def.id === 'co-new' ? 0.3 : 0.1, y: 0.42 } : def.kind === 'lower' ? { ...it, x: 0.05, y: 0.72 } : it;
    ctx.save(); drawTemplate(ctx, item, { kin: 1, kout: 1, k: 1, life: 0.5 }, W, H, def.kind === 'title' ? 0.3 : 0.5); ctx.restore();
  }, [def]);
  return <canvas ref={ref} className="thumb" />;
}
function TransThumb({ kind }: { kind: TransitionKind }) {
  return <svg viewBox="0 0 80 45" className="thumb tr">
    <defs><linearGradient id={'tg' + kind} x1="0" x2="1"><stop offset="0" stopColor="#5b4cf0" /><stop offset="1" stopColor="#ff9a2e" /></linearGradient></defs>
    <rect x="0" y="0" width="80" height="45" fill="var(--sunk)" />
    {kind === 'fade' || kind === 'dipWhite' ? <><rect x="4" y="8" width="30" height="29" rx="3" fill={`url(#tg${kind})`} /><rect x="46" y="8" width="30" height="29" rx="3" fill={kind === 'fade' ? '#1c1a3d' : '#fff'} stroke="var(--line2)" /><path d="M36 22h8" stroke="var(--tx3)" strokeWidth="2" /></>
      : kind.startsWith('slide') ? <><rect x="6" y="8" width="44" height="29" rx="3" fill={`url(#tg${kind})`} opacity=".55" /><rect x="30" y="8" width="44" height="29" rx="3" fill={`url(#tg${kind})`} /><path d={kind === 'slideLeft' ? 'M26 22h-12m4-4-4 4 4 4' : kind === 'slideRight' ? 'M14 22h12m-4-4 4 4-4 4' : 'M20 30V16m-4 4 4-4 4 4'} stroke="#fff" strokeWidth="2" fill="none" /></>
        : kind === 'zoomIn' || kind === 'zoomOut' ? <><rect x="14" y="6" width="52" height="33" rx="3" fill={`url(#tg${kind})`} opacity=".4" /><rect x="28" y="14" width="24" height="17" rx="2" fill={`url(#tg${kind})`} /></>
          : kind === 'blur' ? <><rect x="10" y="8" width="60" height="29" rx="3" fill={`url(#tg${kind})`} opacity=".8" style={{ filter: 'blur(2px)' }} /></>
            : kind === 'wipe' ? <><rect x="10" y="8" width="60" height="29" rx="3" fill="#1c1a3d" /><rect x="10" y="8" width="34" height="29" rx="3" fill={`url(#tg${kind})`} /><path d="M44 6v33" stroke="#fff" strokeWidth="2" /></>
              : <><g transform="rotate(-14 40 22)"><rect x="18" y="9" width="44" height="27" rx="3" fill={`url(#tg${kind})`} /></g></>}
  </svg>;
}

// ============ selection panels ============
const SelHead = ({ icon, title, time, bg, fg }: { icon: string; title: string; time: string; bg: string; fg: string }) => (
  <div className="row" style={{ gap: 10 }}><span className="ico28" style={{ background: bg, color: fg }}><Icon n={icon} s={14} /></span><span className="lbl grow" style={{ fontSize: 13.5 }}>{title}</span><span className="chip mono" style={{ fontFamily: 'var(--mono)', fontSize: 11 }}>{time}</span></div>
);
function TimeSliders<T extends { start: number; end: number }>({ item, durationMs, onChange }: { item: T; durationMs: number; onChange: (p: Partial<T>) => void }) {
  const L = useL();
  return <>
    <Slider label={L('Start', 'শুরু')} value={item.start / 1000} min={0} max={durationMs / 1000} step={0.05} fmt={(v) => `${v.toFixed(2)}s`} onChange={(v) => onChange({ start: Math.min(v * 1000, item.end - 200) } as Partial<T>)} />
    <Slider label={L('Duration', 'সময়কাল')} value={(item.end - item.start) / 1000} min={0.3} max={Math.max(1, (durationMs - item.start) / 1000)} step={0.1} fmt={(v) => `${v.toFixed(1)}s`} onChange={(v) => onChange({ end: Math.min(durationMs, item.start + v * 1000) } as Partial<T>)} />
  </>;
}

export function SpotPanel(c: PanelCtx & { id: string }) {
  const L = useL();
  const { edit, onChange } = c;
  const r = edit.spotlights?.find((x) => x.id === c.id); if (!r) return null;
  const upd = (p: Partial<SpotlightRegion>) => onChange({ ...edit, spotlights: edit.spotlights!.map((x) => (x.id === r.id ? { ...x, ...p } : x)) }, 'spot-' + r.id);
  return <>
    <SelHead icon="target" title={L('Spotlight', 'স্পটলাইট')} time={`${fmtTime(r.start, true)} → ${fmtTime(r.end, true)}`} bg="var(--t-fx)" fg="var(--t-fx-tx)" />
    <Slider label={L('Radius', 'ব্যাসার্ধ')} value={r.radius} min={0.05} max={0.5} step={0.01} fmt={pct} onChange={(v) => upd({ radius: v })} />
    <Slider label={L('Dim', 'অন্ধকার')} value={r.dim} min={0.1} max={0.92} step={0.02} fmt={pct} onChange={(v) => upd({ dim: v })} />
    <Slider label={L('Softness', 'নরম কিনারা')} value={r.softness} min={0.05} max={1} step={0.05} fmt={pct} onChange={(v) => upd({ softness: v })} />
    <TimeSliders item={r} durationMs={c.durationMs} onChange={upd} />
    <div className="muted" style={{ fontSize: 11.5 }}>{L('The circle follows the cursor (centre of the frame when there is no cursor data).', 'বৃত্তটি কার্সরকে অনুসরণ করে (কার্সর ডেটা না থাকলে ফ্রেমের মাঝখানে)।')}</div>
    <button className="btn danger" onClick={() => { onChange({ ...edit, spotlights: edit.spotlights!.filter((x) => x.id !== r.id) }); c.setSel(null); }}><Icon n="trash" s={14} />{L('Delete', 'মুছুন')}</button>
  </>;
}

export function CursorRangePanel(c: PanelCtx & { id: string }) {
  const L = useL();
  const { edit, onChange } = c;
  const r = edit.cursorRanges?.find((x) => x.id === c.id); if (!r) return null;
  const upd = (p: Partial<CursorRange>) => onChange({ ...edit, cursorRanges: edit.cursorRanges!.map((x) => (x.id === r.id ? { ...x, ...p } : x)) }, 'cr-' + r.id);
  const styles: Array<[CursorStyle | '', ReactNode]> = [['', L('Same', 'একই')], ['arrow', <Icon n="pointer" s={14} style={{ fill: 'currentColor' }} />], ['arrowLight', <Icon n="pointer" s={14} />], ['pointer', <Icon n="target" s={14} />], ['dot', <span style={{ width: 9, height: 9, borderRadius: 5, background: 'currentColor', display: 'block' }} />], ['ring', <span style={{ width: 12, height: 12, borderRadius: 6, border: '2px solid currentColor', display: 'block' }} />]];
  return <>
    <SelHead icon="pointer" title={L('Cursor edit', 'কার্সর এডিট')} time={`${fmtTime(r.start, true)} → ${fmtTime(r.end, true)}`} bg="var(--t-fx)" fg="var(--t-fx-tx)" />
    <Row label={L('Hide cursor', 'কার্সর লুকান')}><Switch on={!!r.hide} onChange={(v) => upd({ hide: v })} /></Row>
    {!r.hide && <>
      <Slider label={L('Straighten', 'সোজা করুন')} value={r.straighten ?? 0} min={0} max={1} step={0.05} fmt={pct} onChange={(v) => upd({ straighten: v })} />
      <Slider label={L('Extra smoothing', 'বাড়তি মসৃণতা')} value={r.smooth ?? 0} min={0} max={1} step={0.05} fmt={pct} onChange={(v) => upd({ smooth: v })} />
      <div className="lbl">{L('Cursor style here', 'এখানে কার্সর স্টাইল')}</div>
      <Seg value={(r.style ?? '') as CursorStyle | ''} options={styles} onChange={(v) => upd({ style: v || undefined })} />
      <select value={r.style ?? ''} onChange={(e) => upd({ style: e.target.value || undefined })}>
        <option value="">{L('Same as the project', 'প্রজেক্টের মতো')}</option>
        {CURSORS.map((cd) => <option key={cd.id} value={cd.id}>{L(cd.name, cd.bn)}</option>)}
      </select>
    </>}
    <TimeSliders item={r} durationMs={c.durationMs} onChange={upd} />
    <div className="muted" style={{ fontSize: 11.5 }}>{L('The path is drawn on the preview: drag its middle handle toward the dashed line to straighten it.', 'প্রিভিউতে পথটি দেখা যায়: মাঝের হ্যান্ডেল ড্যাশ লাইনের দিকে টানলে পথ সোজা হয়।')}</div>
    <button className="btn danger" onClick={() => { onChange({ ...edit, cursorRanges: edit.cursorRanges!.filter((x) => x.id !== r.id) }); c.setSel(null); }}><Icon n="trash" s={14} />{L('Delete', 'মুছুন')}</button>
  </>;
}

export function TemplateItemPanel(c: PanelCtx & { id: string }) {
  const L = useL();
  const { edit, onChange } = c;
  const it = edit.templates?.find((x) => x.id === c.id); if (!it) return null;
  const def = templateById(it.templateId);
  const upd = (p: Partial<TemplateItem>, key = 'tpl-' + it.id) => onChange({ ...edit, templates: edit.templates!.map((x) => (x.id === it.id ? { ...x, ...p } : x)) }, key);
  return <>
    <SelHead icon={it.kind === 'title' ? 'type' : it.kind === 'lower' ? 'user' : 'speech'} title={def ? L(def.name, def.bn) : it.templateId} time={`${fmtTime(it.start, true)} → ${fmtTime(it.end, true)}`} bg="var(--t-tpl)" fg="var(--t-tpl-tx)" />
    <input value={it.text} onChange={(e) => upd({ text: e.target.value })} onKeyDown={(e) => e.stopPropagation()} placeholder={L('Text', 'লেখা')} />
    {(it.kind !== 'callout' || it.templateId === 'co-badge') && <input value={it.sub ?? ''} onChange={(e) => upd({ sub: e.target.value })} onKeyDown={(e) => e.stopPropagation()} placeholder={it.templateId === 'co-badge' ? L('Step number', 'ধাপ নম্বর') : L('Subtitle', 'সাবটাইটেল')} />}
    <div className="row"><span className="lbl grow">{L('Colour', 'রং')}</span><input type="color" value={it.color} onChange={(e) => upd({ color: e.target.value }, 'tplc')} /><span className="lbl">{L('Accent', 'অ্যাকসেন্ট')}</span><input type="color" value={it.accent} onChange={(e) => upd({ accent: e.target.value }, 'tpla')} /></div>
    <div className="row" style={{ flexWrap: 'wrap' }}>{[['#1c1a3d', '#ffb020'], ['#5b4bd6', '#ffd24d'], ['#ffffff', '#5b4bd6'], ['#ff8a3d', '#1c1a3d'], ['#14142b', '#3ddc97']].map(([a, b]) => <button key={a + b} className="swatch pair" style={{ background: `linear-gradient(135deg, ${a} 50%, ${b} 50%)` }} onClick={() => upd({ color: a, accent: b })} />)}</div>
    {it.kind !== 'title' && <>
      <Slider label="X" value={it.x} min={0} max={1} step={0.01} fmt={pct} onChange={(v) => upd({ x: v })} />
      <Slider label="Y" value={it.y} min={0} max={1} step={0.01} fmt={pct} onChange={(v) => upd({ y: v })} />
    </>}
    <TimeSliders item={it} durationMs={c.durationMs} onChange={upd} />
    {it.kind !== 'title' && <div className="muted" style={{ fontSize: 11.5 }}>{L('Drag it on the preview to move it.', 'প্রিভিউতে টেনে সরাতে পারেন।')}</div>}
    <button className="btn danger" onClick={() => { onChange({ ...edit, templates: edit.templates!.filter((x) => x.id !== it.id) }); c.setSel(null); }}><Icon n="trash" s={14} />{L('Delete', 'মুছুন')}</button>
  </>;
}

export function CamLayoutPanel(c: PanelCtx & { id: string }) {
  const L = useL();
  const { edit, onChange } = c;
  const b = edit.camLayouts?.find((x) => x.id === c.id); if (!b) return null;
  const upd = (p: Partial<CamLayoutBlock>) => onChange({ ...edit, camLayouts: edit.camLayouts!.map((x) => (x.id === b.id ? { ...x, ...p } : x)) }, 'cl-' + b.id);
  return <>
    <SelHead icon="webcam" title={L('Camera layout', 'ক্যামেরা লেআউট')} time={`${fmtTime(b.start, true)} → ${fmtTime(b.end, true)}`} bg="var(--t-cam)" fg="var(--t-cam-tx)" />
    <div className="layoutgrid">{LAYOUTS.map(([k, ic, en, bn]) => <button key={k} className={'lcard' + (b.layout === k ? ' on' : '')} onClick={() => upd({ layout: k })}><LayoutGlyph k={k} /><span><Icon n={ic} s={12} />{L(en, bn)}</span></button>)}</div>
    {b.layout === 'side' && <Seg value={b.side ?? 'right'} options={[['left', L('Camera left', 'ক্যামেরা বামে')], ['right', L('Camera right', 'ক্যামেরা ডানে')]]} onChange={(v) => upd({ side: v })} />}
    <TimeSliders item={b} durationMs={c.durationMs} onChange={upd} />
    <button className="btn danger" onClick={() => { onChange({ ...edit, camLayouts: edit.camLayouts!.filter((x) => x.id !== b.id) }); c.setSel(null); }}><Icon n="trash" s={14} />{L('Delete', 'মুছুন')}</button>
  </>;
}

export function TransitionPanel(c: PanelCtx & { id: string }) {
  const L = useL();
  const { edit, onChange } = c;
  const tr = edit.transitions?.find((x) => x.id === c.id); if (!tr) return null;
  const upd = (p: Partial<Transition>) => onChange({ ...edit, transitions: edit.transitions!.map((x) => (x.id === tr.id ? { ...x, ...p } : x)) }, 'tr-' + tr.id);
  const i = edit.segments.findIndex((s) => s.id === tr.segId);
  const at = i >= 0 ? segmentOutStarts(edit.segments)[i] : 0;
  return <>
    <SelHead icon="layers" title={L('Transition', 'ট্রানজিশন')} time={'@ ' + fmtTime(at, true)} bg="var(--t-tpl)" fg="var(--t-tpl-tx)" />
    <select value={tr.kind} onChange={(e) => upd({ kind: e.target.value as TransitionKind })}>{TRANSITIONS.map((t) => <option key={t.id} value={t.id}>{L(t.name, t.bn)}</option>)}</select>
    <Slider label={L('Length', 'দৈর্ঘ্য')} value={tr.ms / 1000} min={0.2} max={2} step={0.05} fmt={(v) => `${v.toFixed(2)}s`} onChange={(v) => upd({ ms: v * 1000 })} />
    <button className="btn danger" onClick={() => { onChange({ ...edit, transitions: edit.transitions!.filter((x) => x.id !== tr.id) }); c.setSel(null); }}><Icon n="trash" s={14} />{L('Delete', 'মুছুন')}</button>
  </>;
}
export { outputDuration, srcToOut };
