import gsap from 'gsap';
import { renderSettings, renderWelcome } from './settings.js';
import { setTheme } from './theme.js';
import { Microphone, Speaker } from './voice.js';
import { createMascot, moodFor } from './mascot.js';

const { call, on } = window.dive, $ = id => document.getElementById(id);
const shell = $('shell'), input = $('input'), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const MODES = { preview: ['Preview', 'Shows where it would act. Nothing is clicked or typed.'], guide: ['Guide', 'Points and explains. You do the clicking.'], background: ['Background', 'Works in the app while your pointer stays free. Buttons, empty fields and scrolling only.'], drive: ['Drive', 'Uses your mouse and keyboard. Move the mouse to take over.'] };
const CHECK = '<svg viewBox="0 0 24 24"><path class="y" d="M6 12.500l4 4 8-9"/><path class="x" d="M8 8l8 8M16 8l-8 8"/></svg>';
let busyUser = true;
let state, status = 'idle', result = '', reply = '', step = '', app = '', usage = null, approval = null, view = null, started = 0, steps = new Map();

const mic = new Microphone(on => { void call('listening', on); micChanged(on); }, showError, () => state.settings.micId, () => state.settings.focusVoice !== 'off');
const speaker = new Speaker(() => ({ enabled: state.settings.speakReplies && mic.on, voice: state.settings.voice, rate: state.settings.voiceRate }), { start: () => robot.set('speaking', true), word: () => robot.word(), end: () => feel() });
const robot = createMascot($('mascot'));
setInterval(() => robot.level(mic.level), 50);

// The window is only as big as what it shows, and only the visible parts of it take clicks.
let queued = 0, moving = 0, last = '';
function fit() {
  cancelAnimationFrame(queued);
  queued = requestAnimationFrame(() => {
    const parts = [...shell.children].filter(e => !e.hidden), above = parts.filter(e => e.id !== 'top').reduce((n, e) => n + e.offsetHeight + 8, 0);
    const panel = view ? (view === 'now' && !$('empty').hidden ? 300 : view === 'welcome' ? 480 : 520) : 0;
    const rects = parts.map(e => { const b = e.getBoundingClientRect(), wide = e.id === 'bar' && moving; return e.id === 'mascot' ? [b.x, b.y, b.width, b.height] : [wide ? 0 : b.x - 14, b.y - 6, wide ? innerWidth : b.width + 28, (e.id === 'top' ? 2000 : b.height) + 26]; });
    const key = JSON.stringify([above, panel, rects]); if (key === last) return; last = key;
    void call('fit', above + panel + 20, rects);
  });
}
/** The pill has three sizes: a word at rest, a text box when you come near, and the current step while it works. */
let size = 'ask', near = false, focused = false, shrink, nap;
function resize() {
  const want = view || near || focused || (input.value && !mic.on) ? 'ask' : status === 'idle' && !mic.on ? 'rest' : 'live';
  $('bar').classList.toggle('live', status !== 'idle' || mic.on);
  if (want === size && last) return;
  const bar = $('bar'), from = bar.offsetWidth; size = want; bar.dataset.size = want; shell.classList.toggle('small', want !== 'ask');
  if (want === 'ask') grow();
  const to = bar.offsetWidth;
  if (!calm && from !== to) { moving = 1; gsap.fromTo(bar, { width: from }, { width: to, duration: 0.24, ease: 'power3.out', clearProps: 'width', onComplete: () => { moving = 0; fit(); } }); }
  fit();
}
function later(ms = 900) { clearTimeout(shrink); shrink = setTimeout(resize, ms); }
function awake() { clearTimeout(nap); shell.classList.remove('asleep'); if (robot.mood === 'sleeping') feel(); nap = setTimeout(() => { if (status === 'idle' && !mic.on && !view && size === 'rest' && $('caption').hidden) { robot.set('sleeping'); shell.classList.add('asleep'); fit(); } }, 120_000); }
shell.addEventListener('pointerenter', () => { near = true; clearTimeout(shrink); awake(); resize(); });
shell.addEventListener('pointerleave', () => { near = false; later(); });
addEventListener('focusin', () => { focused = true; clearTimeout(shrink); awake(); resize(); }); addEventListener('focus', () => { focused = true; awake(); resize(); }); addEventListener('blur', () => { focused = false; later(300); });

