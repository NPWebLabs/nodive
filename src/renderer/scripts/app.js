import gsap from 'gsap';
import { setTheme } from './theme.js';
import { Microphone, Speaker } from './voice.js';
import { createMascot, moodFor } from './mascot.js';

// The agent on the screen: the robot and one line of status. It listens and works. Everything to read or set is in NoDive Control.
const { call, on } = window.dive, $ = id => document.getElementById(id);
const shell = $('shell'), calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
let state, status = 'idle', result = '', step = '', planned = [], busyUser = true, acted = 0;

const mic = new Microphone(on => { void call('listening', on); micChanged(on); }, m => { void call('report', m); }, () => state.settings.micId, () => state.settings.focusVoice !== 'off');
const speaker = new Speaker(() => ({ enabled: state.settings.speakReplies && mic.on, voice: state.settings.voice, rate: state.settings.voiceRate }), { start: () => robot.set('speaking', true), word: () => robot.word(), end: () => feel() });
const robot = createMascot($('mascot'));
setInterval(() => robot.level(mic.level), 50);

// The window is only as big as what it shows, and only the visible parts of it take clicks.
let queued = 0, last = '';
function fit() {
  cancelAnimationFrame(queued);
  queued = requestAnimationFrame(() => {
    const parts = [...shell.children].filter(e => !e.hidden), height = parts.reduce((n, e) => n + e.offsetHeight + 8, 20);
    const rects = parts.map(e => { const b = e.getBoundingClientRect(); return e.id === 'mascot' ? [b.x, b.y, b.width, b.height] : [b.x - 14, b.y - 6, b.width + 28, b.height + 26]; });
    const key = JSON.stringify([height, rects]); if (key === last) return; last = key;
    void call('fit', height, rects);
  });
}
/** Come near and the rest of the buttons appear. */
let shrink, nap;
function awake() { clearTimeout(nap); shell.classList.remove('asleep'); if (robot.mood === 'sleeping') feel(); nap = setTimeout(() => { if (status === 'idle' && !mic.on && !shell.classList.contains('near')) { robot.set('sleeping'); shell.classList.add('asleep'); fit(); } }, 120_000); }
shell.addEventListener('pointerenter', () => { clearTimeout(shrink); shell.classList.add('near'); awake(); fit(); });
shell.addEventListener('pointerleave', () => { shrink = setTimeout(() => { shell.classList.remove('near'); fit(); }, 900); });

// ---- What the robot shows. It always follows something that really happened. ----
let feeling, heard = 0, told;
const dozing = () => state.settings.wakeWord && mic.on && Date.now() > heard;
function hear(ms = 12_000) { heard = Date.now() + ms; if (status === 'idle') { showStatus(); feel(); } setTimeout(() => { if (status === 'idle' && dozing()) { showStatus(); feel(); } }, ms + 50); }
function feel(mood, ms) {
  clearTimeout(feeling);
  robot.set(mood ?? { approval: 'warning', paused: 'idle', analyzing: 'reading', working: speechSynthesis.speaking ? 'speaking' : 'thinking', idle: speechSynthesis.speaking ? 'speaking' : mic.on && !dozing() ? 'listening' : 'idle' }[status], mood === 'listening');
  if (ms) feeling = setTimeout(() => feel(), ms);
}
function setStatus(text) { if ($('status').textContent !== text) { $('status').textContent = $('status').title = text; fit(); } }
/** Something the user should know. One line here, in full in NoDive Control. */
function tell(text, ms = 6000) { clearTimeout(told); awake(); setStatus(text); told = setTimeout(() => { told = undefined; showStatus(); }, ms); }

/** Words for how the last task ended. Only a checked result is called completed. */
const RESULTS = { done: 'Task completed', failed: 'Task failed', partly: 'Partly done', unconfirmed: 'Not confirmed', waiting: 'Needs your answer', stopped: 'Stopped' };
function showStatus() {
  shell.dataset.status = status;
  const idle = status === 'idle';
  $('stop').hidden = idle; $('pause').hidden = status !== 'working' && status !== 'analyzing'; $('resume').hidden = status !== 'paused'; $('mic').hidden = !idle && !mic.on;
  $('bar').classList.toggle('live', !idle || mic.on);
  if (idle && told) return fit();
  setStatus({ idle: RESULTS[result] ?? (mic.on ? dozing() ? 'Say “NoDive”' : 'Listening' : 'Ready'), working: step || 'Working', analyzing: 'Analyzing the screen', paused: busyUser ? 'You have control' : 'Ready to resume', approval: 'Click needed in NoDive Control' }[status]);
  fit();
}
setInterval(() => { if (mic.on && status === 'idle' && mic.level > 0.01) void call('level', mic.level); }, 80);
function micChanged(live) { $('mic').setAttribute('aria-pressed', live); $('mic').setAttribute('aria-label', live ? 'Turn the microphone off' : 'Turn the microphone on'); $('mic').title = live ? 'Listening. Click to mute.' : 'Talk'; $('mascot').title = live ? 'Click to stop listening, drag to move' : 'Click to talk, drag to move'; if (!live) speaker.silence(); result = ''; awake(); showStatus(); if (status === 'idle') feel(); }
function showPlan(list) {
  planned = list; const done = list.filter(p => p.status === 'done').length, at = Math.min(list.length, done + (list.some(p => p.status === 'active') ? 1 : 0));
  $('count').hidden = !list.length; $('count').textContent = `${at}/${list.length}`; $('count').title = `Stage ${at} of ${list.length}`;
  $('progress').style.width = list.length ? `${Math.max(4, done / list.length * 100)}%` : '0'; fit();
}

