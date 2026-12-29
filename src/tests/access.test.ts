import assert from 'node:assert/strict';
import { test } from 'node:test';
import { AccessControl, accessFor, spokenAnswer } from '../services/safety/access.ts';
import { DESKTOP_TOOLS } from '../services/agent/tools.ts';
import type { Settings } from '../shared/types/index.ts';

const make = (over: Partial<Settings> = {}, says: (a: any) => boolean = () => true) => {
  const asked: any[] = [], settings = { mode: 'drive', askStart: true, mayPointer: 'allow', mayApps: 'allow', mayWeb: 'allow', mayRead: 'allow', mayFiles: 'ask', ...over } as Settings; let declined = 0;
  const a = new AccessControl({ settings: () => settings, task: () => ({ objective: 'Write a list', plan: ['Open Notepad', 'Type it'] }), ask: async q => { asked.push(q); return says(q); }, declined: () => { declined++; } });
  const go = async (name: string) => (await a.check(name, name, new AbortController().signal)).refusal; a.begin();
  return { a, go, asked, settings, declined: () => declined };
};
test('access: a task asks once before its first action, and looking is free', async () => {
  const t = make();
  assert.equal(await t.go('screenshot'), null); assert.equal(await t.go('read_file'), null); assert.equal(t.asked.length, 0);
  assert.equal(await t.go('left_click'), null); assert.equal(await t.go('type'), null);
  assert.deepEqual(t.asked, [{ kind: 'start', reason: 'Write a list', plan: ['Open Notepad', 'Type it'] }]);
  t.a.begin(); await t.go('open_app'); assert.equal(t.asked.length, 2, 'the next task asks again');
});
test('access: no to the start ends the task', async () => { const t = make({}, () => false); assert.match((await t.go('open_app'))!, /did not let/); assert.equal(t.declined(), 1); });
test('access: off is refused without a question, also for reading', async () => {
  const t = make({ mayPointer: 'off', mayRead: 'off', mayWeb: 'off' });
  for (const n of ['left_click', 'type', 'key', 'read_file', 'open_url', 'read_web_page', 'a_new_tool']) assert.match((await t.go(n))!, /does not let you/, n);
  assert.equal(t.asked.length, 0); assert.equal(await t.go('open_app'), null);
});
test('access: ask is once per task, a no holds for the whole task, and a takeover clears a yes', async () => {
  const t = make({ askStart: false }); await t.go('write_file'); await t.go('edit_file'); assert.equal(t.asked.length, 1);
  t.a.renew(); await t.go('write_file'); assert.equal(t.asked.length, 2);
  const no = make({ askStart: false }, () => false); assert.ok(await no.go('write_file')); assert.ok(await no.go('delete_file')); assert.equal(no.asked.length, 1); assert.equal(no.declined(), 0);
});
test('access: switching something off while the question is open counts', async () => { const t = make({}, () => { t.settings.mayPointer = 'off'; return true; }); assert.ok(await t.go('left_click')); });
test('access: every tool that acts needs a permission', () => { for (const { name } of DESKTOP_TOOLS) if (/file|folder|open_|window_control|click|type|key/.test(name)) assert.ok(accessFor(name), name); });
test('access: only a whole yes or no is an answer', () => {
  for (const t of ['Yes', 'yes, start', 'Start.', 'okay go ahead', 'NoDive, start', 'haan', 'हाँ', 'शुरू करो']) assert.equal(spokenAnswer(t), 'yes', t);
  for (const t of ['No', 'no thanks', "don't", 'not now', 'नको']) assert.equal(spokenAnswer(t), 'no', t);
  for (const t of ['yes but use Chrome', 'start the music', 'no, open Word instead', 'open Notepad', '']) assert.equal(spokenAnswer(t), null, t);
});