// ---- What the robot shows. It always follows something that really happened. ----
let feeling, heard = 0;
const dozing = () => state.settings.wakeWord && mic.on && Date.now() > heard;
function hear(ms = 12_000) { heard = Date.now() + ms; if (status === 'idle') { showStatus(); feel(); } setTimeout(() => { if (status === 'idle' && dozing()) { showStatus(); feel(); } }, ms + 50); }
function feel(mood, ms) {
  clearTimeout(feeling);
  robot.set(mood ?? { approval: 'warning', paused: 'idle', analyzing: 'reading', working: speechSynthesis.speaking ? 'speaking' : 'thinking', idle: speechSynthesis.speaking ? 'speaking' : mic.on && !dozing() ? 'listening' : 'idle' }[status], mood === 'listening');
  if (ms) feeling = setTimeout(() => feel(), ms);
}
const appear = target => { if (!calm) gsap.fromTo(target, { opacity: 0, y: 8 }, { opacity: 1, y: 0, duration: 0.18, clearProps: 'all' }); };
function caption(text, error = false) {
  $('caption-text').textContent = text; $('caption').classList.toggle('error', error);
  const was = $('caption').hidden; $('caption').hidden = !text;
  if (was && text) appear('#caption');
  if (text) $('caption').scrollTop = 1e6;
  fit();
}
function showError(message) { caption(message, true); }
function setStatus(text) { if ($('status').textContent !== text) { $('status').textContent = text; $('status').title = text; fit(); } }

/** Words for how the last task ended. Only a checked result is called completed. */
const RESULTS = { done: ['Task completed', 'good'], failed: ['Task failed', 'bad'], partly: ['Partly done', 'bad'], unconfirmed: ['Not confirmed', 'you'], waiting: ['Needs your answer', 'you'], stopped: ['Stopped', ''] };
function showStatus(reason = '') {
  shell.dataset.status = status;
  const idle = status === 'idle', [word, tone] = { idle: mic.on ? [dozing() ? 'Say “NoDive”' : 'Listening', 'busy'] : result ? RESULTS[result] : ['Ready', ''], working: ['AI working', 'busy'], analyzing: ['Analyzing screen', 'busy'], paused: busyUser ? ['Human control', 'you'] : ['Ready to resume', 'you'], approval: ['Waiting for approval', 'you'] }[status];
  $('state').dataset.tone = tone; $('state').lastElementChild.textContent = word;
  $('stop').hidden = idle; $('pause').hidden = status !== 'working' && status !== 'analyzing'; $('resume').hidden = status !== 'paused'; $('mic').hidden = !idle && !mic.on;
  $('chip').hidden = !idle || !!view || state.settings.mode === 'drive';
  input.placeholder = idle ? (mic.on ? 'Listening' : 'Tell me what to do') : 'Change or add something';
  setStatus({ idle: word, working: step || 'Understanding your request', analyzing: 'Analyzing the screen', paused: busyUser ? 'You have control' : 'Ready to resume', approval: 'Waiting for approval' }[status]);
  facts(); resize();
}
setInterval(() => { if (mic.on && status === 'idle' && mic.level > 0.01) void call('level', mic.level); }, 80);
function facts() { $('facts').textContent = [status !== 'idle' && app ? `In ${app}` : '', usage && usage.input + usage.output ? `${(usage.input + usage.output).toLocaleString()} tokens used` : ''].filter(Boolean).join('. '); }
function micChanged(live) { $('mic').setAttribute('aria-pressed', live); $('mic').setAttribute('aria-label', live ? 'Turn the microphone off' : 'Turn the microphone on'); $('mic').title = live ? 'Listening. Click to mute.' : 'Talk'; if (!live) { speaker.silence(); input.value = ''; } awake(); showStatus(); if (status === 'idle') feel(); }
setInterval(() => { if (status !== 'idle' && started) { const s = Math.floor((Date.now() - started) / 1000); $('clock').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; } }, 500);

