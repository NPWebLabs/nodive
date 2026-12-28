const { call } = window.dive;
const h = (tag, props = {}, ...kids) => { const e = Object.assign(document.createElement(tag), props); e.append(...kids.filter(k => k != null)); return e; };

/** Controls shared by Settings and the welcome steps. Every change is saved as soon as it is made. */
function controls(state, o) {
  const s = state.settings, preset = state.providers.find(p => p.id === s.provider);
  const result = h('p', { className: 'result', role: 'status' });
  const say = (text, kind = '') => { result.textContent = text; result.className = `result ${kind}`; };
  const save = async patch => { try { const st = await call('set', patch); o.onChange(st); return st; } catch (e) { say(e.message, 'bad'); o.top(); return null; } };
  const field = (label, input) => h('label', {}, h('span', { textContent: label }), input);
  const text = (key, label, props = {}) => field(label, h('input', { value: s[key], onchange: e => save({ [key]: e.target.value.trim() }), ...props }));
  const area = (key, label, props = {}) => field(label, h('textarea', { value: s[key], onchange: e => save({ [key]: e.target.value }), ...props }));
  const pick = (key, label, options, after) => field(label, h('select', { onchange: async e => { const st = await save({ [key]: e.target.value }); if (st && after) await o.again(st); } }, ...options.map(([value, name]) => h('option', { value, textContent: name, selected: s[key] === value }))));
  const check = (key, label, note, after) => h('label', { className: 'check' }, h('input', { type: 'checkbox', checked: s[key], onchange: async e => { const st = await save({ [key]: e.target.checked }); if (st && after) await o.again(st); } }), h('span', {}, label, note ? h('small', { textContent: note }) : null));
  const range = (key, label, min, max, step) => field(label, h('input', { type: 'range', min, max, step, value: s[key], onchange: e => save({ [key]: Number(e.target.value) }) }));
  const secret = (id, label, link) => {
    const input = h('input', { type: 'password', autocomplete: 'off', spellcheck: false, placeholder: state.keys[id] ? 'Saved. Paste a new key to replace it.' : 'Paste your key' });
    const store = async key => { try { await o.again(await call('setKey', id, key)); } catch (e) { say(e.message, 'bad'); } };
    return h('div', { className: 'stack', style: 'gap:2px' }, field(label, h('div', { className: 'fields' }, input, h('button', { textContent: 'Save key', onclick: () => input.value.trim() && store(input.value) }), state.keys[id] ? h('button', { textContent: 'Remove', className: 'danger', onclick: () => store('') }) : null)), link ? h('button', { className: 'link', textContent: 'Get a key', onclick: () => call('keyPage', id) }) : null);
  };
  const models = h('datalist', { id: 'models' });
  const loadModels = async () => { say('Loading models…'); try { const list = await call('models'); models.replaceChildren(...list.map(value => h('option', { value }))); say(`${list.length} models available. Click the model box to choose.`, 'good'); } catch (e) { say(e.message, 'bad'); } };
  const modelInput = h('input', { value: s.model, placeholder: 'Load the list or type a name', onchange: e => save({ model: e.target.value.trim() }), spellcheck: false });
  modelInput.setAttribute('list', 'models');
  const model = [
    pick('provider', 'Provider', state.providers.map(p => [p.id, p.label]), true),
    s.provider === 'custom' || !preset.needsKey ? text('baseUrl', 'Server address', { placeholder: preset.baseUrl || 'https://host/v1' }) : null,
    preset.needsKey || s.provider === 'custom' ? secret(s.provider, s.provider === 'custom' ? 'API key (if the server needs one)' : 'API key', preset.keyUrl) : null,
    field('Model', h('div', { className: 'fields' }, modelInput, h('button', { textContent: 'Load list', onclick: loadModels }))), models, result,
  ];
  return { s, save, field, text, area, pick, check, range, secret, model, result, loadModels };
}
const title = t => h('h2', { textContent: t });

