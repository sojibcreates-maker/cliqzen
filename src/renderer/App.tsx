import { useCallback, useEffect, useRef, useState } from 'react';
import { api, type AppSettings, type SourceInfo } from './api';
import { LangContext, dicts, type TKey } from './i18n';
import { Home } from './views/Home';
import { Recorder, type RecorderConfig, type ScheduleCfg } from './views/Recorder';
import { matchWindow, msUntil } from '../core/schedule';
import { SettingsView } from './views/Settings';
import { Editor } from './editor/Editor';
import { RecordingSession } from './recording/session';
import { finalizeFiles } from './recording/finalize';
import { createProjectFromRecording, importVideoProject, loadProject, type LoadedProject } from './project/project';
import { runSelfTest, testBridge } from './selftest';
import { Sidebar, usePinned, fmtAccel, type RecentItem, type View } from './ui';
import { Icon } from './icons';
import { ShotView } from './views/Shot';
import type { ClipState } from './views/Recorder13';
import { stitchTakes, takeDuration } from './recording/retake';
import { putTake } from '../core/retake';
import { remuxInPlace } from './recording/finalize';
import { joinPath, basename } from './api';
import { defaultEffects } from '../core/defaults';
import { saveProject } from './project/project';

export type { View } from './ui';

export function App() {
  const [settings, setSettings] = useState<AppSettings | null>(null);
  const [view, setView] = useState<View>('home');
  const viewRef = useRef(view); viewRef.current = view;
  const [project, setProject] = useState<LoadedProject | null>(null);
  const [busy, setBusy] = useState<string | null>(null);
  const [toast, setToast] = useState<string | null>(null);
  const [recCfg, setRecCfg] = useState<RecorderConfig>({ source: null, micId: null, systemAudio: true, webcamId: null });
  const sessionRef = useRef<RecordingSession | null>(null);
  const [schedule, setSchedule] = useState<ScheduleCfg>({ mode: 'in', startAt: '', startInMin: 1, stopAfterMin: 0, windowMatch: '', armed: false, armedAt: 0 });
  const stopTimer = useRef<number | null>(null);
  const regionRef = useRef<{ x: number; y: number; w: number; h: number } | null>(null);
  const countdownCancel = useRef(false);
  const lang = settings?.language ?? 'en';
  const t = (k: TKey) => dicts[lang][k];
  const [recent, setRecent] = useState<RecentItem[]>([]);
  const [pinned, togglePin] = usePinned();
  const [info, setInfo] = useState<{ version: string; user: string }>({ version: '', user: '' });
  const [tbLeft, setTbLeft] = useState<HTMLDivElement | null>(null);
  const [tbRight, setTbRight] = useState<HTMLDivElement | null>(null);
  // v1.3: clip mode (retakes), screenshot hotkey, phone
  const [clip, setClip] = useState<ClipState>({ on: false, folder: null, takes: [], retake: null });
  const clipRef = useRef(clip); clipRef.current = clip;
  const [clipBusy, setClipBusy] = useState(false);
  const [shotReq, setShotReq] = useState(0);
  const [updateInfo, setUpdateInfo] = useState<any>(null);
  const [updateBusy, setUpdateBusy] = useState('');
  const [recTab, setRecTab] = useState<'screen' | 'window' | 'phone' | undefined>(undefined);
  const refreshRecent = useCallback(() => { api.recent().then(setRecent).catch(() => {}); }, []);
  useEffect(() => { refreshRecent(); }, [view, project?.path, refreshRecent]);
  useEffect(() => { api.info().then((i: any) => setInfo({ version: i.version, user: i.user || '' })).catch(() => {}); }, []);

  const showToast = useCallback((msg: string) => { setToast(msg); setTimeout(() => setToast(null), 3500); }, []);

  useEffect(() => { api.getSettings().then(setSettings); }, []);
  // v1.5 in-built updater: main checks GitHub Releases after launch and tells us if newer.
  useEffect(() => api.on('update:available', (info: any) => setUpdateInfo(info)), []);
  useEffect(() => {
    document.body.classList.toggle('dark', settings?.theme === 'dark');
    document.documentElement.lang = lang;
  }, [settings?.theme, lang]);

  const updateSettings = async (patch: Partial<AppSettings>) => setSettings(await api.setSettings(patch));

  const openProjectPath = async (p: string) => {
    try { setBusy(t('loading')); const lp = await loadProject(p); setProject(lp); setView('editor'); }
    catch (e: any) { showToast(String(e?.message || e)); }
    finally { setBusy(null); }
  };
  const openProjectDialog = async () => { const p = await api.openProjectDialog(); if (p) openProjectPath(p); };
  const importVideo = async (given?: string) => {
    const p = given || await api.openVideoDialog();
    if (!p || !settings) return;
    try { setBusy(t('loading')); const lp = await importVideoProject(p, settings.saveFolder); setProject(lp); setView('editor'); }
    catch (e: any) { showToast(String(e?.message || e)); }
    finally { setBusy(null); }
  };

  // crash recovery of an unfinished recording
  const recoverFolder = async (folder: string) => {
    setBusy(t('finalizing'));
    try {
      const r = await api.recoveryFinish(folder);
      const files = await finalizeFiles(r.folder, r.files);
      const lp = await createProjectFromRecording(r.folder, r.telemetry, files);
      setProject(lp); setView('editor');
    } catch (e: any) { showToast('Recovery failed: ' + (e?.message || e)); }
    finally { setBusy(null); }
  };

  // ---------------- recording flow ----------------
  const startRecording = useCallback(async (cfg?: RecorderConfig) => {
    const c = cfg ?? recCfg;
    if (sessionRef.current) return;
    if (!c.source) { setView('recorder'); api.winShow(); return; }
    const r = settings?.recording;
    const cl = clipRef.current;
    let takeFolder: string | undefined;
    if (cl.on && settings) {
      let folder = cl.folder;
      if (!folder) { folder = joinPath(settings.saveFolder, `Takes ${new Date().toISOString().slice(0, 19).replace(/[T:]/g, '-')}`); setClip((x) => ({ ...x, folder })); clipRef.current = { ...cl, folder }; }
      takeFolder = joinPath(folder, `take-${Date.now().toString(36)}`);
    }
    const session = new RecordingSession({ source: c.source as SourceInfo, micId: c.micId, systemAudio: c.systemAudio, webcamId: c.webcamId, lowCpu: r?.lowCpu, noiseSuppression: r?.noiseSuppression, echoCancellation: r?.echoCancellation, rnnoise: r?.rnnoise, folder: takeFolder });
    sessionRef.current = session;
    try {
      countdownCancel.current = false;
      setBusy(t('preparing'));
      await session.prepare();
      if (countdownCancel.current) throw new Error('__cancel'); // stop pressed while preparing
      setBusy(null);
      await api.winHide();
      const n = settings?.countdown ?? 3;
      for (let i = n; i >= 1; i--) {
        await api.hudShow({ phase: 'countdown', n: i, lang });
        await new Promise((r) => setTimeout(r, 1000));
        if (countdownCancel.current) throw new Error('__cancel');
      }
      session.onEnded = () => stopRecording();
      session.start();
      await api.hudShow({ phase: 'recording', lang, startEpoch: Date.now() });
      if (c.webcamId && r?.camPreview) api.camPreviewShow(c.webcamId, r.camPreviewDisplay || '');
      if (session.rnnoiseError) showToast('RNNoise unavailable, using built-in noise suppression');
      if (stopAfterRef.current > 0) stopTimer.current = window.setTimeout(() => stopRef.current(), stopAfterRef.current * 60000);
    } catch (e: any) {
      session.release();
      sessionRef.current = null;
      regionRef.current = null;
      setBusy(null);
      await api.hudHide();
      // Drop the lock/empty folder main created for this take (only if rec:begin ran for it).
      if (session.folder) await api.recAbort().catch(() => {});
      if (e?.message === '__cancel') return; // countdown cancelled: stay hidden, no toast, back to idle
      await api.winShow();
      showToast('Recording failed: ' + (e?.message || e)); api.selftestLog('recording failed: ' + (e?.name || '') + ' ' + (e?.message || e));
    }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [recCfg, settings, lang]);

  const stopRecording = useCallback(async () => {
    const session = sessionRef.current;
    if (!session || session.state === 'stopped') return;
    if (session.state === 'idle' || session.state === 'ready') { countdownCancel.current = true; return; } // stop during countdown = clean cancel
    if (stopTimer.current) { clearTimeout(stopTimer.current); stopTimer.current = null; }
    await api.hudHide();
    api.camPreviewHide();
    await api.winShow();
    setBusy(t('finalizing'));
    try {
      const res = await session.stop();
      sessionRef.current = null;
      if (!res) throw new Error('no recording data');
      const files = await finalizeFiles(res.folder, res.files);
      const cl = clipRef.current;
      if (cl.on) {
        regionRef.current = null;
        // clip mode: keep the take, stay in the recorder
        const screen = files.find((f) => f.startsWith('screen.'));
        const durationMs = screen ? await takeDuration(joinPath(res.folder, screen)).catch(() => res.telemetry?.durationMs ?? 0) : 0;
        const take = { id: basename(res.folder), folder: res.folder, durationMs, createdAt: new Date().toISOString(), files };
        setClip((x) => ({ ...x, takes: putTake(x.takes, take, x.retake), retake: null }));
        setView('recorder');
        showToast(cl.retake != null ? `Take ${cl.retake + 1} replaced` : `Take ${cl.takes.length + 1} saved`);
        return;
      }
      let lp = await createProjectFromRecording(res.folder, res.telemetry, files);
      const reg = regionRef.current; regionRef.current = null;
      if (reg) {
        // region recording: the whole clip is framed on the chosen area (a full-length zoom)
        const d = lp.file.durationMs; const depth = Math.max(1, Math.min(4, 1 / Math.max(reg.w, reg.h)));
        const edit = { ...lp.file.edit, zooms: [{ id: 'region', start: 0, end: d, depth, focus: { x: reg.x + reg.w / 2, y: reg.y + reg.h / 2 }, followCursor: false }] };
        lp = await saveProject(lp, edit);
      }
      setProject(lp);
      setView('editor');
      api.winShow();
    } catch (e: any) {
      sessionRef.current = null;
      regionRef.current = null;
      showToast('Could not finish recording: ' + (e?.message || e));
    } finally { setBusy(null); }
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lang]);

  const startRef = useRef(startRecording); startRef.current = startRecording;
  const recordTake = (retake: number | null) => { setClip((x) => ({ ...x, on: true, retake })); clipRef.current = { ...clipRef.current, on: true, retake }; startRef.current(); };
  const stitch = async () => {
    const cl = clipRef.current;
    if (!cl.folder || !cl.takes.length) return;
    setClipBusy(true); setBusy(t('finalizing'));
    try {
      const r = await stitchTakes(cl.folder, cl.takes, (label) => setBusy(label));
      const lp = await createProjectFromRecording(cl.folder, r.telemetry, r.files);
      setClip({ on: false, folder: null, takes: [], retake: null });
      setProject(lp); setView('editor');
    } catch (e: any) { showToast('Could not join takes: ' + (e?.message || e)); }
    finally { setClipBusy(false); setBusy(null); }
  };
  /** Phone recording finished: remux the MKV, build a project with a phone frame and 9:16 canvas. */
  const finishPhone = async (folder: string, file: string) => {
    setBusy(t('finalizing'));
    try {
      const name = basename(file);
      const fin = (await remuxInPlace(folder, name)) ?? name;
      const lp = await createProjectFromRecording(folder, null, [fin]);
      const portrait = lp.file.videoSize.height >= lp.file.videoSize.width;
      const e = lp.file.edit;
      const edit = { ...e, look: { ...e.look, aspect: portrait ? '9:16' as const : '16:9' as const, padding: 0.06 }, effects: { ...(e.effects ?? defaultEffects()), device: 'phone' as const } };
      // phone audio lives in the screen file: let the mixer and preview use it as "system" audio
      const file2 = { ...lp.file, media: { ...lp.file.media, system: lp.file.media.screen }, edit };
      await api.writeText(lp.path, JSON.stringify(file2, null, 1));
      const lp2 = await saveProject({ ...lp, file: file2 }, edit);
      setProject(lp2); setView('editor');
    } catch (e: any) { showToast('Phone recording could not be opened: ' + (e?.message || e)); }
    finally { setBusy(null); }
  };
  const stopAfterRef = useRef(0); stopAfterRef.current = schedule.armed || schedule.stopAfterMin ? schedule.stopAfterMin : 0;

  // scheduled / timer / window-triggered recording
  useEffect(() => {
    if (!schedule.armed) return;
    const id = window.setInterval(async () => {
      if (sessionRef.current) return;
      let go = false; let cfg = recCfg;
      if (schedule.mode === 'in') go = Date.now() - schedule.armedAt >= schedule.startInMin * 60000;
      if (schedule.mode === 'at') go = msUntil(schedule.startAt) <= 0;
      if (schedule.mode === 'window') {
        const wins: Array<{ id: string; name: string }> = await api.windowsList().catch(() => []);
        const m = matchWindow(wins, schedule.windowMatch);
        if (m) {
          go = true;
          const srcs = await api.listSources();
          const s = srcs.find((x: SourceInfo) => x.id === m.id) ?? srcs.find((x: SourceInfo) => x.kind === 'window' && x.name === m.name);
          if (s && !recCfg.source) cfg = { ...recCfg, source: s };
          else if (s && recCfg.source?.kind === 'window') cfg = { ...recCfg, source: s };
        }
      }
      if (go && cfg.source) { setSchedule((x) => ({ ...x, armed: false })); startRef.current(cfg); }
    }, 2000);
    return () => clearInterval(id);
  }, [schedule, recCfg]);
  const stopRef = useRef(stopRecording); stopRef.current = stopRecording;

  useEffect(() => {
    const off1 = api.on('hotkey', (k: string) => {
      if (k === 'toggle') { if (sessionRef.current) stopRef.current(); else startRef.current(); } // stop during countdown cancels it
      if (k === 'shot') { setView('shot'); setShotReq((x) => x + 1); }
      if (k === 'pause') { const s = sessionRef.current; if (s && s.state === 'recording') { s.pause(); api.hudShow({ phase: 'paused' }); } else if (s && s.state === 'paused') { s.resume(); api.hudShow({ phase: 'recording' }); } }
    });
    const off3 = api.on('bar:command', (c: any) => barRef.current(c));
    const off4 = api.on('app:stop-and-quit', async () => {
      const s = sessionRef.current;
      if (s && (s.state === 'recording' || s.state === 'paused')) await stopRef.current();
      else if (s) { // countdown/prepare: cancel and wait for the abort cleanup to finish
        countdownCancel.current = true;
        for (let i = 0; i < 50 && sessionRef.current; i++) await new Promise((r) => setTimeout(r, 100));
      }
      await api.quitApp();
    });
    const off2 = api.on('hud:command', (cmd: string) => {
      const s = sessionRef.current;
      if (cmd === 'cancel') countdownCancel.current = true;
      if (!s) return;
      if (cmd === 'stop') stopRef.current();
      if (cmd === 'pause') s.pause();
      if (cmd === 'resume') s.resume();
      if (cmd === 'mark') api.recMark();
    });
    return () => { off1(); off2(); off3(); off4(); };
  }, []);

  // v1.4 floating bar commands (record / pause / stop / webcam / mic / open)
  const onBar = async (c: { cmd: string; kind?: 'screen' | 'window' | 'region'; mic?: boolean; cam?: boolean; on?: boolean }) => {
    const s = sessionRef.current;
    const devices = async () => (await navigator.mediaDevices.enumerateDevices().catch(() => [] as MediaDeviceInfo[]));
    const pick = async (kind: MediaDeviceKind) => (await devices()).find((d) => d.kind === kind)?.deviceId || null;
    if (c.cmd === 'open') { await api.winShow(); return; }
    if (c.cmd === 'pause' && s) { s.pause(); api.hudShow({ phase: 'paused', lang }); return; }
    if (c.cmd === 'resume' && s) { s.resume(); api.hudShow({ phase: 'recording', lang }); return; }
    if (c.cmd === 'stop') { if (s) stopRef.current(); else countdownCancel.current = true; return; }
    if (c.cmd === 'cam') {
      const id = c.on ? (recCfg.webcamId || await pick('videoinput')) : null;
      setRecCfg((x) => ({ ...x, webcamId: id }));
      if (id) api.camPreviewShow(id, settings?.recording.camPreviewDisplay || ''); else api.camPreviewHide();
      return;
    }
    if (c.cmd === 'mic') { const id = c.on ? (recCfg.micId || await pick('audioinput')) : null; setRecCfg((x) => ({ ...x, micId: id })); return; }
    if (c.cmd === 'record') {
      if (s) return;
      const micId = c.mic ? (recCfg.micId || await pick('audioinput')) : null;
      const webcamId = c.cam ? (recCfg.webcamId || await pick('videoinput')) : null;
      if (c.kind === 'window') { setRecCfg((x) => ({ ...x, micId, webcamId })); setRecTab('window'); setView('recorder'); await api.winShow(); return; }
      let displayId: string | null = null; regionRef.current = null;
      if (c.kind === 'region') { const r: any = await api.regionRecPick(); if (!r) return; regionRef.current = { x: r.x, y: r.y, w: r.w, h: r.h }; displayId = r.displayId; }
      const srcs: SourceInfo[] = await api.listSources();
      const src = srcs.find((x) => x.kind === 'screen' && (!displayId || x.displayId === displayId)) ?? srcs.find((x) => x.kind === 'screen');
      if (!src) { regionRef.current = null; showToast('No screen to record'); return; }
      const cfg = { ...recCfg, source: src, micId, webcamId };
      setRecCfg(cfg); startRef.current(cfg);
    }
  };
  const barRef = useRef(onBar); barRef.current = onBar;

  // global shortcuts inside the window: Ctrl+O open project
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.ctrlKey && !e.shiftKey && e.key.toLowerCase() === 'o') { e.preventDefault(); openProjectDialog(); }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  // ---------------- self-test hook (headless verification only) ----------------
  useEffect(() => {
    testBridge.setView = setView;
    testBridge.openProject = openProjectPath;
    testBridge.setLang = (l: 'en' | 'bn') => updateSettings({ language: l });
    testBridge.setTheme = (th: 'light' | 'dark') => updateSettings({ theme: th });
    testBridge.recover = recoverFolder;
    testBridge.startRecording = (c: RecorderConfig) => startRef.current(c);
    testBridge.stopRecording = () => stopRef.current();
    testBridge.session = () => sessionRef.current;
    (testBridge as any).finishPhone = finishPhone;
    (testBridge as any).setClip = setClip;
    (testBridge as any).stitch = stitch;
    (testBridge as any).recordTake = recordTake;
    (testBridge as any).setRecTab = setRecTab;
    (testBridge as any).barCommand = (c: any) => barRef.current(c);
    (testBridge as any).getView = () => viewRef.current;
    api.info().then((info: any) => { if (info.selftest) runSelfTest(info.selftest); });
  // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (!settings) return null;
  const toggleKey = fmtAccel(settings.hotkeys.toggle), markKey = fmtAccel(settings.hotkeys.mark);
  const tip = view === 'home' ? { title: t('proTip'), body: <>{t('proTipBody').split('{k}')[0]}<span className="kbd">{markKey}</span>{t('proTipBody').split('{k}')[1]}</> }
    : view === 'recorder' ? (recCfg.source && (recCfg.micId || recCfg.webcamId) ? { title: t('lookingGood'), body: t('lookingGoodBody') } : recCfg.source ? { title: t('lookingGood'), body: t('pickSourceBody') } : { title: t('pickSourceTip'), body: t('pickSourceBody') })
    : view === 'settings' ? { title: t('settingsTip'), body: t('settingsTipBody') } : null;
  return (
    <LangContext.Provider value={lang}>
      <div className="app">
        <header className="titlebar">
          <div className="brand"><img src="./logo.png" alt="" /><span>Cliq<em>zen</em></span></div>
          <div className="tb-slot" ref={setTbLeft} />
          <div className="spacer" />
          <div className="seg inline lang">
            <button className={lang === 'en' ? 'active' : ''} onClick={() => updateSettings({ language: 'en' })}>EN</button>
            <button className={'bn' + (lang === 'bn' ? ' active' : '')} onClick={() => updateSettings({ language: 'bn' })}>বাংলা</button>
          </div>
          <div className="tb-slot" ref={setTbRight} />
        </header>
        <div className={'shell' + (view === 'editor' ? ' rail' : '')}>
          <Sidebar view={view} setView={(v) => { if (v !== 'editor' || project) setView(v); }} hasProject={!!project} collapsed={view === 'editor'}
            recent={recent} pinned={pinned} onOpenPath={openProjectPath} toggleKey={toggleKey} markKey={markKey} userName={info.user} version={info.version} tip={tip} />
          <main className="main">
            {view === 'home' && <Home userName={info.user} recent={recent} refreshRecent={refreshRecent} pinned={pinned} togglePin={togglePin} toggleKey={toggleKey}
              sourceKind={recCfg.source?.kind ?? null}
              onRecord={(preset, startNow) => { const next = preset ? preset(recCfg) : recCfg; setRecCfg(next); if (startNow && next.source) startRecording(next); else setView('recorder'); }}
              onOpen={openProjectDialog} onImport={importVideo} onOpenPath={openProjectPath} onRecover={recoverFolder}
              onShot={() => setView('shot')} onPhone={() => { setRecTab('phone'); setView('recorder'); }} />}
            {view === 'recorder' && <Recorder key={recTab ?? 'r'} cfg={recCfg} setCfg={setRecCfg} countdown={settings.countdown} setCountdown={(n) => updateSettings({ countdown: n })} onStart={(c) => startRecording(c)} schedule={schedule} setSchedule={setSchedule} toggleKey={toggleKey} markKey={markKey} drawKey={fmtAccel(settings.drawHotkey)}
              clip={clip} setClip={setClip} onTake={recordTake} onStitch={stitch} clipBusy={clipBusy} onPhoneDone={(f, file) => finishPhone(f, file)} toast={showToast} initialTab={recTab} />}
            {view === 'shot' && <ShotView saveFolder={settings.saveFolder} hotkey={fmtAccel(settings.screenshotHotkey || 'CommandOrControl+Shift+S')} autoRegion={shotReq} onAutoDone={() => {}} />}
            {view === 'editor' && project && <Editor key={project.path} project={project} onProjectChange={setProject} toast={showToast} tbLeft={tbLeft} tbRight={tbRight} onHome={() => setView('home')} />}
            {view === 'settings' && <SettingsView settings={settings} update={updateSettings} onSettings={setSettings} version={info.version} />}
            {busy && <div className="busy"><div><div className="spinner" />{busy}</div></div>}
          </main>
        </div>
        {toast && <div className="toast" role="status"><span className="ti"><Icon n="sparkles" s={14} /></span>{toast}</div>}
        {updateInfo && (
          <div className="update-banner" role="status">
            <span className="ti"><Icon n="sparkles" s={14} /></span>
            <span className="grow">{lang === 'bn' ? `Cliqzen ${updateInfo.latest} এসেছে` : `Cliqzen ${updateInfo.latest} is available`}{updateBusy ? ` — ${updateBusy}` : ''}</span>
            <button className="btn small primary" disabled={!!updateBusy} onClick={async () => {
              setUpdateBusy(lang === 'bn' ? 'ডাউনলোড হচ্ছে…' : 'Downloading…');
              try { await api.installUpdate(); } catch (e: any) { setUpdateBusy(''); showToast(e?.message || String(e)); }
            }}>{lang === 'bn' ? 'আপডেট করুন' : 'Update now'}</button>
            <button className="btn small ghost" disabled={!!updateBusy} onClick={() => setUpdateInfo(null)}>{lang === 'bn' ? 'পরে' : 'Later'}</button>
          </div>
        )}
      </div>
    </LangContext.Provider>
  );
}