let heldMic = false;
const events = {
  user: () => { clearTimeout(told); told = undefined; speaker.silence(); if (status === 'idle') { step = ''; result = ''; acted = 0; showPlan([]); } else feel('attention', 900); },
  status: e => { if (e.status === 'paused' && status !== 'paused') busyUser = true; status = e.status; showStatus(); awake(); if (status === 'paused') feel('attention', 1500); else if (status !== 'idle') feel(); },
  control: e => { busyUser = e.busy; if (status === 'paused') showStatus(); },
  step: ({ step: s }) => { if (s.state !== 'running') return; acted++; step = s.label; feel(moodFor(s.tool, s.label)); if (status === 'working') showStatus(); },
  plan: e => { showPlan(e.steps); if (status === 'working') feel('analyzing'); },
  watching: e => $('bar').classList.toggle('watching', e.on),
  waiting: e => { if (e.on) { setStatus('No connection. Trying again'); feel('confused'); } else { showStatus(); feel(); } },
  head: e => { setStatus(`${e.label}…`); feel('working', 1500); },
  seeing: () => { $('bar').classList.add('seeing'); clearTimeout(events.unsee); events.unsee = setTimeout(() => $('bar').classList.remove('seeing'), 1400); if (robot.mood === 'thinking' || robot.mood === 'working') robot.set('reading'); },
  awake: () => { hear(); feel('excited', 900); tell('Yes?', 4000); },
  text: e => { if (!speechSynthesis.speaking) feel('typing'); speaker.add(e.delta); },
  reply: () => speaker.end(),
  done: e => {
    const p = e.proof?.outcome; result = RESULTS[p] ? p : e.status === 'done' && !acted && !planned.length ? '' : e.status; $('count').hidden = true; $('progress').style.width = '0';
    feel(e.status === 'failed' ? 'error' : e.status !== 'done' ? 'idle' : /\?\s*$/.test(e.summary ?? '') || p === 'unconfirmed' ? 'confused' : !acted ? (speechSynthesis.speaking ? 'speaking' : 'success') : acted > 6 || Math.random() < 0.25 ? 'excited' : 'success', 3200); showStatus();
    clearTimeout(events.tidy); events.tidy = setTimeout(() => { result = ''; showStatus(); }, 6000);
    if (mic.on) hear();
  },
  approval: e => { if (e.approval && mic.on) speaker.say(e.approval.kind === 'start' && state.settings.voiceStart ? 'I am ready. May I?' : 'I need a click from you for this.'); },
  partial: e => { if (!e.text) return; robot.nod(); if (status === 'idle') setStatus(e.text.slice(-46)); },
  'needs-click': () => speaker.silence(),
  state: e => apply(e.state),
  notice: e => { tell(e.message); if (status === 'idle') feel('error', 2500); },
  learned: e => { apply(e.state); if (!e.error) feel('success', 2000); },
  'learn-voice': async () => { if (!mic.on) await mic.start(); if (!mic.on) return; hear(60_000); call('learnVoice').catch(e => call('report', e.message)); },
  silence: () => speaker.silence(),
  mute: () => mic.stop(),
  'toggle-mic': () => mic.toggle(),
  talk: e => { if (e.on) { hear(600_000); heldMic = !mic.on; if (heldMic) void mic.start(); } else if (heldMic) { heldMic = false; void mic.release(); } },
};
on(e => events[e.type]?.(e));

$('mic').onclick = () => mic.toggle(); $('open-control').onclick = () => call('openControl');
$('stop').onclick = () => call('stop'); $('pause').onclick = () => call('pause'); $('resume').onclick = () => call('resume'); $('hide').onclick = () => { robot.set('bye', true); setTimeout(() => { void call('hide'); feel(); }, calm ? 0 : 900); };
// A click on the robot starts or ends listening. Dragging carries the window.
{ const m = $('mascot'); let from = null, moved = false, dropped = 0;
  m.onpointerdown = e => { if (e.button) return; from = [e.screenX, e.screenY]; moved = false; m.setPointerCapture(e.pointerId); void call('drag', 'start'); };
  m.onpointermove = e => { if (from && (moved || Math.hypot(e.screenX - from[0], e.screenY - from[1]) > 4)) { moved = true; void call('drag', 'move'); } };
  m.onpointerup = () => { if (!from) return; from = null; void call('drag', 'end'); dropped = moved ? performance.now() : 0; };
  m.onclick = () => { if (performance.now() - dropped >= 300) void mic.toggle(); };
  m.ondblclick = () => call('drag', 'home'); }

function apply(s) {
  const old = state?.settings, again = old && (old.micId !== s.settings.micId || (old.focusVoice === 'off') !== (s.settings.focusVoice === 'off')); state = s; setTheme(s.settings.theme);
  if (again && mic.on) { mic.stop(); void mic.start(); }
  showStatus();
}
const first = await call('state'); status = first.status; apply(first);
speechSynthesis.getVoices(); // loads the list for later
if (!calm) gsap.from('#bar', { opacity: 0, y: 6, duration: 0.25, clearProps: 'all' });
for (const id of ['bar', 'mascot']) new ResizeObserver(fit).observe($(id));
document.fonts.ready.then(fit); awake();
if (state.settings.wakeWord && state.settings.onboarded) void mic.start();
window.robot = robot;