const GROUPS = {
  model: ['Model', c => [...c.model,
    c.pick('effort', 'Thinking', [['', 'Model default'], ['low', 'Low (fastest)'], ['medium', 'Medium'], ['high', 'High (slowest)']]),
    c.check('vision', 'This model can see images', 'Turn off for text-only models. NoDive then reads the screen as text.'),
    c.pick('coordinates', 'How this model points', [['auto', 'Detect from the model name'], ['pixels', 'Pixels'], ['thousand', 'A 0 to 1000 grid']]),
    c.area('instructions', 'Your instructions, followed in every task', { placeholder: 'For example: use Chrome, and reply in Hindi.' }),
    c.check('suggest', 'Suggest next steps', 'Up to three buttons after a task. Nothing runs until you click one.'),
    c.area('appNotes', 'Notes for one app, one per line', { placeholder: 'Slack: keep messages short and sign as Nik' })]],
  voice: ['Voice', (c, x) => [
    c.pick('micId', 'Microphone', [['', 'System default'], ...x.mics.map(m => [m.deviceId, m.label || 'Microphone'])]),
    c.pick('focusVoice', 'Whose voice it follows', [['near', 'The nearest person'], ...(x.voice ? [['me', 'Only me (learned voice)']] : []), ['off', 'Everyone']]),
    h('div', { className: 'row' }, h('button', { textContent: x.voice ? 'Learn my voice again' : 'Learn my voice', onclick: () => dispatchEvent(new Event('learn-voice')) }), x.voice ? h('button', { className: 'danger', textContent: 'Delete my voice', onclick: async () => x.again(await call('forgetVoice')) }) : null),
    h('p', { className: 'soft', textContent: 'Other people, television and music are ignored. Your voice sample is kept encrypted on this computer and never sent. While a task runs, “stop” works from anyone.' }),
    c.check('removeNoise', 'Remove background noise', 'Switches on by itself in loud rooms.'),
    c.pick('micSensitivity', 'How easily it hears you', [['high', 'High: quiet voices'], ['normal', 'Normal'], ['low', 'Low: noisy rooms']]),
    c.check('speakReplies', 'Read replies aloud when I am talking', ''),
    c.pick('voice', 'Voice', [['', 'System default'], ...speechSynthesis.getVoices().map(v => [v.name, `${v.name} (${v.lang})`])]),
    c.range('voiceRate', 'Speaking speed', 0.6, 2, 0.1),
    c.check('earlyStart', 'Start on short pauses', 'Begins on a clear, low-risk phrase while you carry on talking. “Open Chrome and …” opens Chrome before you finish.'),
    c.check('wakeWord', 'Wake word: say “NoDive”', 'The microphone stays on, but speech is checked on this computer and ignored until you say the name.'),
    c.pick('stt', 'Speech recognition', [['offline', 'On this computer (English)'], ['cloud', 'Cloud service (Hindi, Marathi and others)']], true),
    ...(c.s.stt === 'cloud' ? [h('div', { className: 'row' }, ...[['Use Groq Whisper', { sttUrl: 'https://api.groq.com/openai/v1', sttModel: 'whisper-large-v3-turbo' }], ['Use OpenAI', { sttUrl: 'https://api.openai.com/v1', sttModel: 'gpt-4o-mini-transcribe' }]].map(([textContent, patch]) => h('button', { textContent, onclick: async () => { const st = await c.save(patch); if (st) await x.again(st); } }))), c.text('sttUrl', 'Service address'), c.text('sttModel', 'Speech model'), c.text('sttLanguage', 'Language code, such as hi or mr (empty detects it)'), c.secret('stt', 'Speech API key (empty uses your saved Groq or OpenAI key)')] : []), c.result]],
  control: ['Control', (c, x) => [
    c.check('startup', 'Start with the computer', 'Waits quietly at the top of the screen.'),
    c.pick('speed', 'Working speed', [['safe', 'Safe: slow, asks before every step'], ['normal', 'Normal'], ['fast', 'Fast: no pauses, same approvals'], ...(c.s.speed === 'custom' ? [['custom', 'Custom']] : [])], true),
    c.pick('theme', 'Appearance', [['auto', 'Match the system'], ['light', 'Light'], ['dark', 'Dark']]),
    c.range('mouseSpeed', 'Mouse speed (right is instant)', 1, 10, 1),
    c.range('clickPause', 'Pause before each click (left is none)', 0, 1500, 50),
    c.pick('monitor', 'Screen to use', [['', 'Main display'], ...x.displays.map(d => [d.id, d.label])]),
    c.pick('view', 'What the model sees', [['screen', 'The whole screen'], ['window', 'Only the window in front (some menus are hidden)']]),
    c.text('shortcut', 'Shortcut: tap to open or stop, hold to talk', { spellcheck: false }),
    c.text('openShortcut', 'Second shortcut to open, such as Control+Space (empty for none)', { spellcheck: false }),
    c.text('cancelShortcut', 'Shortcut to cancel a task (only while one runs)', { spellcheck: false }), c.result,
    c.check('overlay', 'Show the arrow and drawings', 'The arrow that flies to each spot, plus circles, arrows and diagrams.'),
    c.check('follow', 'Keep the arrow beside my pointer', 'When off, the arrow appears only while it listens or works.'),
    title('Caption colours'),
    h('div', { className: 'row' }, ...[['captionText', 'Text', '#24234a'], ['captionBg', 'Background', '#ffffff']].map(([k, l, d]) => c.field(l, h('input', { type: 'color', value: c.s[k] || d, onchange: e => c.save({ [k]: e.target.value }) }))), h('button', { textContent: 'Use the theme', onclick: async () => { const st = await c.save({ captionText: '', captionBg: '' }); if (st) await x.again(st); } }))]],
  learning: ['Learning', (c, x) => {
    const list = h('div', { className: 'lessons' }), show = all => list.replaceChildren(...(all.length ? all.map(l => h('div', { className: 'perm' }, h('span', { textContent: `${l.kind === 'avoid' ? 'Avoid' : 'Skill'}${l.app ? `, ${l.app}` : ''}` }), h('button', { textContent: 'Forget', onclick: async () => show(await call('forgetLesson', l.id)) }), h('small', { textContent: `${l.text}${l.used ? ` Used ${l.used}×, helped ${l.wins}×.` : ''}` }), l.steps.length ? h('ol', {}, ...l.steps.map(s => h('li', { textContent: s }))) : null)) : [h('p', { className: 'soft', textContent: 'Nothing yet. Lessons appear here after tasks that took several steps or went wrong.' })]));
    show(x.lessons); const g = x.progress;
    return [c.check('learn', 'Learn from finished tasks', c.s.saveHistory ? 'After a longer task, or one that went wrong, it sends your model one extra short request about what to do better. No screenshots are sent.' : 'Needs the history, which is off under Safety.'),
      h('p', { className: 'soft', textContent: 'Lessons stay on this computer. Ones that fit go along with your next request to the model. Ones that do harm are dropped or go back to the version that worked. They never replace an approval.' }),
      title('Is it getting better?'), h('p', { className: 'soft', textContent: g ? `Last ${g.tasks} tasks: ${g.now.finished}% finished, ${g.now.missed}% of steps failed. The ${g.tasks} before: ${g.before.finished}% finished, ${g.before.missed}% of steps failed. Harder tasks lower these numbers too.` : 'It needs at least 10 finished or failed tasks before it can compare.' }),
      title('What it has learned'), list, h('button', { className: 'danger', textContent: 'Forget everything it learned', onclick: async () => show(await call('clearLessons')) })];
  }],
  safety: ['Safety', (c, x) => [
    c.pick('approval', 'Ask me before', [['sensitive', 'Sending, buying, deleting and similar steps'], ['every', 'Every click and key press']]),
    c.area('blockedApps', 'Apps it must never see or touch', { placeholder: 'Names from the window title, separated by commas' }),
    c.field('Most steps in one task', h('input', { type: 'number', min: 1, max: 500, value: c.s.maxSteps, onchange: e => c.save({ maxSteps: Number(e.target.value) }) })),
    c.area('folders', 'Folders it may use without asking (not a whole drive or home folder)', { placeholder: 'Desktop, Documents, Downloads' }),
    title('Permissions'), ...permissions(x.perms),
    title('Privacy'),
    c.check('shareWindows', 'Tell the model which windows are open', 'Sends window titles with each request. Blocked apps are never named.'),
    c.check('saveHistory', 'Keep a history of tasks and actions', 'Stored only on this computer. Screenshots and audio are never saved.'),
    c.check('saveTypedText', 'Include typed text in the history', 'Otherwise only its length is kept.'),
    h('div', { className: 'row' }, h('span', { className: 'soft', textContent: `NoDive ${x.version}` }), h('button', { textContent: 'Check for updates', onclick: async e => { e.target.textContent = await call('update').catch(err => err.message); } }), h('button', { className: 'danger', textContent: 'Quit NoDive', onclick: () => call('quit') }))]],
};
const permissions = perms => perms.map(p => h('div', { className: 'perm' }, h('span', { textContent: p.label }), p.ok ? h('span', { className: 'result good', textContent: 'Allowed' }) : h('button', { textContent: 'Allow', onclick: () => call('requestPermission', p.id) }), p.note ? h('small', { textContent: p.note }) : null));