function showStep(s) {
  let e = steps.get(s.id);
  if (!e) {
    const li = document.createElement('li'), dot = document.createElement('i'); dot.innerHTML = CHECK; // a fixed string, never model text
    li.append(dot, document.createElement('div'), document.createElement('em')); $('steps').append(li);
    steps.set(s.id, e = { li, from: 0 });
  }
  const { li } = e, waiting = s.state === 'running' && status === 'approval';
  if (s.state === 'running' && !e.from) e.from = Date.now();
  li.className = waiting ? 'waiting' : s.by === 'user' ? 'ok you' : s.state;
  const b = document.createElement('b'); b.textContent = s.label; li.children[1].replaceChildren(b);
  if (s.note) { const n = document.createElement('small'); n.textContent = s.note; li.children[1].append(n); }
  li.children[2].replaceChildren(s.by === 'user' ? 'by you' : s.state === 'ok' || s.state === 'failed' ? `${((Date.now() - (e.from || Date.now())) / 1000).toFixed(1)} s` : waiting ? 'needs you' : '');
  if (s.state === 'pending') { const c = document.createElement('button'); c.textContent = 'Cancel'; c.onclick = () => { c.disabled = true; void call('cancelStep', s.id); }; li.children[2].append(c); }
  li.firstChild.title = { pending: 'Waiting', running: 'Running', ok: 'Done', failed: 'Failed', cancelled: 'Cancelled' }[s.state];
  const pane = $('now'); if (pane.scrollHeight - pane.scrollTop - pane.clientHeight < 140) pane.scrollTop = pane.scrollHeight;
  if (s.state === 'running') { feel(moodFor(s.tool, s.label)); step = s.label; if (status === 'working') setStatus(step); }
}
async function send(text) { if (!text.trim()) return; speaker.silence(); input.value = ''; grow(); try { await call('say', text); } catch (e) { showError(e.message); } }
function grow() { input.style.height = 'auto'; input.style.height = `${Math.min(110, input.scrollHeight)}px`; fit(); }

