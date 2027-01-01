// Shared Warm Studio UI pieces: sidebar, keyboard-shortcut formatting, relative time, pinned projects.
import { useEffect, useState } from 'react';
import { Icon } from './icons';
import { useT, type TKey } from './i18n';

export type RecentItem = { path: string; name: string; updatedAt: string; /** v1.4 */ aspect?: string; durationMs?: number };

/** "CommandOrControl+Shift+R" -> "Ctrl Shift R" */
export function fmtAccel(a: string | undefined) {
  if (!a) return '';
  return a.split('+').map((k) => (/^(CommandOrControl|CmdOrCtrl|Control|Ctrl)$/i.test(k) ? 'Ctrl' : /^(Alt|Option)$/i.test(k) ? 'Alt' : k)).join(' ');
}

export function relTime(iso: string, lang: 'en' | 'bn') {
  const d = new Date(iso).getTime();
  if (!Number.isFinite(d)) return '';
  const s = (Date.now() - d) / 1000;
  const rtf = new Intl.RelativeTimeFormat(lang === 'bn' ? 'bn' : 'en', { numeric: 'auto' });
  if (s < 50) return rtf.format(0, 'second');
  if (s < 3600) return rtf.format(-Math.round(s / 60), 'minute');
  if (s < 86400) return rtf.format(-Math.round(s / 3600), 'hour');
  if (s < 86400 * 6) return rtf.format(-Math.round(s / 86400), 'day');
  return new Date(d).toLocaleDateString(lang === 'bn' ? 'bn-BD' : undefined, { month: 'short', day: 'numeric' });
}

/** Template helper: tf('greeting', { name }) */
export function useTf() {
  const t = useT();
  return (k: TKey, vars: Record<string, string> = {}) => t(k).replace(/\{(\w+)\}/g, (_m, v) => vars[v] ?? '');
}

const PIN_KEY = 'cliqzen.pinned';
export function usePinned() {
  const [pinned, setPinned] = useState<string[]>(() => { try { return JSON.parse(localStorage.getItem(PIN_KEY) || '[]'); } catch { return []; } });
  useEffect(() => { try { localStorage.setItem(PIN_KEY, JSON.stringify(pinned)); } catch { /* */ } }, [pinned]);
  const toggle = (p: string) => setPinned((x) => (x.includes(p) ? x.filter((y) => y !== p) : [p, ...x].slice(0, 6)));
  return [pinned, toggle] as const;
}

/** Stable colour for a project (dot in the sidebar, thumbnail backdrop). */
const DOTS = ['#7c6cf2', '#ff9a2e', '#22c3a6', '#f472b6', '#38bdf8', '#a3a635'];
const BACKS = [
  'linear-gradient(135deg,#5b4cf0,#7c3aed 45%,#f59e0b)', 'linear-gradient(135deg,#ffd257,#ff8a1f)', 'linear-gradient(135deg,#a7f3d0,#22d3ee)',
  'linear-gradient(135deg,#fde2e4,#fbcfe8 50%,#fde68a)', 'linear-gradient(135deg,#c4b5fd,#f0abfc)', 'linear-gradient(135deg,#3730a3,#8b5cf6)',
  'linear-gradient(135deg,#0ea5e9,#2563eb)', 'linear-gradient(135deg,#f472b6,#7c3aed)',
];
const hash = (s: string) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) | 0; return Math.abs(h); };
export const projectDot = (p: string) => DOTS[hash(p) % DOTS.length];
export const projectBack = (p: string) => BACKS[hash(p) % BACKS.length];

export type View = 'home' | 'recorder' | 'editor' | 'settings' | 'shot';

export function Sidebar(p: {
  view: View; setView: (v: View) => void; hasProject: boolean; collapsed: boolean;
  recent: RecentItem[]; pinned: string[]; onOpenPath: (path: string) => void;
  toggleKey: string; markKey: string; userName: string; version: string; tip?: { title: string; body: React.ReactNode } | null;
}) {
  const t = useT();
  const items: Array<[View, string, string]> = [['home', 'home', t('home')], ['recorder', 'rec', t('record')], ['editor', 'film', t('editor')], ['shot', 'crop', t('home') === 'হোম' ? 'স্ক্রিনশট' : 'Screenshot']];
  if (p.collapsed) {
    return (
      <nav className="side collapsed">
        {items.map(([v, ic, label]) => (
          <button key={v} className={'it' + (p.view === v ? ' on' : '')} data-tip={label} disabled={v === 'editor' && !p.hasProject} onClick={() => p.setView(v)}><Icon n={ic} s={18} /></button>
        ))}
        <div className="sp" />
        <button className={'it' + (p.view === 'settings' ? ' on' : '')} data-tip={t('settings')} onClick={() => p.setView('settings')}><Icon n="settings" s={18} /></button>
      </nav>
    );
  }
  const pinnedItems = p.pinned.map((x) => p.recent.find((r) => r.path === x)).filter(Boolean) as RecentItem[];
  const list = pinnedItems.length ? pinnedItems : p.recent.slice(0, 3);
  return (
    <nav className="side">
      {items.map(([v, ic, label]) => (
        <button key={v} className={'it' + (p.view === v ? ' on' : '')} disabled={v === 'editor' && !p.hasProject} onClick={() => p.setView(v)}>
          <Icon n={ic} s={18} />{label}{v === 'recorder' && p.toggleKey && <span className="kbd">{p.toggleKey}</span>}
        </button>
      ))}
      <button className={'it' + (p.view === 'settings' ? ' on' : '')} onClick={() => p.setView('settings')}><Icon n="settings" s={18} />{t('settings')}</button>
      {list.length > 0 && <div className="gl">{pinnedItems.length ? t('pinned') : t('recentShort')}</div>}
      {list.map((r) => (
        <button key={r.path} className="rp" title={r.path} onClick={() => p.onOpenPath(r.path)}><i style={{ background: projectDot(r.path) }} /><span>{r.name}</span></button>
      ))}
      <div className="bottom">
        {p.tip && <div className="tipcard"><img src="./logo.png" alt="" /><div><b>{p.tip.title}</b>{p.tip.body}</div></div>}
        <div className="userrow">
          <div className="av">{(p.userName || 'C').slice(0, 1).toUpperCase()}</div>
          <div className="grow"><div className="nm">{p.userName || 'Cliqzen'}</div><div className="sub">{t('localOnly')} · v{p.version}</div></div>
          <button className="btn ghost icon small" data-tip={t('settings')} onClick={() => p.setView('settings')}><Icon n="settings" s={14} /></button>
        </div>
      </div>
    </nav>
  );
}

/** Keep range inputs' filled track (--v) in sync, for every slider in the window. */
export function installRangeFill() {
  const upd = (el: HTMLInputElement) => {
    const min = +el.min || 0, max = el.max === '' ? 100 : +el.max, v = +el.value;
    el.style.setProperty('--v', `${max > min ? ((v - min) / (max - min)) * 100 : 0}%`);
  };
  const all = () => document.querySelectorAll<HTMLInputElement>('input[type=range]').forEach(upd);
  document.addEventListener('input', (e) => { const el = e.target as HTMLInputElement; if (el?.type === 'range') upd(el); }, true);
  let raf = 0;
  new MutationObserver(() => { cancelAnimationFrame(raf); raf = requestAnimationFrame(all); })
    .observe(document.body, { subtree: true, childList: true, attributes: true, attributeFilter: ['value', 'min', 'max'] });
  // controlled React sliders change .value without touching the attribute (undo, presets): re-sync cheaply
  setInterval(() => { if (!document.hidden) all(); }, 250);
  all();
}
