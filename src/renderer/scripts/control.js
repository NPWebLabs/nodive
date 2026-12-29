import { renderSettings, renderWelcome } from './settings.js';
import { setTheme } from './theme.js';

const { call, on } = window.dive, $ = id => document.getElementById(id);
const el = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids); return e; };
const ACCESS = [['mayPointer', 'Mouse and keyboard'], ['mayApps', 'Apps and windows'], ['mayWeb', 'Web pages'], ['mayRead', 'Read files'], ['mayFiles', 'Change files']];
const RESULTS = { done: ['Task completed', 'good'], failed: ['Task failed', 'bad'], partly: ['Partly done', 'bad'], unconfirmed: ['Not confirmed', 'you'], waiting: ['Needs your answer', 'you'], stopped: ['Stopped', ''] };
const MODES = { preview: 'Shows where it would act. Nothing is clicked or typed.', guide: 'Points and explains. You do the clicking.', background: 'Works in the app while your pointer stays free. Buttons, empty fields and scrolling only.', drive: 'Uses your mouse and keyboard. Move the mouse to take over.' };
let state, view = 'live', app = '', usage = null, started = 0, learning = null, settings, status = 'idle', listening = false, busyUser = true, result = '', approval = null, reply = null, steps = new Map();

const fail = e => line(e.message, 'note');
const run = (...a) => call(...a).catch(fail);
function line(text, cls = '') {
  $('hint')?.remove();
  const p = el('p', { textContent: text, className: cls }); $('lines').append(p);
  while ($('lines').children.length > 200) $('lines').firstChild.remove();
  $('lines').scrollTop = 1e6; return p;
}
function show() {
  const [word, tone] = { idle: listening ? ['Listening', 'busy'] : RESULTS[result] ?? ['Ready', ''], working: ['AI working', 'busy'], analyzing: ['Analyzing screen', 'busy'], paused: busyUser ? ['Human control', 'you'] : ['Ready to resume', 'you'], approval: ['Waiting for approval', 'you'] }[status];
  $('state').dataset.tone = tone; $('state').lastElementChild.textContent = word;
  $('stop').hidden = status === 'idle'; $('resume').hidden = status !== 'paused'; $('take').hidden = status !== 'working' && status !== 'analyzing';
  $('mic').setAttribute('aria-pressed', listening); $('mic').textContent = listening ? 'Listening. Turn off' : 'Turn microphone on';
}
function ask(a) {
  approval = a; $('approval').hidden = !a; if (!a) return;
  const start = a.kind === 'start';
  $('approval-title').textContent = start ? 'Start this task?' : a.kind === 'access' ? 'Allow this?' : 'Approve this step?';
  $('approval-reason').textContent = a.reason; $('approval-plan').replaceChildren(...(a.plan ?? []).map(t => el('li', { textContent: t })));
  $('approval-app').textContent = start ? `Nothing has been clicked, typed or opened yet.${listening && settings.voiceStart ? ' Say “yes” or “no”, or click.' : ''}` : a.app ? `In ${a.app}` : '';
  $('approve').textContent = start ? 'Start' : a.kind === 'access' ? 'Allow for this task' : 'Approve'; $('decline').textContent = start ? 'Do not start' : 'Decline';
}
function plan(list) { $('plan').hidden = !list.length; $('plan').replaceChildren(...list.map(p => el('li', { className: p.status, textContent: p.by === 'user' ? `${p.title} (by you)` : p.title }))); }
function step(s) {
  let e = steps.get(s.id); if (!e) { e = el('li', {}, el('span'), el('em')); steps.set(s.id, e); $('steps').append(e); }
  $('no-steps').hidden = true; e.className = s.by === 'user' ? 'ok you' : s.state;
  e.firstChild.textContent = s.note && s.state !== 'ok' ? `${s.label}. ${s.note}` : s.label;
  e.lastChild.textContent = s.by === 'user' ? 'by you' : { pending: 'next', running: 'now', ok: 'done', failed: 'failed', cancelled: 'not done' }[s.state];
}
function rules() {
  $('access').replaceChildren(...ACCESS.map(([key, name]) => el('div', { className: 'permit' }, el('span', { textContent: name }), (() => {
    const group = el('div'); group.setAttribute('role', 'radiogroup'); group.setAttribute('aria-label', name);
    for (const [v, t] of [['off', 'Off'], ['ask', 'Ask'], ['allow', 'Allow']]) { const b = el('button', { textContent: t, onclick: () => run('set', { [key]: v }) }); b.dataset.v = v; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', settings[key] === v); group.append(b); }
    return group;
  })())));
  $('askStart').checked = settings.askStart; $('voiceStart').checked = settings.voiceStart; $('voiceStart').disabled = !settings.askStart; $('every').checked = settings.approval === 'every';
}
async function speed() {
  const { speed: v } = await call('history'), t = ms => ms ? ms < 950 ? `${Math.round(ms)} ms` : `${(ms / 1000).toFixed(1)} s` : '';
  const rows = [['Model starts to answer', t(v.first)], ['Looks at the screen', t(v.look)], ['Does one step', t(v.action)], ['Request to first action', t(v.live.firstAction)], ['Whole task', t(v.total)], ['Finished', v.tasks ? `${v.success}%` : '']].filter(r => r[1]);
  $('speed').replaceChildren(...(rows.length ? rows.flatMap(([k, x]) => [el('dt', { textContent: k }), el('dd', { textContent: x })]) : [el('dt', { textContent: 'Measured after your first task.' })]));
}
function apply(s) {
  state = s; settings = s.settings; setTheme(settings.theme); rules();
  for (const b of document.querySelectorAll('[data-mode]')) { b.setAttribute('aria-checked', b.dataset.mode === settings.mode); b.onclick = () => run('set', { mode: b.dataset.mode }); }
  $('mode-note').textContent = MODES[settings.mode];
}
function facts() { $('facts').textContent = [status !== 'idle' && app ? `In ${app}` : '', usage && usage.input + usage.output ? `${(usage.input + usage.output).toLocaleString()} tokens used` : ''].filter(Boolean).join('. '); }
setInterval(() => { if (status !== 'idle' && started) { const s = Math.floor((Date.now() - started) / 1000); $('clock').textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`; } }, 500);
/** Next steps the model proposes. Nothing runs until one is clicked. */
function ideas(list, go = t => run('say', t)) { $('ideas').hidden = !list.length; $('ideas').replaceChildren(...list.map(t => el('button', { textContent: t, onclick: () => { ideas([]); void go(t); } }))); }
/** What was done, by whom, and what shows it. */
function showProof(e) {
  const box = $('proof'), [title, why, who, img] = box.children, p = e?.proof; box.hidden = !e || (!p?.outcome && !p?.byUser.length && !e.summary); if (box.hidden) return;
  title.textContent = RESULTS[p?.outcome || e.status]?.[0] ?? 'Result';
  why.textContent = p?.evidence ? `${p.outcome === 'done' ? 'Checked: ' : ''}${p.evidence}` : p?.outcome === 'unconfirmed' ? 'The model did not confirm the result on the screen. Please check it yourself.' : e.summary ?? '';
  const n = (k, by) => `${k} ${k === 1 ? 'step' : 'steps'} by ${by}`;
  who.textContent = p?.outcome || p?.byUser.length ? `${n(p.byNodive, 'NoDive')}, ${n(p.byUser.length, 'you')}.${p.image ? ' The picture shows the screen at the end. It is not saved.' : ''}` : '';
  img.hidden = !p?.image; if (p?.image) img.src = p.image; else img.removeAttribute('src');
}

const events = {
  user: e => { if (status === 'idle') { steps.clear(); $('steps').replaceChildren(); $('no-steps').hidden = false; plan([]); showProof(null); result = ''; usage = null; started = Date.now(); $('clock').textContent = '0:00'; } ideas([]); $('undo').hidden = true; reply = null; line(e.text, 'me'); if (view === 'history') open('live'); },
  status: e => { if (e.status === 'paused' && status !== 'paused') { busyUser = true; line(`${e.reason || 'You took over'}. You have control. Press Resume when it should go on.`, 'note'); } status = e.status; app = e.app || app; show(); facts(); },
  control: e => { busyUser = e.busy; show(); },
  text: e => { reply ??= line(''); reply.textContent += e.delta; $('lines').scrollTop = 1e6; },
  reply: () => { reply = null; },
  partial: e => { $('partial').hidden = !e.text; $('partial').textContent = e.text; },
  plan: e => plan(e.steps), step: e => { app = e.app || app; step(e.step); facts(); }, usage: e => { usage = e.usage; facts(); }, approval: e => ask(e.approval),
  decision: e => line(`${e.ok ? 'You allowed' : 'You declined'}${e.how === 'voice' ? ' by voice' : ''}: ${e.reason}`, 'note'),
  'needs-click': () => line('This one needs a click. Only the start of a task can be approved by voice.', 'note'),
  done: e => { reply = null; result = RESULTS[e.proof?.outcome] ? e.proof.outcome : e.status; showProof(e); if (e.status === 'failed' && $('lines').lastElementChild?.textContent.trim() !== e.summary.trim()) line(e.summary, 'note'); ideas(e.ideas ?? []); $('undo').hidden = !e.undoable; show(); void speed(); },
  listening: e => { listening = e.on; show(); if (approval) ask(approval); }, state: e => apply(e.state), learned: e => { learning = null; apply(e.state); line(e.error || 'I know your voice now and follow only you.', 'note'); if (view === 'settings') open('settings'); },
  learning: e => { learning ??= line('', 'note'); learning.textContent = `Learning your voice: ${Math.round(e.share * 100)}%. Keep talking, about anything.`; },
  waiting: e => { if (e.on) line('No connection. Trying again.', 'note'); }, 'focus-input': () => { open('live'); $('input').focus(); },
  look: e => { $('look').src = e.image; $('look').hidden = false; $('look-note').textContent = `${new Date(e.at).toLocaleTimeString()}. Sent to your model, not saved.`; },
  notice: e => line(e.message, 'note'),
};
on(e => events[e.type]?.(e));

$('form').onsubmit = e => { e.preventDefault(); const t = $('input').value.trim(); if (!t) return; $('input').value = ''; void run('say', t); };
$('mic').onclick = () => run('toggleMic'); $('stop').onclick = () => run('stop'); $('take').onclick = () => run('pause'); $('resume').onclick = () => run('resume');
$('approve').onclick = () => approval && run('approve', approval.id, true); $('decline').onclick = () => approval && run('approve', approval.id, false);
$('askStart').onchange = e => run('set', { askStart: e.target.checked }); $('voiceStart').onchange = e => run('set', { voiceStart: e.target.checked }); $('every').onchange = e => run('set', { approval: e.target.checked ? 'every' : 'sensitive' });

$('test-speed').onclick = async e => {
  e.target.disabled = true; $('test-result').textContent = 'Testing. This takes up to a minute.';
  try {
    const all = await call('testSpeed'), name = { minimal: 'Minimal', low: 'Low' }, best = all.filter(r => r.runs && r.right === r.runs).sort((a, b) => a.ms - b.ms)[0];
    $('test-result').textContent = `Time to decide on a click: ${all.map(r => r.runs ? `${name[r.effort]} thinking ${(r.ms / 1000).toFixed(1)} s, ${r.right} of ${r.runs} on target` : `${name[r.effort]} thinking gave no click`).join('. ')}.${best && best.effort !== settings.effort ? ` ${name[best.effort]} was faster. You can choose it under Settings, Thinking.` : ''}`;
  } catch (err) { $('test-result').textContent = err.message; }
  e.target.disabled = false;
};

$('undo').onclick = async () => { try { const r = await call('undo'); line(r.message, 'note'); $('undo').hidden = !r.left; } catch (e) { fail(e); } };

// ---- Views ----
function open(next) {
  view = next; for (const v of ['live', 'history', 'settings', 'welcome']) $(v).hidden = v !== view;
  $('tabs').hidden = view === 'welcome'; for (const b of document.querySelectorAll('[data-view]')) b.setAttribute('aria-current', b.dataset.view === view);
  if (view === 'settings') void renderSettings($('settings'), state, apply);
  if (view === 'history') void showHistory();
  if (view === 'welcome') welcome(0);
}
const welcome = n => void renderWelcome($('welcome'), state, n, { onChange: apply, go: welcome, finish: () => open('live') });
for (const b of document.querySelectorAll('[data-view]')) b.onclick = () => open(b.dataset.view);

const live = m => [['Voice noticed to first words', m.firstWords], ['Request complete to first decision', m.firstPlan], ['Request complete to first action', m.firstAction], ['Checks the screen', m.frame]].map(([k, ms]) => [k, ms && (ms < 950 ? `${ms} ms` : `${(ms / 1000).toFixed(1)} s`)]);
async function showHistory() {
  void call('load').then(l => { $('load').textContent = `Using ${l.cpu}% of one processor core and ${l.memory} MB of memory now.`; });
  const { tasks, usage: u, speed: v, apps } = await call('history'), sec = ms => `${(ms / 1000).toFixed(1)} s`;
  $('history-usage').textContent = tasks.length ? `${u.tasks} ${u.tasks === 1 ? 'task' : 'tasks'}, ${(u.input + u.output).toLocaleString()} tokens in total.${apps.length ? ` Recent apps: ${apps.slice(0, 5).join(', ')}.` : ''}` : 'Finished tasks appear here.';
  $('history-speed').replaceChildren(...[['Model starts to answer', v.first && sec(v.first)], ['Reads the screen', v.look && sec(v.look)], ['Does one step', v.action && sec(v.action)], ['Whole task', v.total && sec(v.total)], ['Finished', v.tasks && `${v.success}%`], ['Recovered from errors', v.recovered && `${v.recovered}×`], ...live(v.live)].filter(x => x[1]).map(([k, t]) => el('div', {}, el('b', { textContent: t }), k)));
  $('tasks').replaceChildren(...tasks.map(t => {
    const ul = el('ul'), when = new Date(t.started).toLocaleString([], { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' });
    const d = el('details', {}, el('summary', {}, el('span', { textContent: t.request }), el('span', { className: 'soft', textContent: `${{ done: 'Done', failed: 'Failed', stopped: 'Stopped', interrupted: 'Cut off', working: 'Running' }[t.status]}, ${when}` })), ul);
    d.ontoggle = async () => {
      if (!d.open || ul.children.length) return;
      const rows = (await call('actions', t.id)).map(a => [`${new Date(a.at).toLocaleTimeString()}  ${a.who === 'user' ? 'You: ' : ''}${a.label}${a.app ? ` in ${a.app}` : ''}${a.note ? `. ${a.note}` : ''}`, a.ok]);
      if (t.summary) rows.push([t.summary, 1]); if (t.evidence && t.evidence !== t.summary) rows.push([`Checked at the end: ${t.evidence}`, 1]);
      ul.append(...rows.map(([textContent, ok]) => el('li', { textContent, className: ok ? '' : 'bad' }))); d.append(el('button', { className: 'again', textContent: 'Run again', onclick: () => run('say', t.request) }));
    };
    return d;
  }));
}
$('clear-history').onclick = async () => { await call('clearHistory'); await showHistory(); };
$('forget').onclick = async e => { await call('resetMemory'); e.target.textContent = 'Forgotten'; setTimeout(() => { e.target.textContent = 'Forget this conversation'; }, 1500); };

const first = await call('state'); status = first.status; listening = first.listening; apply(first);
const t = await call('task');
if (t.objective && status !== 'idle') { line([t.objective, ...t.changes].join('\n'), 'me'); t.completed.forEach((s, i) => step({ id: `old-${i}`, label: s.label, by: s.by, state: s.ok ? 'ok' : 'failed' })); plan(t.pending.map(title => ({ title, status: 'pending' }))); }
ask(first.approval); show(); void speed();
if (!settings.onboarded) open('welcome');
else if (first.recovered) { line('NoDive was closed before finishing your last task. It can check what is done and carry on.', 'note'); ideas([`Carry on with this: ${first.recovered.request}`], () => run('carryOn')); }
speechSynthesis.getVoices(); // loads the list for the settings