/** Next steps the model proposes. Shown in full, and nothing runs until one is clicked. */
function ideas(list) {
  $('ideas').replaceChildren(...list.map(t => { const b = document.createElement('button'); b.textContent = t; b.onclick = () => send(t); return b; }));
  $('ideas').hidden = !list.length; if (list.length) appear('#ideas'); fit();
}
$('undo').onclick = async () => { try { const r = await call('undo'); caption(r.message); $('undo').hidden = !r.left; } catch (e) { showError(e.message); } };
let lastStep, heldMic = false, planned = [];
/** What was done, by whom, and what shows it. */
function showProof(p, status) {
  const e = $('proof'), [title, , soft, img] = [e.children[0], e.children[1], e.children[2], e.children[3]], worth = p && (p.outcome || p.byUser.length);
  e.hidden = !worth; img.hidden = !p?.image; if (p?.image) img.src = p.image; else img.removeAttribute('src');
  if (!worth) return;
  title.textContent = p.outcome ? RESULTS[p.outcome][0] : status === 'stopped' ? 'Stopped' : 'Result';
  e.children[1].textContent = p.evidence ? `${p.outcome === 'done' ? 'Checked: ' : ''}${p.evidence}` : p.outcome === 'unconfirmed' ? 'The model did not confirm the result on the screen. Please check it yourself.' : '';
  const n = (k, who) => `${k} ${k === 1 ? 'step' : 'steps'} by ${who}`;
  soft.textContent = `${n(p.byNodive, 'NoDive')}, ${n(p.byUser.length, 'you')}.${p.image ? ' The picture shows the screen at the end. It is not saved.' : ''}`;
}
function showPlan(list) {
  planned = list; const done = list.filter(p => p.status === 'done').length, at = Math.min(list.length, done + (list.some(p => p.status === 'active') ? 1 : 0));
  $('plan').hidden = $('count').hidden = !list.length; $('count').textContent = `${at}/${list.length}`; $('count').title = `Stage ${at} of ${list.length}`;
  $('progress').style.width = list.length ? `${Math.max(4, done / list.length * 100)}%` : '0';
  $('plan').replaceChildren(...list.map(p => { const li = document.createElement('li'); li.className = p.status; li.textContent = p.by === 'user' ? `${p.title} (by you)` : p.title; return li; })); fit();
}
const events = {
  user: e => {
    reply = '';
    if (status === 'idle') { $('steps').replaceChildren(); steps.clear(); usage = null; step = ''; result = ''; showPlan([]); showProof(null); started = Date.now(); $('clock').textContent = '0:00'; $('request').textContent = e.text; } else { $('request').textContent += `\n${e.text}`; feel('attention', 900); }
    $('empty').hidden = true; $('task').hidden = false; ideas([]); $('undo').hidden = true; caption('');
    if (view && view !== 'now' && view !== 'welcome') open('now');
  },
  status: e => {
    const was = status; status = e.status; if (status === 'paused' && was !== 'paused') busyUser = true; app = e.app || app; showStatus(e.reason); awake(); if (status === 'paused') feel('attention', 1500); else if (status !== 'idle') feel();
    if (status === 'paused') caption(`${e.reason || 'You took over'}, so you have control. Do as much as you like, then press Resume. I will look at the screen first and carry on with what is left.`); else if (was === 'paused') caption('');
    if (lastStep?.state === 'running') showStep(lastStep); },
  control: e => { busyUser = e.busy; if (status === 'paused') showStatus(); },
  step: e => { app = e.app || app; lastStep = e.step; showStep(e.step); facts(); },
  plan: e => { showPlan(e.steps); if (status === 'working') feel('analyzing'); },
  watching: e => $('bar').classList.toggle('watching', e.on),
  waiting: e => { if (e.on) { setStatus('No connection. Trying again'); feel('confused'); } else { showStatus(); feel(); } },
  head: e => { setStatus(`${e.label}…`); feel('working', 1500); },
  seeing: () => { $('bar').classList.add('seeing'); clearTimeout(events.unsee); events.unsee = setTimeout(() => $('bar').classList.remove('seeing'), 1400); if (robot.mood === 'thinking' || robot.mood === 'working') robot.set('reading'); },
  awake: () => { hear(); feel('excited', 900); caption('Yes? I am listening.'); setTimeout(() => { if ($('caption-text').textContent === 'Yes? I am listening.') caption(''); }, 4000); },
  text: e => { if (!reply && !speechSynthesis.speaking) feel('typing'); reply += e.delta; caption(reply); speaker.add(e.delta); },
  reply: () => { speaker.end(); reply = ''; },
  usage: e => { usage = e.usage; facts(); },
  done: e => {
    result = RESULTS[e.proof?.outcome] ? e.proof.outcome : e.status === 'stopped' ? '' : e.status; lastStep = undefined; showProof(e.proof, e.status); $('count').hidden = true; $('progress').style.width = '0';
    const sure = steps.size || planned.length;
    feel(e.status === 'failed' ? 'error' : e.status !== 'done' ? 'idle' : /\?\s*$/.test(e.summary ?? '') || e.proof?.outcome === 'unconfirmed' ? 'confused' : !sure ? (speechSynthesis.speaking ? 'speaking' : 'success') : steps.size > 6 || Math.random() < 0.25 ? 'excited' : 'success', 3200); showStatus();
    setTimeout(() => { result = ''; showStatus(); }, 6000);
    if (mic.on) hear();
    clearTimeout(events.tidy); events.tidy = setTimeout(() => { if (!near && status === 'idle' && !e.ideas?.length && e.status === 'done') caption(''); }, 14_000); ideas(e.ideas ?? []); $('undo').hidden = !e.undoable;
    if (e.status === 'failed') showError(e.summary);
    else if ($('caption').hidden && e.summary && e.summary !== 'You stopped it') caption(e.summary);
  },
  approval: e => {
    approval = e.approval; $('approval').hidden = !approval;
    if (approval) { $('approval-reason').textContent = approval.reason; $('approval-app').textContent = approval.app ? `In ${approval.app}` : ''; appear('#approval'); if (mic.on) speaker.say('I need your approval for this step.'); }
    fit();
  },
  partial: e => { if (e.text) robot.nod(); if (document.activeElement !== input || !input.dataset.typed) { input.value = e.text; if (size !== 'ask') setStatus(e.text.slice(-46)); else grow(); } },
  notice: e => showError(e.message),
  learning: e => caption(`Learning your voice: ${Math.round(e.share * 100)}%. Keep talking, about anything.`),
  learned: e => { apply(e.state); if (e.error) showError(e.error); else { caption('I know your voice now and follow only you.'); feel('success', 2000); } if (view === 'settings') open('settings'); },
  silence: () => speaker.silence(),
  mute: () => mic.stop(),
  'focus-input': () => { focused = true; awake(); resize(); input.focus(); },
  talk: e => { if (e.on) { hear(600_000); heldMic = !mic.on; if (heldMic) void mic.start(); } else if (heldMic) { heldMic = false; void mic.release(); } },
};
on(e => events[e.type]?.(e));

