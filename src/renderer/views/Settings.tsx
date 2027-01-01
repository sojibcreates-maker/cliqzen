import { useEffect, useState } from 'react';
import { api, onTask, type AppSettings } from '../api';
import { useT } from '../i18n';
import { Switch } from './Recorder';
import { Icon } from '../icons';
import { useL } from '../L';

function KeyField({ name, label, settings, onSaved, placeholder }: { name: string; label: string; settings: AppSettings; onSaved: (s: AppSettings) => void; placeholder?: string }) {
  const t = useT();
  const [v, setV] = useState('');
  const set = settings.secretsSet?.[name];
  return (
    <div className="kv">
      <span className="lbl">{label}</span>
      <div className="row">
        <input className="grow" type="password" placeholder={set ? '•••••••• ' + t('keyStored') : placeholder ?? t('notSet')} value={v} onChange={(e) => setV(e.target.value)} />
        <button className="btn small" disabled={!v} onClick={async () => { onSaved(await api.setSecret(name, v.trim())); setV(''); }}>{t('save2')}</button>
        {set && <button className="btn small ghost" onClick={async () => onSaved(await api.setSecret(name, ''))}>{t('clear')}</button>}
      </div>
    </div>
  );
}

export function SettingsView({ settings, update, onSettings, version }: { settings: AppSettings; update: (p: Partial<AppSettings>) => Promise<void>; onSettings: (s: AppSettings) => void; version?: string }) {
  const t = useT();
  const L = useL();
  const [hk, setHk] = useState(settings.hotkeys);
  const [hkMsg, setHkMsg] = useState('');
  const [displays, setDisplays] = useState<Array<{ id: string; label: string }>>([]);
  const [wstat, setWstat] = useState<any>(null);
  const [wprog, setWprog] = useState<string>('');
  const [yt, setYt] = useState<{ clientId: boolean; connected: boolean } | null>(null);
  useEffect(() => { api.displays().then(setDisplays); api.whisperStatus().then(setWstat); api.ytStatus().then(setYt); }, []);
  const applyHotkeys = async () => {
    await update({ hotkeys: hk });
    const ok = await api.applyHotkeys();
    setHkMsg(ok.toggle && ok.mark && ok.mistake !== false ? '✓' : '⚠ Some hotkeys could not be registered (already used by another app?)');
  };
  const rec = settings.recording;
  const setRec = (p: Partial<typeof rec>) => update({ recording: { ...rec, ...p } });
  const Head = ({ icon, bg, fg, title, sub }: { icon: string; bg: string; fg: string; title: string; sub: string }) => (
    <div className="bhd"><span className="ico28" style={{ background: bg, color: fg }}><Icon n={icon} s={17} /></span><div><h3>{title}</h3><p>{sub}</p></div></div>
  );
  return (
    <div className="settings">
      <div className="inner">
      <div className="top"><h1>{t('settings')}</h1><p>{t('settingsSub')}</p></div>
      <div className="box">
        <Head icon="sun" bg="var(--orgt)" fg="var(--orgtx)" title={t('appearance')} sub={t('appearanceSub')} />
        <div className="two">
          <div className="field"><label>{t('theme')}</label>
            <div className="themecards">
              <button className={'themecard' + (settings.theme === 'light' ? ' on' : '')} onClick={() => update({ theme: 'light' })}>
                <div className="sw" style={{ background: '#faf6ef', border: '1px solid #ece4d6' }}><i style={{ width: 18, background: '#f3ede3' }} /><i style={{ flex: 1, background: '#fff', boxShadow: '0 1px 3px rgba(70,45,10,.12)' }} /><i style={{ width: 16, background: 'linear-gradient(135deg,#ffd24d,#ff9a2e)' }} /></div>
                <span className="row"><Icon n="sun" s={14} />{t('warmLight')}</span>
              </button>
              <button className={'themecard' + (settings.theme === 'dark' ? ' on' : '')} onClick={() => update({ theme: 'dark' })}>
                <div className="sw" style={{ background: '#1a1714', border: '1px solid #352e27' }}><i style={{ width: 18, background: '#201c18' }} /><i style={{ flex: 1, background: '#26211c' }} /><i style={{ width: 16, background: 'linear-gradient(135deg,#ffd24d,#ff9a2e)' }} /></div>
                <span className="row"><Icon n="moon" s={14} />{t('warmDark')}</span>
              </button>
            </div>
          </div>
          <div className="field"><label>{t('language')}</label>
            <div className="seg">
              <button className={settings.language === 'en' ? 'active' : ''} onClick={() => update({ language: 'en' })}>English</button>
              <button className={'bn' + (settings.language === 'bn' ? ' active' : '')} onClick={() => update({ language: 'bn' })}>বাংলা</button>
            </div>
          </div>
        </div>
      </div>
      <div className="box">
        <Head icon="folder" bg="var(--ico-ind)" fg="var(--ind)" title={t('general')} sub={t('generalSub')} />
        <div className="field"><label>{t('saveFolder')}</label>
          <div className="row"><input className="grow mono" style={{ fontFamily: 'var(--mono)', fontSize: 12 }} readOnly value={settings.saveFolder} /><button className="btn" onClick={async () => { const f = await api.chooseFolder(); if (f) update({ saveFolder: f }); }}><Icon n="folder" s={14} />{t('change')}</button></div>
        </div>
      </div>
      <div className="box">
        <Head icon="rec" bg="var(--dangert)" fg="var(--danger)" title={t('recordingOpts')} sub={t('recordingSub')} />
        <div className="toggle"><span>{L('Show the floating recorder bar when Cliqzen opens', 'ক্লিকজেন খুললে ভাসমান রেকর্ডার বার দেখান')}<div className="muted" style={{ fontSize: 11.5 }}>{L('Always on top, hidden from recordings. The tray icon can show it again.', 'সবসময় উপরে, রেকর্ডিংয়ে দেখা যায় না। ট্রে আইকন থেকে আবার আনা যায়।')}</div></span><Switch on={settings.floatingBar !== false} onChange={(v) => { update({ floatingBar: v }); if (v) api.barShow(); else api.barHide(); }} /></div>
        <div className="toggle"><span>{t('lowCpu')}</span><Switch on={rec.lowCpu} onChange={(v) => setRec({ lowCpu: v })} /></div>
        <div className="toggle"><span>{t('noiseSup')}</span><Switch on={rec.noiseSuppression} onChange={(v) => setRec({ noiseSuppression: v })} /></div>
        <div className="toggle"><span>{t('echoCancel')}</span><Switch on={rec.echoCancellation} onChange={(v) => setRec({ echoCancellation: v })} /></div>
        <div className="toggle"><span>{t('rnnoise')}</span><Switch on={rec.rnnoise} onChange={(v) => setRec({ rnnoise: v })} /></div>
        <div className="toggle"><span>{t('camPreview')}</span><Switch on={rec.camPreview} onChange={(v) => setRec({ camPreview: v })} /></div>
        <div className="toggle"><span>{t('camMonitor')}</span>
          <select style={{ width: 220 }} value={rec.camPreviewDisplay} onChange={(e) => setRec({ camPreviewDisplay: e.target.value })}>
            <option value="">Primary</option>{displays.map((d) => <option key={d.id} value={d.id}>{d.label}</option>)}
          </select></div>
        <div className="toggle"><span>{t('keyTelemetry')}</span><Switch on={rec.keyTelemetry} onChange={(v) => setRec({ keyTelemetry: v })} /></div>
        <div className="toggle"><span>{t('typingZoom')}</span><Switch on={rec.typingZoom} onChange={(v) => setRec({ typingZoom: v })} /></div>
        <div className="toggle"><span>{L('Record key names (for the keystroke overlay)', 'কী-এর নাম রেকর্ড (কীস্ট্রোক ওভারলের জন্য)')}<div className="muted" style={{ fontSize: 11.5 }}>{L('Off by default — when on, typed text (including passwords) is stored in the project. Pause it before typing secrets.', 'ডিফল্টে বন্ধ — চালু থাকলে টাইপ করা লেখা (পাসওয়ার্ডসহ) প্রজেক্টে থাকে। গোপন কিছু টাইপের আগে বন্ধ করুন।')}</div></span><Switch on={!!rec.keyNames} onChange={(v) => setRec({ keyNames: v })} /></div>
      </div>
      <div className="box">
        <Head icon="keyboard" bg="var(--ico-cyan)" fg="var(--ico-cyantx)" title={t('hotkeys')} sub={t('hotkeysSub')} />
        <div className="kv"><span className="lbl">{t('startStop')}</span><input className="mono" style={{ fontFamily: 'var(--mono)' }} value={hk.toggle} onChange={(e) => setHk({ ...hk, toggle: e.target.value })} /></div>
        <div className="kv"><span className="lbl">{L('Pause / resume', 'বিরতি / চালু')}</span><input style={{ fontFamily: 'var(--mono)' }} value={hk.pause ?? 'CommandOrControl+Shift+P'} onChange={(e) => setHk({ ...hk, pause: e.target.value })} /></div>
        <div className="kv"><span className="lbl">{t('markZoom')}</span><input style={{ fontFamily: 'var(--mono)' }} value={hk.mark} onChange={(e) => setHk({ ...hk, mark: e.target.value })} /></div>
        <div className="kv"><span className="lbl">{L('Mark mistake / retake', 'ভুল / রিটেক চিহ্নিত')}</span><input style={{ fontFamily: 'var(--mono)' }} value={hk.mistake ?? 'CommandOrControl+Shift+M'} onChange={(e) => setHk({ ...hk, mistake: e.target.value })} /></div>
        <div className="kv"><span className="lbl">{t('drawing')}</span><input style={{ fontFamily: 'var(--mono)' }} value={settings.drawHotkey} onChange={(e) => update({ drawHotkey: e.target.value })} /></div>
        <div className="kv"><span className="lbl">{L('Screenshot', 'স্ক্রিনশট')}</span><input style={{ fontFamily: 'var(--mono)' }} value={settings.screenshotHotkey ?? 'CommandOrControl+Shift+S'} onChange={(e) => update({ screenshotHotkey: e.target.value })} /></div>
        <div className="row"><button className="btn primary" onClick={applyHotkeys}><Icon n="check" s={14} />{t('apply')}</button><span className="muted">{hkMsg}</span><span className="grow" /><span className="muted" style={{ fontSize: 12 }}>Format: CommandOrControl+Shift+R, Alt+F9, …</span></div>
      </div>
      <div className="box">
        <Head icon="key" bg="var(--ico-org)" fg="var(--ico-orgtx)" title={t('apiKeys')} sub={t('apiSub')} />
        <div className="note"><Icon n="shield" s={13} style={{ marginRight: 6, color: 'var(--ok)' }} />Keys are encrypted with Windows (DPAPI via Electron safeStorage) and only used from this PC. Nothing is built in.</div>
        <div className="kv"><span className="lbl">AI base URL</span><input value={settings.ai.baseUrl} onChange={(e) => update({ ai: { ...settings.ai, baseUrl: e.target.value } })} /></div>
        <div className="kv"><span className="lbl">AI model</span><input value={settings.ai.model} onChange={(e) => update({ ai: { ...settings.ai, model: e.target.value } })} /></div>
        <div className="muted" style={{ fontSize: 11.5, marginLeft: 160 }}>OpenAI-compatible: OpenAI (https://api.openai.com/v1), Gemini (https://generativelanguage.googleapis.com/v1beta/openai), OpenRouter…</div>
        <KeyField name="openai" label="AI API key" settings={settings} onSaved={onSettings} placeholder="sk-…" />
        <KeyField name="cartesia" label="Cartesia API key" settings={settings} onSaved={onSettings} placeholder="sk_car_…" />
        <div className="kv"><span className="lbl">Cartesia model</span><input value={settings.cartesia.model} onChange={(e) => update({ cartesia: { ...settings.cartesia, model: e.target.value } })} /></div>
        <div className="kv"><span className="lbl">Default voice ID</span><input value={settings.cartesia.voiceId} onChange={(e) => update({ cartesia: { ...settings.cartesia, voiceId: e.target.value } })} /></div>
      </div>
      <ShareSettings settings={settings} update={update} onSettings={onSettings} />
      <div className="box">
        <Head icon="captions" bg="var(--ico-green)" fg="var(--ok)" title={L('Captions engine', 'ক্যাপশন ইঞ্জিন')} sub={L('tinyasr (on-device, best for Bangla) is the default; whisper.cpp stays available as a fallback', 'tinyasr (ডিভাইসেই, বাংলায় সেরা) ডিফল্ট; whisper.cpp বিকল্প হিসেবে থাকছে')} />
        <div className="kv"><span className="lbl">{L('Engine', 'ইঞ্জিন')}</span>
          <div className="seg" style={{ maxWidth: 340 }}>{(['tinyasr', 'whisper'] as const).map((m) => <button key={m} className={(settings.asrEngine ?? 'tinyasr') === m ? 'active' : ''} onClick={() => update({ asrEngine: m })}>{m === 'tinyasr' ? 'tinyasr' : 'whisper.cpp'}</button>)}</div></div>
        <div className="muted" style={{ fontSize: 12 }}>{L('tinyasr: Bengali model bundled (~34 MB); English and 70+ other languages download once (~30–38 MB each) to the app data folder. Language auto-detect uses tinylid.', 'tinyasr: বাংলা মডেল সঙ্গে আছে (~৩৪ MB); ইংরেজি ও আরও ৭০+ ভাষা একবার ডাউনলোড হয় (~৩০–৩৮ MB)। ভাষা স্বয়ংক্রিয় শনাক্ত করে tinylid।')}</div>
        <div className="lbl" style={{ marginTop: 6 }}>whisper.cpp</div>
        <div className="kv"><span className="lbl">{t('model')}</span>
          <div className="seg" style={{ maxWidth: 340 }}>{(['tiny', 'base', 'small'] as const).map((m) => <button key={m} className={settings.whisper.model === m ? 'active' : ''} onClick={() => update({ whisper: { ...settings.whisper, model: m } })}>{m}{wstat?.models?.find((x: any) => x.model === m)?.present ? <Icon n="check" s={12} style={{ color: 'var(--ok)' }} /> : null}</button>)}</div></div>
        <div className="kv"><span className="lbl">{t('language')}</span>
          <select style={{ maxWidth: 340 }} value={settings.whisper.language} onChange={(e) => update({ whisper: { ...settings.whisper, language: e.target.value } })}><option value="auto">Auto</option><option value="bn">বাংলা</option><option value="en">English</option></select></div>
        <div className="row" style={{ marginLeft: 160 }}>
          <button className="btn small" onClick={async () => {
            const off = onTask('whisper', (l, p) => setWprog(`${l} ${Math.round(p * 100)}%`));
            try { setWstat(await api.whisperEnsure(settings.whisper.model)); setWprog('✓'); } catch (e: any) { setWprog('⚠ ' + (e?.message || e)); } finally { off(); }
          }}><Icon n="download" s={14} />{t('downloadModel')}</button>
          <span className="muted" style={{ fontSize: 12 }}>{wprog || (wstat ? (wstat.binPresent ? 'whisper.cpp ✓' : 'whisper.cpp: downloads on first use') : '')}</span>
        </div>
        <div className="kv"><span className="lbl">Custom whisper-cli</span><input placeholder="(optional path)" value={settings.whisper.customBin} onChange={(e) => update({ whisper: { ...settings.whisper, customBin: e.target.value } })} /></div>
      </div>
      <div className="box">
        <Head icon="youtube" bg="var(--dangert)" fg="var(--danger)" title={t('youtube')} sub={t('youtubeSub')} />
        <div className="note">Create an OAuth client (type “Desktop app”) in Google Cloud Console with the YouTube Data API v3 enabled, then paste its ID and secret here.</div>
        <div className="kv"><span className="lbl">OAuth client ID</span><input value={settings.youtube.clientId} onChange={(e) => update({ youtube: { ...settings.youtube, clientId: e.target.value } })} /></div>
        <KeyField name="googleClientSecret" label="OAuth client secret" settings={settings} onSaved={onSettings} />
        <div className="row" style={{ marginLeft: 160 }}>
          <button className="btn small" disabled={!settings.youtube.clientId} onClick={async () => { try { await api.ytConnect(); setYt(await api.ytStatus()); } catch (e: any) { alert(e?.message || e); } }}><Icon n={yt?.connected ? 'refresh' : 'link'} s={14} />{t('connect')}</button>
          {yt?.connected && <span className="chip ok"><i className="dot" />{t('connected')}</span>}
          {yt?.connected && <button className="btn small ghost" onClick={async () => { onSettings(await api.setSecret('youtubeRefresh', '')); setYt(await api.ytStatus()); }}>{t('clear')}</button>}
        </div>
        <div className="muted" style={{ fontSize: 12 }}>Facebook upload: planned for a later version (export with the Facebook / Reels presets and upload in Meta Business Suite).</div>
      </div>
      <div className="box">
        <div className="row" style={{ gap: 14 }}>
          <img src="./logo.png" alt="" style={{ width: 44, height: 44, borderRadius: 12 }} />
          <div className="grow"><h3 style={{ fontSize: 15 }}>Cliqzen {version || ''}</h3><div className="muted" style={{ fontSize: 12.5 }}>{t('about')} — made for Bonna. Screen recorder & auto-zoom demo editor.</div></div>
        </div>
        <UpdateSettings settings={settings} update={update} version={version} />
        <div className="muted attrib" style={{ fontSize: 11.5, lineHeight: 1.6, marginTop: 10 }}>
          Open-source parts: <b>tinyasr</b> (github.com/dkaraush/tinyasr, Apache-2.0) — on-device speech recognition; its models were trained primarily on <b>YODAS v3</b> (ESPnet, CC BY 3.0, huggingface.co/datasets/espnet/yodas3 — per-source attribution on the dataset card); voice activity detection <b>Silero VAD</b> (MIT).
          whisper.cpp (MIT), scrcpy (Apache-2.0), tesseract.js (Apache-2.0), MediaPipe (Apache-2.0), RNNoise (BSD), mediabunny (MPL-2.0), Inter / Noto Sans Bengali / JetBrains Mono (OFL). Backgrounds, cursors, effects and templates are original Cliqzen art drawn in code.
        </div>
      </div>
      </div>
    </div>
  );
}

/** v1.3 share links on the user's own Cloudflare account. */
function ShareSettings({ settings, update, onSettings }: { settings: AppSettings; update: (p: Partial<AppSettings>) => Promise<void>; onSettings: (s: AppSettings) => void }) {
  const L = useL();
  const cf = settings.cloudflare ?? { accountId: '', baseUrl: '' };
  const [busy, setBusy] = useState<string>('');
  const [stats, setStats] = useState<Record<string, number | null>>({});
  const setup = async () => {
    const off = onTask('share', (l, p) => setBusy(`${l} ${Math.round(p * 100)}%`));
    try { await api.shareSetup(); onSettings(await api.getSettings()); setBusy('✓ ' + L('Ready', 'প্রস্তুত')); }
    catch (e: any) { setBusy('⚠ ' + String(e?.message || e)); } finally { off(); }
  };
  return (
    <div className="box">
      <div className="bhd"><span className="ico28" style={{ background: 'var(--ico-cyan)', color: 'var(--ico-cyantx)' }}><Icon n="link" s={17} /></span><div><h3>{L('Share links', 'শেয়ার লিংক')}</h3><p>{L('Upload exports to your own Cloudflare (R2 + Worker) and get a link with optional password and view counter', 'এক্সপোর্ট আপনার নিজের Cloudflare-এ (R2 + Worker) আপলোড করে পাসওয়ার্ড ও ভিউ কাউন্টারসহ লিংক পান')}</p></div></div>
      <div className="note"><b>{L('One-time setup', 'একবারের সেটআপ')}:</b> {L('1) dash.cloudflare.com → R2 → enable R2 (free tier). 2) My Profile → API Tokens → Create token → "Edit Cloudflare Workers" template, add Account · Workers R2 Storage: Edit and Workers KV Storage: Edit. 3) Paste the token and your Account ID (Workers & Pages → right side) below, then press Set up.', '১) dash.cloudflare.com → R2 → R2 চালু করুন (ফ্রি)। ২) My Profile → API Tokens → Create token → "Edit Cloudflare Workers" টেমপ্লেট, সাথে Account · Workers R2 Storage: Edit ও Workers KV Storage: Edit যোগ করুন। ৩) টোকেন ও Account ID (Workers & Pages → ডান পাশে) নিচে দিয়ে Set up চাপুন।')}</div>
      <div className="kv"><span className="lbl">{L('Account ID', 'অ্যাকাউন্ট আইডি')}</span><input className="mono" style={{ fontFamily: 'var(--mono)', fontSize: 12 }} value={cf.accountId} placeholder="32 hex characters" onChange={(e) => update({ cloudflare: { ...cf, accountId: e.target.value.trim() } })} /></div>
      <KeyField name="cloudflareToken" label={L('API token', 'API টোকেন')} settings={settings} onSaved={onSettings} />
      <div className="row" style={{ marginLeft: 160, flexWrap: 'wrap' }}>
        <button className="btn small primary" disabled={!cf.accountId || !settings.secretsSet?.cloudflareToken} onClick={setup}><Icon n="sparkles" s={14} />{cf.baseUrl ? L('Re-deploy', 'আবার ডিপ্লয়') : L('Set up', 'সেট আপ')}</button>
        {cf.baseUrl && <button className="btn small" onClick={async () => { const r = await api.sharePing(); setBusy(r.ok ? '✓ ' + L('Worker answers', 'Worker সাড়া দিচ্ছে') : '⚠ ' + (r.error || r.status)); }}><Icon n="refresh" s={14} />{L('Test', 'টেস্ট')}</button>}
        {cf.baseUrl && <span className="chip ok"><i className="dot" />{cf.baseUrl.replace('https://', '')}</span>}
        <span className="muted" style={{ fontSize: 12 }}>{busy}</span>
      </div>
      {(cf.shares?.length ?? 0) > 0 && <div className="sharelist">
        {cf.shares!.slice(0, 8).map((s) => (
          <div key={s.id} className="row">
            <Icon n={s.protected ? 'lock' : 'link'} s={13} /><span className="grow" style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>{s.title}</span>
            <span className="chip sm">{stats[s.id] != null ? `${stats[s.id]} ${L('views', 'ভিউ')}` : new Date(s.createdAt).toLocaleDateString()}</span>
            <button className="btn small ghost icon" data-tip={L('Views', 'ভিউ')} onClick={async () => { const r = await api.shareStats(s.id); setStats({ ...stats, [s.id]: r.views }); }}><Icon n="eye" s={13} /></button>
            <button className="btn small ghost icon" data-tip={L('Copy link', 'লিংক কপি')} onClick={() => api.clipboard(s.url)}><Icon n="layers" s={13} /></button>
          </div>
        ))}
      </div>}
    </div>
  );
}

/** v1.5 in-built updater controls (Settings → About). */
function UpdateSettings({ settings, update, version }: { settings: AppSettings; update: (p: Partial<AppSettings>) => Promise<void>; version?: string }) {
  const L = useL();
  const [msg, setMsg] = useState('');
  const [info, setInfo] = useState<any>(null);
  const [busy, setBusy] = useState(false);
  useEffect(() => onTask('update', (label, pct) => setMsg(`${label} ${pct}%`)), []);
  const check = async () => {
    setBusy(true); setMsg(L('Checking…', 'দেখা হচ্ছে…'));
    try {
      const r: any = await api.checkUpdate();
      setInfo(r);
      setMsg(r.updateAvailable ? L(`Cliqzen ${r.latest} is available`, `Cliqzen ${r.latest} এসেছে`) : L(`You are on the latest version (${r.current})`, `আপনি সর্বশেষ ভার্সনেই আছেন (${r.current})`));
    } catch (e: any) { setMsg('⚠ ' + (e?.message || e)); }
    setBusy(false);
  };
  const install = async () => {
    setBusy(true);
    try { await api.installUpdate(); setMsg(L('Installer started — Cliqzen will close and reopen updated.', 'ইনস্টলার শুরু হয়েছে — Cliqzen বন্ধ হয়ে আপডেট হয়ে আবার খুলবে।')); }
    catch (e: any) { setMsg('⚠ ' + (e?.message || e)); setBusy(false); }
  };
  return (
    <div style={{ marginTop: 12 }}>
      <div className="toggle"><span>{L('Check for updates when Cliqzen opens', 'Cliqzen খুললে আপডেট আছে কিনা দেখুন')}<div className="muted" style={{ fontSize: 11.5 }}>{L('Checks GitHub Releases only. Nothing downloads until you press Update.', 'শুধু GitHub Releases দেখে। Update না চাপলে কিছু ডাউনলোড হয় না।')}</div></span><Switch on={settings.autoUpdate !== false} onChange={(v) => update({ autoUpdate: v })} /></div>
      <div className="row" style={{ gap: 8, marginTop: 8 }}>
        <button className="btn small" disabled={busy} onClick={check}><Icon n="refresh" s={14} />{L('Check for updates', 'আপডেট দেখুন')}</button>
        {info?.updateAvailable && <button className="btn small primary" disabled={busy} onClick={install}><Icon n="sparkles" s={14} />{L(`Update to ${info.latest}`, `${info.latest}-এ আপডেট করুন`)}</button>}
        {info?.updateAvailable && <button className="btn small ghost" onClick={() => api.openReleasePage()}>{L('Release notes', 'রিলিজ নোট')}</button>}
        {msg && <span className="muted" style={{ fontSize: 12 }}>{msg}</span>}
      </div>
      <div className="muted" style={{ fontSize: 11.5, marginTop: 6 }}>{L(`Installed version ${version || ''} · MIT License`, `ইনস্টল করা ভার্সন ${version || ''} · MIT লাইসেন্স`)}</div>
    </div>
  );
}
