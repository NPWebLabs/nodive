import { rm } from 'node:fs/promises';
import path from 'node:path';
import { app, ipcMain, protocol, screen, shell, Notification } from 'electron';
import { uIOhook } from 'uiohook-napi';
import { PROVIDERS, providerById } from '../shared/constants/providers.ts';

import { Accessibility } from '../services/automation/accessibility.ts';
import { ActionExecutor, describe } from '../services/automation/action-executor.ts';
import { KeyboardController } from '../services/automation/keyboard-controller.ts';
import { MouseController } from '../services/automation/mouse-controller.ts';
import { WindowController } from '../services/automation/window-controller.ts';
import { Files } from '../services/filesystem/files.ts';
import { WebReader } from '../services/browser/web-reader.ts';
import { Agent } from '../services/agent/agent.ts';
import { createProvider, usesThousandGrid } from '../services/ai/index.ts';
import { openDatabase, takeInterrupted } from '../services/memory/database.ts';
import { Preferences, SPEEDS } from '../services/memory/preferences.ts';
import { Lessons } from '../services/memory/lessons.ts';
import { TaskHistory } from '../services/memory/task-history.ts';
import { ApprovalManager } from '../services/safety/approval-manager.ts';
import { Takeover } from '../services/safety/emergency-stop.ts';
import { fitSize } from '../services/vision/coordinate-mapper.ts';
import { stopOcr, warmOcr } from '../services/vision/ocr.ts';
import { contains, difference } from '../services/vision/screen-analysis.ts';
import { Handover } from '../services/orchestration/handover.ts';
import { nativeBounds, ScreenCapture } from '../services/vision/screen-capture.ts';
import { EventBus } from '../services/orchestration/event-bus.ts';
import { HeadStart } from '../services/orchestration/head-start.ts';
import { PipelineMonitor } from '../services/orchestration/pipeline-monitor.ts';
import { ScreenWatcher } from '../services/vision/screen-watcher.ts';
import { SpeechRecognition } from '../services/voice/speech-recognition.ts';
import { OverlayManager } from './overlay-manager.ts';
import { permissionStates, requestPermission, restrictWebPermissions } from './permissions.ts';
import { ShortcutManager } from './shortcut-manager.ts';
import { checkForUpdates } from './updater.ts';
import { registerPages, WindowManager } from './window-manager.ts';

if (process.env.NODIVE_DATA) app.setPath('userData', path.resolve(process.env.NODIVE_DATA));
app.setAppUserModelId('com.nodive.agent');
protocol.registerSchemesAsPrivileged([{ scheme: 'dive', privileges: { standard: true, secure: true, supportFetchAPI: true } }]);
if (!app.requestSingleInstanceLock()) app.exit(0);

