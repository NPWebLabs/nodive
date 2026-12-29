import assert from 'node:assert/strict';
import { test } from 'node:test';
import type { Activity, Block, Settings, TurnRequest } from '../shared/types/index.ts';
import { Agent, UNREVIEWED, type AgentDeps } from '../services/agent/agent.ts';
import { TaskState } from '../services/agent/task-state.ts';
import { ApprovalManager } from '../services/safety/approval-manager.ts';
import { validate } from '../services/safety/action-validator.ts';
import { Takeover } from '../services/safety/emergency-stop.ts';
import { Handover } from '../services/orchestration/handover.ts';
import { openDatabase, takeInterrupted } from '../services/memory/database.ts';
import { TaskHistory } from '../services/memory/task-history.ts';

const sleep = (ms: number) => new Promise(r => setTimeout(r, ms));
type Call = [name: string, input?: Record<string, any>];
type Reply = { say?: string; do?: Call[]; hang?: boolean };
/**
 * A pretend desktop with a form. Its "screenshot" is the form's real content, so a test can tell whether the agent looked
 * at what is there now. `model` gets what the newest picture shows and answers with actions.
 */
function desk(model: (see: any, req: TurnRequest, n: number) => Reply, o: { slow?: number; mode?: string; steps?: number; extra?: Partial<AgentDeps> } = {}) {
  const world: Record<string, any> = { app: 'Form', name: '', email: '', city: '', sent: 0 }, ran: string[] = [], who: string[] = [], looks: boolean[] = [], events: any[] = [], statuses: string[] = [], reqs: any[] = [];
  let id = 0, n = 0, armed = false, judged = '';
  const picture = (): Block => { judged = JSON.stringify(world); return { type: 'image', mime: 'image/jpeg', data: Buffer.from(judged).toString('base64') }; };
  const approvals = new ApprovalManager(a => { if (a) events.push(a); });
  const a: Agent = new Agent({
    settings: () => ({ mode: o.mode ?? 'drive', model: 'm', maxSteps: o.steps ?? 20, vision: true, instructions: '', appNotes: '', suggest: false }) as Settings, thousand: () => false, shot: () => ({ width: 100, height: 100 }),
    provider: () => ({ listModels: async () => [], turn: async r => {
      reqs.push(structuredClone(r.messages));
      const all = r.messages.flatMap(m => m.content.flatMap(b => b.type === 'tool_result' ? b.content : [b])).filter(b => b.type === 'image') as any[];
      const out = model(JSON.parse(Buffer.from(all.at(-1).data, 'base64').toString()), r, n++);
      for (const [name, input = {}] of out.do ?? []) r.onBlock({ type: 'tool_use', id: `c${id++}`, name, input });
      if (out.say) { r.onText(out.say); r.onBlock({ type: 'text', text: out.say }); }
      if (out.hang) await new Promise((_, no) => r.signal.addEventListener('abort', () => no(r.signal.reason)));
      return { stop: out.do?.length ? 'tools' : 'end', usage: { input: 1, output: 1, cached: 0 } };
    } }),
    look: async (_s, quick) => { looks.push(quick); return picture(); }, forgetScreen() {}, situation: async () => `Screen: front window "${world.app}".`, readScreen: async () => '',
    run: async (name, i, signal) => {
      signal.throwIfAborted(); if (o.slow) await new Promise<void>((ok, no) => { const t = setTimeout(ok, o.slow); signal.addEventListener('abort', () => { clearTimeout(t); no(signal.reason); }); });
      if (name === 'left_click' && i.send) { a.approvalWaiting(true); try { if (!await approvals.request('Click "Send"', world.app, signal)) return { isError: true, content: [{ type: 'text', text: 'The user declined this step.' }] }; } finally { a.approvalWaiting(false); } world.sent++; }
      if (name === 'type') world[i.field] += i.text;
      ran.push(`${name}:${i.field ?? (i.send ? 'send' : '')}`); return { acted: true, content: [{ type: 'text', text: 'OK' }] };
    },
    describe: (name, i) => i.field ? `Type ${i.field}` : i.send ? 'Click Send' : name, activeApp: () => world.app, arm: on => { armed = on; }, cleanup() {},
    proof: async () => { const now = JSON.stringify(world); return { changed: judged === now ? 0 : 0.5, image: picture() }; },
    history: { start: () => 1, extend() {}, action: (_i, l, _a, ok, _n, by) => { who.push(`${by ?? 'nodive'}:${l}:${ok}`); }, finish() {} }, ...o.extra,
  });
  a.on('status', s => statuses.push(s));
  return { a, world, ran, who, looks, events, statuses, reqs, approvals, armed: () => armed, done: () => new Promise<any>(r => a.once('done', r)), text: (k: number) => JSON.stringify(reqs[k].at(-1)) };
}
const fill = (field: string, text: string): Call => ['type', { field, text }], finish = (evidence: string, outcome = 'done'): Call => ['finish_task', { outcome, evidence }];
const WANT: Record<string, string> = { name: 'Asha', email: 'a@x.in', city: 'Pune' };
/** Behaves like a sensible model: reviews when asked to, fills what is empty, and proves the end. */
const sensible = (see: any, r: TurnRequest, held: { first: boolean }): Reply => {
  const last = JSON.stringify(r.messages.at(-1)), left = Object.keys(WANT).filter(k => !see[k]);
  const review: Call[] = /handed control back|NoDive was closed/.test(last) ? [['review_screen', { screen_now: `The form shows ${JSON.stringify(see)}`, done_by_user: Object.keys(WANT).filter(k => see[k] && k !== 'name').map(k => `Fill in ${k}`), remaining: left.map(k => `Fill in ${k}`) }]] : [];
  if (!left.length) return review.length ? { do: review } : { say: 'The form is filled in.', do: [finish('All three fields have text')] };
  if (held.first) { held.first = false; return { do: [fill(left[0], WANT[left[0]])] }; }
  return { do: [...review, ...left.map(k => fill(k, WANT[k]))] };
};