let group = 'model';
export async function renderSettings(root, state, onChange) {
  const [perms, displays, lessons, progress, mics] = await Promise.all([call('permissions'), call('displays'), call('lessons'), call('progress'), navigator.mediaDevices.enumerateDevices().then(d => d.filter(m => m.kind === 'audioinput' && !/^(default|communications|)$/.test(m.deviceId)), () => [])]);
  const again = async st => { onChange(st); const y = root.scrollTop; await renderSettings(root, st, onChange); root.scrollTop = y; };
  const c = controls(state, { onChange, again, top: () => { root.scrollTop = 0; } });
  const tabs = h('div', { className: 'groups' }, ...Object.entries(GROUPS).map(([id, [name]]) => { const b = h('button', { textContent: name, onclick: () => { group = id; root.scrollTop = 0; void renderSettings(root, state, onChange); } }); b.setAttribute('role', 'tab'); b.setAttribute('aria-selected', id === group); return b; }));
  tabs.setAttribute('role', 'tablist');
  root.replaceChildren(tabs, h('div', { className: 'stack' }, ...GROUPS[group][1](c, { perms, displays, lessons, progress, mics, voice: state.keys.voiceprint, again, version: state.version }).filter(Boolean)));
}

/** First run: see it, connect a model, learn how to stop it. */
export async function renderWelcome(root, state, step, { onChange, go, finish }) {
  const again = async st => { onChange(st); await renderWelcome(root, st, step, { onChange, go, finish }); };
  const c = controls(state, { onChange, again, top: () => { root.scrollTop = 0; } });
  const nav = (label, next) => h('div', { className: 'row' }, h('button', { className: 'go', textContent: label, onclick: next }), step ? h('button', { textContent: 'Back', onclick: () => go(step - 1) }) : null);
  const p = textContent => h('p', { textContent });
  const pages = [
    () => [title('It uses your computer while you watch'),
      p('NoDive sees your screen, moves your mouse and types for you. While it works, screenshots go to the model provider you choose.'),
      p('It can make mistakes, and text on the screen can mislead it. Stay nearby and close anything private.'),
      h('div', { className: 'row' }, h('button', { textContent: 'See a preview', onclick: async () => { await c.save({ mode: 'preview' }); await call('say', 'scroll down'); } }), h('span', { className: 'soft', textContent: 'Shows where it would act. Nothing is clicked or sent.' })),
      nav('I understand', async () => { await c.save({ mode: 'drive' }); go(1); })],
    () => [title('Choose a model'), ...c.model, h('p', { className: 'soft', textContent: 'You can do this later. Simple commands such as “open Notepad” work without a model.' }), nav('Continue', () => go(2))],
    () => { const keys = h('dl'); for (const [k, v] of [[state.settings.shortcut.replace('CommandOrControl', state.platform === 'darwin' ? 'Cmd' : 'Ctrl'), 'Tap to open or stop. Hold to talk.'], ['Move the mouse', 'Pauses it and gives you control'], ['Escape twice', 'Stops everything'], ['Approve', 'It waits for your click before it sends, buys or deletes']]) keys.append(h('dt', { textContent: k }), h('dd', { textContent: v })); return [title('You are always in control'), keys, c.check('startup', 'Start NoDive with the computer', ''), nav('Start using NoDive', async () => { await c.save({ onboarded: true }); finish(); })]; },
  ];
  root.replaceChildren(...pages[step]().filter(Boolean));
}