void app.whenReady().then(() => {
  registerPages();
  const db = openDatabase(path.join(app.getPath('userData'), 'nodive.db'));
  let recovered = takeInterrupted(db);
  const prefs = new Preferences(db), settings = () => prefs.get();
  const history = new TaskHistory(db, () => settings().saveHistory);
  const lessons = new Lessons(db, () => settings().learn && settings().saveHistory);
  const ax = new Accessibility(), windows = new WindowController(ax);
  const ui = new WindowManager(windows, { get: () => settings().place, set: place => prefs.set({ place }) });
  restrictWebPermissions(() => ui.win.webContents);
  const emit = (type: string, data: object = {}) => ui.send('event', { type, ...data });
  const notice = (message: string) => emit('notice', { message });

  const bus = new EventBus(), monitor = new PipelineMonitor(bus);
  const takeover = new Takeover(), mouse = new MouseController(takeover, () => settings().mouseSpeed), keyboard = new KeyboardController(takeover);
  const overlay = new OverlayManager(windows, () => capture.display, () => settings().overlay, () => settings().follow);
  const approvals = new ApprovalManager(a => { if (a) ui.show(); bus.emit(a ? 'safety:confirmation-required' : 'safety:confirmation-answered', {}); emit('approval', { approval: a }); });
  const capture: ScreenCapture = new ScreenCapture({ monitor: () => settings().monitor, thousand: () => usesThousandGrid(settings()), blocked: () => executor.blockedRects(), only: () => settings().view === 'window' ? windows.active()?.rect ?? null : null });
  const watcher: ScreenWatcher = new ScreenWatcher({ grab: () => capture.grab(), window: () => windows.active()?.title ?? '', frame: ms => bus.emit('vision:frame-updated', { ms }), changed: (share, window) => bus.emit('vision:screen-changed', { share, window }) });
  const files = new Files({ home: () => app.getPath('home'), known: n => app.getPath(n), folders: () => settings().folders, trash: p => shell.trashItem(p), backups: () => path.join(app.getPath('userData'), 'undo') });
  void rm(path.join(app.getPath('userData'), 'undo'), { recursive: true, force: true }).catch(() => {}); // undo lasts until NoDive closes
  const web = new WebReader(!app.isPackaged && process.env.NODIVE_TEST_WEB === '1');
  const executor: ActionExecutor = new ActionExecutor({
    files, web,
    screen: capture, mouse, keyboard, windows, ax, approvals, takeover,
    host: { settings, overlay, passThrough: (p, fn) => ui.passThrough(p, fn), releaseFocus: () => ui.releaseFocus(), ownRect: () => ui.ownRect(), onApproval: on => agent.approvalWaiting(on) },
  });
  const handover = new Handover({ grab: () => capture.grab(true), window: () => windows.active()?.title ?? '', allowed: t => !settings().blockedApps.toLowerCase().split(/[,\n]/).map(n => n.trim()).filter(Boolean).some(n => t.toLowerCase().includes(n)), busy: on => { emit('control', { busy: on }); overlay.control(on); } });
  const provider = () => createProvider(settings(), prefs.key(settings().provider));
  const agent: Agent = new Agent({
    bus, waitLocal: !app.isPackaged && process.env.NODIVE_TEST_WEB === '1',
    settings, provider, history, lessons, handover, thousand: usesThousandGrid,
    shot: () => { const b = nativeBounds(capture.display); return fitSize(b.width, b.height); },
    look: async (signal, quick) => { emit('seeing'); const f = quick ? await capture.grab() : await capture.settled(signal); executor.looked(); return capture.update(f); },
    proof: async () => { const f = await capture.grab(), changed = capture.judged ? difference(capture.judged, f.sig) : 0; if (changed > 0.08) executor.looked(); return { image: capture.update(f) ?? capture.image(f), changed }; },
    forgetScreen: () => capture.forget(), situation: () => executor.situation(ok => watcher.recent(ok)), readScreen: () => executor.readScreen(),
    run: (n, i, s, l) => executor.run(n, i, s, l),
    describe: (n, i) => describe(n, i, settings().saveTypedText),
    activeApp: () => windows.active()?.title ?? '',
    arm: on => { if (on && settings().mode === 'drive') takeover.arm(mouse.position()); else takeover.disarm(); },
    cleanup: () => executor.reset(),
  });

  takeover.on('takeover', by => { bus.emit('safety:user-took-over', {}); agent.pause(by === 'mouse' ? 'You moved the mouse' : 'You used the keyboard'); });
  // While the user has control, only that something was clicked or pressed is noted. Clicks on NoDive itself do not count.
  takeover.on('input', (kind: 'move' | 'click' | 'key' | 'wheel', p?: { x: number; y: number }) => { if (!handover.running) return; const own = kind === 'click' && p ? ui.ownRect() : null; if (!own || !contains(own, p!)) handover.input(kind); });
  takeover.on('stop', () => { agent.stop('You stopped it'); overlay.clear(); emit('silence'); });
  let hooked = true;
  try { takeover.start(uIOhook); } catch (e) { hooked = false; console.error('Input hook failed:', (e as Error).message); notice('NoDive cannot notice your mouse and keyboard on this system. Use the Stop button.'); }

  agent.on('status', (status, reason) => {
    ui.setStatus(status);
    overlay.state(status, mouse.position(), settings().mode, settings().theme);
    emit('status', { status, reason, app: windows.active()?.title ?? '' });
  });
  // The watcher runs only while it works or while you are talking to it. At rest, and while waiting for the wake word, nothing looks at the screen.
  let listening = false;
  const watch = () => { const on = agent.status === 'working' || agent.status === 'analyzing' || (listening && !speech.dozing); if (on !== watcher.running) { watcher.set(on); emit('watching', { on }); } };
  setInterval(watch, 1500);
  agent.on('status', watch);
  agent.on('waiting', on => emit('waiting', { on }));
  agent.on('plan', steps => emit('plan', { steps }));
  bus.on('ai:reasoning-started', () => overlay.mood('thinking', settings().mode, agent.status === 'analyzing' ? 'Analyzing the screen' : ''));
  agent.on('step', step => { if (step.state === 'running') overlay.mood('working', settings().mode, step.label); });
  agent.on('step', step => emit('step', { step, app: windows.active()?.title ?? '' }));
  agent.on('text', delta => emit('text', { delta }));
  agent.on('reply', text => emit('reply', { text }));
  agent.on('user', text => { overlay.clear(); emit('user', { text }); });
  agent.on('usage', usage => emit('usage', { usage }));
  agent.on('done', d => { const waits = d.proof.outcome === 'waiting', sure = d.proof.outcome !== 'unconfirmed'; overlay.finish(sure ? d.status : 'stopped', d.summary); if (!ui.win.isVisible() && (d.status !== 'stopped' || waits) && Notification.isSupported()) { const n = new Notification({ title: waits ? 'NoDive needs you' : d.status === 'done' ? sure ? 'NoDive finished' : 'NoDive stopped working, result not confirmed' : 'NoDive could not finish', body: d.summary.slice(0, 200) }); n.on('click', () => ui.show()); n.show(); } if (settings().wakeWord) speech.stayAwake(); emit('done', { ...d, undoable: executor.undoable }); });

  const stopAll = (why = 'You stopped it') => { head.cancel(); agent.stop(why); overlay.clear(); emit('silence'); };
  let quiet: NodeJS.Timeout | undefined;
  /** Open the connection to the model while the user is still speaking. Sends no key and no content. */
  const warmUp = () => { const s = settings(), url = s.baseUrl || providerById(s.provider).baseUrl; if (/^https:/.test(url)) fetch(url, { method: 'HEAD', signal: AbortSignal.timeout(4000) }).catch(() => {}); };
  const head = new HeadStart({
    allowed: () => { const s = settings(); return agent.status === 'idle' && s.earlyStart && s.mode === 'drive' && s.approval !== 'every' && (s.stt === 'offline' || /^en/i.test(s.sttLanguage)); },
    run: async (c, signal) => { const label = describe(c.name, c.input); emit('head', { label }); bus.emit('computer:action-started', { id: 'head', tool: c.name }); const out = await executor.run(c.name, c.input, signal, () => {}); bus.emit('computer:action-completed', { id: 'head', tool: c.name, ok: !out.isError }); return out.isError ? '' : label; },
  });
  const speech: SpeechRecognition = new SpeechRecognition(settings, () => prefs.key('stt') || (/api\.groq\.com/.test(settings().sttUrl) ? prefs.key('groq') : /api\.openai\.com/.test(settings().sttUrl) ? prefs.key('openai') : ''), {
    partial: text => { emit('partial', { text }); if (text) { bus.emit('audio:partial-transcript', { words: text.split(/\s+/).length }); head.hear(text); if (/\S\s+\S/.test(text)) agent.userTalking(true); } if (text && agent.status === 'idle') overlay.listen(true, mouse.position(), text); },
    speech: on => {
      if (on) bus.emit('audio:started', {});
      if (agent.status !== 'idle') return;
      clearTimeout(quiet);
      if (on) { overlay.listen(true, mouse.position()); warmUp(); } else quiet = setTimeout(() => { if (agent.status === 'idle') overlay.listen(false, mouse.position()); }, 1600);
    },
    utterance: text => { emit('partial', { text: '' }); bus.emit('audio:completed', { words: text.split(/\s+/).length }); warmOcr(); agent.say(text, head.take()); agent.userTalking(false); },
    command: c => { emit('partial', { text: '' }); head.cancel(); agent.userTalking(false); if (c === 'stop') stopAll(); else if (c === 'pause') agent.pause('You asked it to pause'); else if (c === 'resume') { if (agent.status === 'paused') agent.resume(); else agent.say('Continue.'); } else emit('mute'); },
    awake: () => { emit('awake'); if (!ui.win.isVisible()) overlay.listen(true, mouse.position()); },
    barge: () => emit('silence'),
    learning: share => emit('learning', { share }),
    learned: print => {
      try { if (!print) throw new Error('Your voice could not be learned. Try again in a quieter place.'); prefs.setKey('voiceprint', JSON.stringify(print)); prefs.set({ focusVoice: 'me' }); speech.configure(); emit('learned', { state: publicState() }); } catch (e) { emit('learned', { state: publicState(), error: (e as Error).message }); }
    },
    error: notice,
  }, () => prefs.voiceprint());
  agent.on('status', status => speech.setBusy(status !== 'idle'));

  // Tap the shortcut to open NoDive or to stop it. Hold it to talk.
  let holding: NodeJS.Timeout | undefined, talking = false;
  const tap = () => { if (agent.status !== 'idle') return stopAll(); if (ui.win.isVisible() && ui.win.isFocused()) return ui.win.hide(); ui.takeFocus(); emit('focus-input'); };
  const shortcuts = new ShortcutManager(() => {
    if (holding || talking) return; // key repeat
    if (agent.status === 'working' || agent.status === 'analyzing' || agent.status === 'approval') return stopAll();
    if (!hooked) return tap();
    holding = setTimeout(() => { holding = undefined; talking = true; speech.held = true; ui.show(); emit('talk', { on: true }); }, 280);
  });
  const opener = new ShortcutManager(() => tap());
  if (settings().openShortcut) opener.set(settings().openShortcut);
  const letGo = () => { if (holding) { clearTimeout(holding); holding = undefined; tap(); } else if (talking) { talking = false; emit('talk', { on: false }); setTimeout(() => { if (!talking) speech.held = false; }, 4000); } };
  uIOhook.on('keyup', letGo);
  if (!shortcuts.set(settings().shortcut)) notice(`The shortcut ${settings().shortcut} is used by another app. Choose another in Settings.`);
  // Registered only while a task runs, so it stays free for other apps the rest of the time.
  const cancel = new ShortcutManager(() => stopAll());
  agent.on('status', status => { if (status === 'idle') cancel.clear(); else if (!cancel.set(settings().cancelShortcut)) cancel.clear(); });
  const startWithSystem = (on: boolean) => { if (app.isPackaged) app.setLoginItemSettings({ openAtLogin: on, path: process.env.PORTABLE_EXECUTABLE_FILE || process.execPath }); };
  startWithSystem(settings().startup);
  ui.addTray(() => ui.win.isVisible() ? ui.win.hide() : ui.show(), () => stopAll());
  app.on('second-instance', () => ui.show());
  app.on('activate', () => ui.show());
  setTimeout(() => ax.start(), 1500);

  const str = (v: unknown, max = 20_000) => { if (typeof v !== 'string' || v.length > max) throw new Error('Unexpected value.'); return v; };
  const publicState = () => ({ settings: settings(), keys: prefs.hasKeys(), providers: PROVIDERS, status: agent.status, platform: process.platform, version: app.getVersion(), recovered });
  /** Everything the interface may ask for. API keys go in and never come back out. */
  const api: Record<string, (...a: any[]) => unknown> = {
    state: publicState,
    /** What is known about the running or last task. */
    task: () => agent.state.snapshot(),
    carryOn: () => { const last = recovered; recovered = null; if (!last) return; warmOcr(); agent.carryOn(last.request, last.done); },
    say: t => { recovered = null; warmOcr(); agent.say(str(t)); },
    stop: () => stopAll(), pause: () => agent.pause('You paused it'), resume: () => agent.resume(),
    undo: async () => { if (agent.status !== 'idle') throw new Error('Stop the task before you undo.'); const message = await executor.undo(); agent.regret(); return { message, left: executor.undoable }; },
    cancelStep: id => agent.cancelStep(str(id, 200)),
    approve: (id, ok) => approvals.answer(str(id, 100), ok),
    set: patch => {
      if (!patch || typeof patch !== 'object') throw new Error('Unexpected value.');
      if (typeof patch.shortcut === 'string' && patch.shortcut !== settings().shortcut && !shortcuts.set(patch.shortcut)) throw new Error('That shortcut is not available. Try another.');
      if (typeof patch.openShortcut === 'string' && patch.openShortcut !== settings().openShortcut) { opener.clear(); if (patch.openShortcut && !opener.set(patch.openShortcut)) throw new Error('That shortcut is not available. Try another.'); }
      if (patch.overlay === false) overlay.clear();
      if (typeof patch.provider === 'string' && patch.provider !== settings().provider) patch = { ...patch, provider: providerById(patch.provider).id, baseUrl: '', model: providerById(patch.provider).model };
      if (typeof patch.speed === 'string' && SPEEDS[patch.speed]) patch = { ...patch, ...SPEEDS[patch.speed] };
      else if (['mouseSpeed', 'clickPause', 'approval'].some(k => k in patch)) patch = { ...patch, speed: 'custom' };
      if (patch.focusVoice === 'me' && !prefs.hasKeys().voiceprint) throw new Error('Press “Learn my voice” first.');
      prefs.set(patch);
      if ('startup' in patch) startWithSystem(settings().startup);
      if (patch.mode && (agent.status === 'working' || agent.status === 'analyzing')) { if (patch.mode === 'drive') takeover.arm(mouse.position()); else takeover.disarm(); }
      speech.configure(); capture.forget();
      return publicState();
    },
    setKey: (id, key) => { id = str(id, 40); if (id !== 'stt' && !PROVIDERS.some(p => p.id === id)) throw new Error('Unknown provider.'); prefs.setKey(id, str(key, 2000).trim()); return publicState(); },
    models: () => provider().listModels(),
    permissions: permissionStates, requestPermission: id => requestPermission(id),
    displays: () => screen.getAllDisplays().map((d, i) => ({ id: String(d.id), label: `${d.label || `Display ${i + 1}`} (${d.size.width}×${d.size.height})` })),
    mic: () => speech.connect(), micOff: () => speech.stop(),
    learnVoice: () => speech.learn(), forgetVoice: () => { prefs.setKey('voiceprint', ''); if (settings().focusVoice === 'me') prefs.set({ focusVoice: 'near' }); speech.configure(); return publicState(); },
    level: v => overlay.level((Number(v) || 0) * 3),
    listening: on => { listening = !!on; watch(); },
    load: async () => { app.getAppMetrics(); await new Promise(r => setTimeout(r, 700)); const m = app.getAppMetrics(); return { cpu: Math.round(m.reduce((n, p) => n + p.cpu.percentCPUUsage, 0) * 10) / 10, memory: Math.round(m.reduce((n, p) => n + (p.memory.privateBytes ?? p.memory.workingSetSize), 0) / 1024) }; },
    speaking: t => { speech.speaking = str(t); },
    history: () => ({ tasks: history.list(), usage: history.usage(), speed: { ...history.speed(), live: monitor.read() }, apps: history.recentApps() }), actions: id => history.actions(Number(id)),
    progress: () => history.progress(), lessons: () => lessons.list(), forgetLesson: id => { lessons.forget(Number(id)); return lessons.list(); }, clearLessons: () => { lessons.clear(); return []; },
    clearHistory: () => history.clear(), resetMemory: () => { agent.reset(); executor.reset(); },
    fit: (h, rects) => ui.fit(Number(h) || 170, (Array.isArray(rects) ? rects : []).slice(0, 12).filter(Array.isArray).map(([x, y, width, height]) => ({ x: Number(x) || 0, y: Number(y) || 0, width: Number(width) || 0, height: Number(height) || 0 }))), drag: what => ui.drag(str(what, 10)), focus: () => ui.takeFocus(), hide: () => ui.win.hide(),
    quit: () => { ui.quitting = true; app.quit(); },
    keyPage: id => { const u = providerById(str(id, 40)).keyUrl; if (u) return shell.openExternal(u); },
    update: () => checkForUpdates(notice),
  };
  if (process.env.NODIVE_TEST_WEB === '1' && !app.isPackaged) api.events = () => bus.recent();
  ipcMain.handle('call', async (e, method: string, ...args: unknown[]) => {
    if (e.sender !== ui.win.webContents || e.senderFrame !== ui.win.webContents.mainFrame || !Object.hasOwn(api, method)) throw new Error('Not allowed');
    try { return { value: await api[method](...args) }; } catch (err) { return { error: err instanceof Error ? err.message : String(err) }; }
  });

  app.on('before-quit', () => { ui.quitting = true; agent.stop('NoDive was closed'); });
  app.on('will-quit', () => { watcher.set(false); shortcuts.dispose(); opener.dispose(); cancel.dispose(); try { uIOhook.stop(); } catch { /* never started */ } ax.stop(); speech.stop(); overlay.close(); web.close(); void stopOcr(); db.close(); });
  void checkForUpdates(notice).catch(() => {});
});
app.on('window-all-closed', () => {});