$('form').onsubmit = e => { e.preventDefault(); void send(input.value); };
input.onkeydown = e => { if (e.key === 'Enter' && !e.shiftKey && !e.isComposing) { e.preventDefault(); input.dataset.typed = ''; void send(input.value); } };
input.oninput = () => { input.dataset.typed = input.value ? '1' : ''; grow(); };
$('mic').onclick = () => mic.toggle();
$('stop').onclick = () => call('stop'); $('pause').onclick = () => call('pause'); $('resume').onclick = () => call('resume'); $('hide').onclick = () => { robot.set('bye', true); setTimeout(() => { void call('hide'); feel(); }, calm ? 0 : 900); };
// The robot opens the panel on a click and carries the window when dragged.
{ const m = $('mascot'); let from = null, moved = false, clicked = 0;
  m.onpointerdown = e => { if (e.button) return; from = [e.screenX, e.screenY]; moved = false; m.setPointerCapture(e.pointerId); void call('drag', 'start'); };
  m.onpointermove = e => { if (from && (moved || Math.hypot(e.screenX - from[0], e.screenY - from[1]) > 4)) { moved = true; void call('drag', 'move'); } };
  m.onpointerup = () => { if (!from) return; from = null; void call('drag', 'end'); clicked = moved ? performance.now() : 0; };
  m.onclick = () => { if (performance.now() - clicked < 300) return; open(view ? null : home()); };
  m.ondblclick = () => call('drag', 'home'); }
$('approve').onclick = () => approval && call('approve', approval.id, true); $('decline').onclick = () => approval && call('approve', approval.id, false);
$('caption-close').onclick = () => caption('');
for (const b of document.querySelectorAll('[data-say]')) b.onclick = () => send(b.dataset.say);
// Text fields need keyboard focus, which the window normally leaves with the user's app.
document.addEventListener('pointerdown', e => { if (e.target.closest('input, textarea, select')) void call('focus'); }, true);

// ---- Views ----
const TITLES = { now: 'NoDive', welcome: 'Welcome to NoDive', history: 'History', settings: 'Settings' };
function open(next) {
  const was = view; view = next;
  $('top').hidden = !view; shell.classList.toggle('open', !!view);
  $('expand').setAttribute('aria-expanded', !!view); $('expand').setAttribute('aria-label', view ? 'Show less' : 'Show more'); $('expand').title = view ? 'Show less' : 'Show more';
  if (view) {
    for (const v of Object.keys(TITLES)) $(v).hidden = v !== view;
    $('title').textContent = TITLES[view]; $('back').hidden = view === 'now' || view === 'welcome'; $('modes').hidden = view !== 'now';
    for (const b of document.querySelectorAll('[data-view]')) { b.setAttribute('aria-current', b.dataset.view === view); b.hidden = view === 'welcome'; }
    if (view === 'settings') void renderSettings($('settings'), state, apply);
    if (view === 'history') void showHistory();
    if (view === 'welcome') welcome(0);
    if (!was) appear('#top');
  }
  resize(); showStatus(); fit();
}
const welcome = n => void renderWelcome($('welcome'), state, n, { onChange: apply, go: welcome, finish: () => open('now') });
const home = () => state.settings.onboarded ? 'now' : 'welcome';
$('expand').onclick = () => open(view ? null : home()); $('chip').onclick = () => open(home()); $('back').onclick = () => open('now');
for (const b of document.querySelectorAll('[data-view]')) b.onclick = () => open(b.dataset.view === view ? 'now' : b.dataset.view);

const radios = [...document.querySelectorAll('[data-mode]')];
const setMode = async mode => { try { apply(await call('set', { mode })); } catch (e) { showError(e.message); } };
for (const b of radios) {
  b.onclick = () => setMode(b.dataset.mode);
  b.onkeydown = e => { const d = { ArrowRight: 1, ArrowDown: 1, ArrowLeft: -1, ArrowUp: -1 }[e.key]; if (!d) return; e.preventDefault(); const n = radios[(radios.indexOf(b) + d + radios.length) % radios.length]; n.focus(); void setMode(n.dataset.mode); };
}