test('1. normal run: the result is checked on a fresh screen before it counts as done', async () => {
  const d = desk((see, r) => sensible(see, r, { first: false })), end = d.done(); d.a.say('Fill in the form'); const e = await end;
  assert.deepEqual(d.ran, ['type:name', 'type:email', 'type:city']); assert.equal(e.status, 'done');
  assert.equal(e.proof.outcome, 'done'); assert.match(e.proof.evidence, /three fields/); assert.equal(e.proof.byNodive, 3); assert.deepEqual(e.proof.byUser, []); assert.match(e.proof.image, /^data:image/);
  assert.deepEqual(d.statuses, ['working', 'idle']);
});
test('2. moving the mouse stops the running action and everything queued, at once', async () => {
  const d = desk(() => ({ do: [fill('name', 'Asha'), fill('email', 'a@x.in'), fill('city', 'Pune')] }), { slow: 60 }), t = new Takeover(); t.on('takeover', () => d.a.pause('You moved the mouse'));
  d.a.say('Fill in the form'); await sleep(90); assert.deepEqual(d.ran, ['type:name']); t.active = true; t.expectMove({ x: 0, y: 0 }); t.onMove({ x: 300, y: 0 });
  assert.equal(d.a.status, 'paused', 'in the same moment'); assert.equal(d.armed(), false); assert.equal(d.a.state.control, 'user'); await sleep(200);
  assert.deepEqual(d.ran, ['type:name'], 'nothing runs while the user has control'); assert.equal(d.reqs.length, 1, 'and nothing is sent');
  assert.deepEqual(d.a.state.pending, ['Type city']); d.a.stop();
});
for (const [title, mine, rest] of [['3. one step done by the user is not repeated', ['email'], ['type:name', 'type:city']], ['4. several steps done by the user are not repeated', ['email', 'city'], ['type:name']]] as const) test(title, async () => {
  const held = { first: true }, d = desk((see, r, n) => n === 1 ? { hang: true } : sensible(see, r, held)), end = d.done(); d.a.say('Fill in the form'); await sleep(40);
  d.a.pause('You used the keyboard'); for (const k of mine) d.world[k] = WANT[k]; await sleep(20); d.a.resume(); const e = await end;
  assert.deepEqual(d.ran, rest); assert.equal(d.world.name, 'Asha', 'typed once'); assert.equal(e.status, 'done'); assert.deepEqual(e.proof.byUser, mine.map(k => `Fill in ${k}`));
  assert.ok(mine.every(k => d.who.includes(`user:Fill in ${k}:true`)), 'the history says who did it'); assert.deepEqual(d.statuses, ['working', 'paused', 'analyzing', 'working', 'idle']);
});
test('5. another app in front: the model is told, and may ask instead of going on', async () => {
  const d = desk((see, r, n) => n === 0 ? { hang: true } : { do: n === 1 ? [['review_screen', { screen_now: `${see.app} is in front`, done_by_user: [], remaining: ['Fill in the form'], goal_change: 'The user opened Mail' }]] : [], say: n === 1 ? undefined : 'You opened Mail. Shall I still fill in the form?' }), end = d.done();
  d.a.say('Fill in the form'); await sleep(30); d.a.pause('x'); d.world.app = 'Mail'; d.a.resume(); const e = await end;
  assert.match(d.text(1), /front window \\"Mail\\"/); assert.match(d.text(1), /the window in front was \\"Form\\"/); assert.match(d.text(1), /out of date/); assert.deepEqual(d.ran, []); assert.equal(e.proof.outcome, 'waiting'); assert.equal(e.status, 'stopped');
});
test('6 and 7. handing back takes a settled new picture, and the old one is marked as out of date', async () => {
  const d = desk((see, r, n) => n === 0 ? { do: [fill('name', 'Asha')] } : n === 1 ? { hang: true } : sensible(see, r, { first: false })), end = d.done(); d.a.say('Fill in the form'); await sleep(40);
  d.a.pause('x'); await sleep(20); const before = d.looks.length; d.world.email = 'typed by hand'; d.a.resume(); await end;
  assert.equal(d.looks[before], false, 'it waits for the screen to settle'); const last = d.reqs[2].at(-1).content.filter((b: any) => b.type === 'image'); assert.match(Buffer.from(last.at(-1).data, 'base64').toString(), /typed by hand/);
  const flat = JSON.stringify(d.reqs[2]); assert.equal(flat.split('"type":"image"').length - 1, 2, 'one old picture to compare with, one new'); assert.match(flat, /BEFORE the user took over/);
});
test('8. until the screen is reviewed every action is refused, and an old step is not repeated by habit', async () => {
  const d = desk((_see, r, n) => [{ do: [fill('name', 'Asha')] }, { hang: true }, { do: [fill('name', 'Asha')] }, { do: [['review_screen', { screen_now: '', done_by_user: [], remaining: [] }] as Call] }, { do: [['review_screen', { screen_now: 'Name is there', done_by_user: [], remaining: ['Fill in email'] }] as Call, fill('name', 'Asha')] }, { do: [fill('email', 'e')] }, { say: 'Done.', do: [finish('Both are there')] }][n]), end = d.done();
  d.a.say('Fill in the form'); await sleep(40); d.a.pause('x'); await sleep(10); d.a.resume(); const e = await end;
  assert.ok(d.text(3).includes(UNREVIEWED)); assert.match(d.text(4), /Say in screen_now/); assert.match(d.text(5), /already did exactly this/); assert.deepEqual(d.ran, ['type:name', 'type:email']); assert.equal(e.status, 'done');
});
test('8b. taking over again during the analysis stops that too, and nothing is lost', async () => {
  const d = desk((see, r, n) => n < 2 ? { hang: true } : sensible(see, r, { first: false })), end = d.done(); d.a.say('Fill in the form'); await sleep(20); d.a.pause('x'); d.a.resume(); await sleep(20);
  assert.equal(d.a.status, 'analyzing'); d.a.pause('again'); d.world.city = 'Pune'; await sleep(10); d.a.resume(); const e = await end;
  assert.equal(d.a.state.takeovers, 2); assert.deepEqual(d.ran, ['type:name', 'type:email']); assert.deepEqual(e.proof.byUser, ['Fill in city']);
});
test('9. sending always asks, also when it is in the plan, and an earlier approval does not survive a takeover', async () => {
  const send: Call = ['left_click', { send: true }], d = desk((see, r, n) => see.sent ? { say: 'Sent.', do: [finish('It says sent')] } : /handed control back/.test(JSON.stringify(r.messages.at(-1))) ? { do: [['review_screen', { screen_now: 'Not sent', done_by_user: [], remaining: ['Send'] }], send] } : { do: [['update_plan', { steps: [{ title: 'Send', status: 'active' }] }], send] }), end = d.done();
  d.a.say('Send the form'); await sleep(30); assert.equal(d.a.status, 'approval'); assert.equal(d.world.sent, 0); const old = d.events[0].id;
  d.a.pause('x'); await sleep(10); d.a.resume(); await sleep(40); assert.equal(d.events.length, 2, 'asked again'); d.approvals.answer(old, true); await sleep(10); assert.equal(d.world.sent, 0, 'the old answer counts for nothing');
  d.approvals.answer(d.events[1].id, true); const e = await end; assert.equal(d.world.sent, 1); assert.equal(e.proof.outcome, 'done');
});
test('9b. terminals, the Run dialog and long pasted commands need approval', () => {
  const kind = (n: string, i: any, c: any) => validate(n, i, c, 'sensitive').kind;
  for (const c of [{ title: 'Windows PowerShell' }, { title: 'Run' }, { title: 'app.ts - Visual Studio Code', focused: { label: 'Terminal 1, powershell' } }]) { assert.equal(kind('key', { text: 'Return' }, c), 'approve', JSON.stringify(c)); assert.equal(kind('type', { text: `${'x'.repeat(200)}\n` }, c), 'approve'); assert.equal(kind('key', { text: 'ctrl+v' }, c), 'approve'); }
  assert.equal(kind('key', { text: 'shift+Return' }, { title: 'Windows PowerShell' }), 'approve'); assert.equal(kind('key', { text: 'ctrl+v' }, { title: 'Notes' }), 'allow'); assert.equal(kind('key', { text: 'Return' }, { title: 'app.ts - Visual Studio Code', focused: { label: 'Editor' } }), 'allow'); assert.equal(kind('key', { text: 'Return' }, { title: 'Running plan.docx' }), 'allow');
});
test('10. no claim without a look: same-turn claims and stale pictures are refused, silence is "not confirmed", failure is failure', async () => {
  const one = desk((_s, _r, n) => [{ do: [fill('name', 'A'), finish('sure')] }, { say: 'Done.', do: [finish('Name is there')] }][n]); let end = one.done(); one.a.say('Fill in the name'); let e = await end; assert.match(one.text(1), /have not seen the result/); assert.equal(e.proof.outcome, 'done');
  const two = desk((see, _r, n) => { if (n === 1) two.world.name = 'wiped'; return n === 0 ? { do: [fill('name', 'A')] } : n === 1 ? { say: 'Done.', do: [finish('Name is A')] } : { say: 'It was changed.', do: [finish(`Name is ${see.name}`, 'failed')] }; }); end = two.done(); two.a.say('Fill in the name'); e = await end; assert.match(two.text(2), /changed clearly/); assert.equal(e.status, 'failed'); assert.match(e.proof.evidence, /wiped/);
  const three = desk((_s, _r, n) => n ? { say: 'All done!' } : { do: [fill('name', 'A')] }); end = three.done(); three.a.say('Fill in the name'); e = await end; assert.equal(three.reqs.length, 3, 'asked once'); assert.match(three.text(2), /Before this counts as finished/); assert.equal(e.proof.outcome, 'unconfirmed');
  const talk = desk(() => ({ say: 'It is a form.' })); end = talk.done(); talk.a.say('What is this window?'); e = await end; assert.equal(talk.reqs.length, 1, 'an answer needs no check'); assert.equal(e.proof.outcome, '');
});
test('a failed screenshot after handing back is tried once more, and never replaced by the old one', async () => {
  let fails = 0; const look = async (_s: AbortSignal, quick: boolean): Promise<Block> => { if (!quick && fails++ < 9) throw new Error('The screen could not be captured.'); return { type: 'image', mime: 'image/jpeg', data: Buffer.from('{}').toString('base64') }; };
  const d = desk(() => ({ hang: true }), { extra: { look } }), end = d.done(); d.a.say('Fill in the form'); await sleep(20); d.a.pause('x'); await sleep(5); d.a.resume(); const e = await end;
  assert.equal(fails, 2); assert.equal(e.status, 'failed'); assert.match(e.summary, /could not be captured/); assert.deepEqual(d.ran, []); assert.equal(d.reqs.length, 1);
});
test('taking over during a quick command hands the rest to the model instead of dropping it', async () => {
  const d = desk((_s, _r, n) => n ? { say: 'Scrolled.', do: [finish('The end of the page shows')] } : { do: [['review_screen', { screen_now: 'x', done_by_user: ['Scroll down'], remaining: [] }]] }, { slow: 80 }), end = d.done();
  d.a.say('scroll down'); await sleep(20); d.a.pause('x'); await sleep(10); assert.equal(d.reqs.length, 0); d.a.resume(); const e = await end; assert.match(d.text(0), /Cut off part-way.*scroll/); assert.deepEqual(d.ran, []); assert.equal(e.proof.outcome, 'done');
});
test('after a crash the task is offered with its finished steps, and starts with a review', async () => {
  const db = openDatabase(':memory:'), h = new TaskHistory(db, () => true), t = h.start('Fill in the form', 'm'); h.action(t, 'Type name', 'Form', true); h.action(t, 'Type email', 'Form', false); h.action(t, 'Fill in city', '', true, '', 'user');
  const last = takeInterrupted(db)!; assert.deepEqual(last, { request: 'Fill in the form', done: ['Type name', 'Fill in city'] }); assert.equal(takeInterrupted(db), null, 'offered once');
  const d = desk((see, r) => sensible(see, r, { first: false })); Object.assign(d.world, { name: 'Asha', city: 'Pune' }); const end = d.done(); d.a.carryOn(last.request, last.done); await end;
  assert.match(d.text(0), /Type name; Fill in city/); assert.equal(d.statuses[0], 'analyzing'); assert.deepEqual(d.ran, ['type:email']);
});
test('task state: what is told, how the plan is rebuilt, and nothing old counts as the present', () => {
  let t = 100_000; const s = new TaskState(() => t); s.begin('Send the report'); s.plan = [{ title: 'Open it', status: 'done' }, { title: 'Attach', status: 'active' }, { title: 'Send', status: 'pending' }]; s.saw('the window in front was "Mail"');
  s.started('Attach'); s.finished('left_click', {}, 'Attach', 'Mail', false, true); s.skipped('Click Send'); s.tookOver(); t += 9000; const a: Activity = { ms: 9000, clicks: 1, keys: 12, scrolled: true, windows: ['Files'], changed: 0.31 };
  const note = s.handedBack(a); for (const r of [/Cut off part-way.*Attach/, /not carried out: Click Send/, /Attach \[active\]/, /9 s ago\). That is out of date/, /1 click, 12 key presses, scrolling/, /"Files"/, /31% of the screen/, /Approvals I gave before do not count/]) assert.match(note, r);
  assert.equal(s.snapshot().resume, 'review'); s.review({ screen_now: 'Attached', done_by_user: ['Attach'], remaining: ['Send'] });
  assert.deepEqual(s.plan, [{ title: 'Open it', status: 'done' }, { title: 'Attach', status: 'done', by: 'user' }, { title: 'Send', status: 'active' }]); const now = s.snapshot(); assert.deepEqual([now.resume, now.pending, now.completed.map(c => c.by)], ['reviewed', ['Send'], ['user']]);
});
test('handover: counts but never records keys, leaves out blocked apps, and says when the user is still', async () => {
  let t = 0, title = 'Form', pic = 0; const busy: boolean[] = [], h = new Handover({ grab: async () => ({ sig: new Uint8Array(100).fill(pic) }), window: () => title, allowed: w => w !== 'Bank', busy: b => busy.push(b) }, () => t);
  h.input('click'); h.begin(); h.input('move'); h.input('click'); h.input('key'); h.input('key'); title = 'Bank'; h.tick(); title = 'Mail'; h.tick(); t = 3000; h.tick(); assert.deepEqual(busy, [true, false]); h.input('key'); assert.deepEqual(busy, [true, false, true]); await sleep(1); pic = 90;
  assert.deepEqual(await h.end(), { ms: 3000, clicks: 1, keys: 3, scrolled: false, windows: ['Mail'], changed: 1 }); assert.equal(await h.end(), undefined);
});
test('takeover: typing over NoDive and pulling the pointer from its hand are both noticed', () => {
  let t = 0; const seen: string[] = [], k = new Takeover(() => t); k.on('takeover', b => seen.push(b)); k.arm({ x: 0, y: 0 }); t = 1000;
  k.expectText('aB?'); for (let i = 0; i < 6; i++) k.onKey(30); assert.deepEqual(seen, [], 'its own keys'); k.onKey(30); assert.deepEqual(seen, ['keyboard'], 'one more than announced');
  k.arm({ x: 0, y: 0 }); t += 1000; k.expectText('a'); t += 300; k.onKey(30); assert.equal(seen.length, 2, 'an old announcement does not cover a new key');
  k.arm({ x: 0, y: 0 }); t += 1000; for (let x = 0; x < 50; x += 10) { k.expectMove({ x, y: 0 }); k.glide({ x: x + 1, y: 0 }); } assert.equal(seen.length, 2, 'rounding'); for (let x = 50; x < 90; x += 10) { k.expectMove({ x, y: 0 }); k.glide({ x, y: 9 }); } assert.equal(seen.at(-1), 'mouse');
});