const live = m => [['Voice noticed to first words', m.firstWords], ['Request complete to first decision', m.firstPlan], ['Request complete to first action', m.firstAction], ['Checks the screen', m.frame]].map(([k, ms]) => [k, ms && (ms < 950 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`)]);
async function showHistory() {
  void call('load').then(l => { $('load').textContent = `Using ${l.cpu}% of one processor core and ${l.memory} MB of memory now.`; });
  const { tasks, usage: u, speed: v, apps } = await call('history'), sec = ms => `${(ms / 1000).toFixed(1)} s`;
  $('history-usage').textContent = tasks.length ? `${u.tasks} ${u.tasks === 1 ? 'task' : 'tasks'}, ${(u.input + u.output).toLocaleString()} tokens in total.${apps.length ? ` Recent apps: ${apps.slice(0, 5).join(', ')}.` : ''}` : 'Finished tasks appear here.';
  $('history-speed').replaceChildren(...(v.tasks || Object.keys(v.live).length ? [['Model starts to answer', v.first && sec(v.first)], ['Reads the screen', v.look && sec(v.look)], ['Does one step', v.action && sec(v.action)], ['Whole task', v.total && sec(v.total)], ['Finished', v.tasks && `${v.success}%`], ['Recovered from errors', v.recovered && `${v.recovered}×`]] : []).concat(live(v.live)).filter(x => x[1]).map(([k, t]) => { const d = document.createElement('div'), b = document.createElement('b'); b.textContent = t; d.append(b, k); return d; }));
  $('tasks').replaceChildren(...tasks.map(t => {
    const d = document.createElement('details'), s = document.createElement('summary'), q = document.createElement('span'), w = document.createElement('span'), ul = document.createElement('ul');
    q.textContent = t.request; w.className = 'soft'; w.textContent = `${{ done: 'Done', failed: 'Failed', stopped: 'Stopped', interrupted: 'Cut off', working: 'Running' }[t.status]}, ${new Date(t.started).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })}`;
    s.append(q, w); d.append(s, ul);
    d.ontoggle = async () => { if (!d.open || ul.children.length) return; const list = await call('actions', t.id); const rows = list.map(a => [`${new Date(a.at).toLocaleTimeString()}  ${a.who === 'user' ? 'You: ' : ''}${a.label}${a.app ? ` in ${a.app}` : ''}${a.note ? `. ${a.note}` : ''}`, a.ok]); if (t.summary) rows.push([t.summary, 1]); if (t.evidence && t.evidence !== t.summary) rows.push([`Checked at the end: ${t.evidence}`, 1]); ul.append(...rows.map(([text, ok]) => Object.assign(document.createElement('li'), { textContent: text, className: ok ? '' : 'bad' }))); d.append(Object.assign(document.createElement('button'), { className: 'again', textContent: 'Run again', onclick: () => send(t.request) })); };
    return d;
  }));
}
$('clear-history').onclick = async () => { await call('clearHistory'); await showHistory(); };
$('forget').onclick = async e => { await call('resetMemory'); e.target.textContent = 'Forgotten'; setTimeout(() => { e.target.textContent = 'Forget this conversation'; }, 1500); };

function apply(s) {
  const old = state?.settings, was = old && (old.micId !== s.settings.micId || (old.focusVoice === 'off') !== (s.settings.focusVoice === 'off')); state = s; setTheme(s.settings.theme);
  if (was && mic.on) { mic.stop(); void mic.start(); }
  for (const [k, v] of [['--caption-text', s.settings.captionText], ['--caption-bg', s.settings.captionBg]]) if (v) document.documentElement.style.setProperty(k, v); else document.documentElement.style.removeProperty(k);
  const m = s.settings.mode, i = Object.keys(MODES).indexOf(m);
  for (const b of radios) { b.setAttribute('aria-checked', b.dataset.mode === m); b.tabIndex = b.dataset.mode === m ? 0 : -1; }
  $('thumb').style.translate = `${i * 100}% 0`; $('mode-note').textContent = MODES[m][1]; $('chip').textContent = MODES[m][0];
  showStatus();
}
addEventListener('learn-voice', async () => { try { if (!mic.on) await mic.start(); if (!mic.on) return; await call('learnVoice'); hear(60_000); caption('Talk normally for about ten seconds, at your usual distance. Read any text aloud.'); } catch (e) { showError(e.message); } });
const first = await call('state'); status = first.status; apply(first);
speechSynthesis.getVoices(); // loads the list for later
open(state.settings.onboarded ? null : 'welcome');
for (const id of ['bar', 'caption', 'approval', 'ideas']) new ResizeObserver(fit).observe($(id));
document.fonts.ready.then(fit); awake(); if (state.settings.onboarded) later(6000);
if (first.recovered) { caption('I was closed before finishing your last task. I can check what is done and carry on.'); ideas([`Carry on with this: ${first.recovered.request}`]); $('ideas').firstChild.onclick = () => { ideas([]); void call('carryOn').catch(e => showError(e.message)); }; }
if (state.settings.wakeWord && state.settings.onboarded) void mic.start();
window.robot = robot;
