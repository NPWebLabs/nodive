/**
 * Full run on a virtual Linux display: the real app, real screenshots, real mouse and keyboard, a real target app and a
 * real microphone pipeline. Only the model's replies are scripted. Needs Xvfb and python-xlib.
 */
import assert from 'node:assert/strict';
import { execFileSync, spawn } from 'node:child_process';
import { mkdirSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { _electron } from 'playwright-core';

const here = import.meta.dirname, root = path.resolve(here, '../../..'), tmp = mkdtempSync(path.join(tmpdir(), 'dive-e2e-')), shots = path.join(root, 'dist-test/shots');
mkdirSync(shots, { recursive: true });
const electronBin = (await import('electron')).default, kids = [];
const sleep = ms => new Promise(r => setTimeout(r, ms));
const run = (cmd, args, env = {}) => { const p = spawn(cmd, args, { env: { ...process.env, ...env }, stdio: ['ignore', 'pipe', 'pipe'] }); kids.push(p); return p; };
const until = async (what, f, ms = 12_000) => { const end = Date.now() + ms; let v; while (Date.now() < end) { try { v = await f(); if (v) return v; } catch { /* not yet */ } await sleep(60); } throw new Error(`Timed out: ${what} (last: ${JSON.stringify(v)})`); };
const screenId = `:${100 + process.pid % 800}`, env = { DISPLAY: screenId }; // a display of its own, so leftovers of a killed run cannot interfere
process.on('exit', () => { for (const p of kids) p.kill('SIGKILL'); });
for (const sig of ['SIGTERM', 'SIGINT']) process.on(sig, () => process.exit(1));
run('Xvfb', [screenId, '-screen', '0', '1600x900x24']); await sleep(900);
await new Promise(r => run('python3', [path.join(here, 'wm.py')], env).stdout.once('data', r));

// ---- Scripted model: speaks the real Claude and Chat Completions stream formats ----
let script = []; const seen = [];
const events = blocks => [{ type: 'message_start', message: { usage: { input_tokens: 900 } } }, ...blocks.flatMap((b, index) => b.text ? [{ type: 'content_block_start', index, content_block: { type: 'text', text: '' } }, { type: 'content_block_delta', index, delta: { type: 'text_delta', text: b.text } }, { type: 'content_block_stop', index }] : [{ type: 'content_block_start', index, content_block: { type: 'tool_use', id: `t${Math.random()}`, name: b.use, input: {} } }, { type: 'content_block_delta', index, delta: { type: 'input_json_delta', partial_json: JSON.stringify(b.input ?? {}) } }, { type: 'content_block_stop', index }]), { type: 'message_delta', delta: { stop_reason: blocks.some(b => b.use) ? 'tool_use' : 'end_turn' }, usage: { output_tokens: 20 } }];
const chat = blocks => [...blocks.map((b, index) => ({ choices: [{ delta: b.text ? { content: b.text } : { tool_calls: [{ index, id: `c${Math.random()}`, function: { name: b.use, arguments: JSON.stringify(b.input ?? {}) } }] } }] })), { choices: [{ delta: {}, finish_reason: 'stop' }] }];
const server = createServer((req, res) => {
  let raw = ''; req.on('data', d => { raw += d; }).on('end', async () => {
    if (req.url === '/page') return res.writeHead(200, { 'content-type': 'text/html' }).end('<title>Agents compared</title><main id=m></main><a href="/more">More about agents</a><script>setTimeout(()=>{m.textContent="Drawn by a script. "+"Alpha agent costs 10 and Beta agent costs 20. ".repeat(6)},500)</script>');
    if (req.method === 'GET') return res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify({ data: [{ id: 'scripted-1' }, { id: 'scripted-2' }] }));
    if (offline > 0) { offline--; return req.socket.destroy(); }
    const body = JSON.parse(raw), check = /Before this counts as finished/.test(JSON.stringify(body.messages.at(-1))); if (!check) seen.push({ body, at: Date.now(), url: req.url });
    const next = check ? [{ use: 'finish_task', input: { outcome: 'done', evidence: 'Seen on the screen.' } }] : script.shift(), blocks = typeof next === 'function' ? await next(body) : next ?? [{ text: 'Nothing scripted.' }];
    res.writeHead(200, { 'content-type': 'text/event-stream' });
    for (const e of req.url.includes('chat') ? chat(blocks) : events(blocks)) res.write(`${e.type ? `event: ${e.type}\n` : ''}data: ${JSON.stringify(e)}\n\n`);
    res.end();
  });
}).listen(0, '127.0.0.1');
await new Promise(r => server.once('listening', r));
const url = `http://127.0.0.1:${server.address().port}`;

const stateFile = path.join(tmp, 'state.json'), state = () => JSON.parse(readFileSync(stateFile, 'utf8'));
run(electronBin, ['--no-sandbox', path.join(here, 'target.cjs')], { ...env, TARGET_STATE: stateFile, TARGET_DATA: path.join(tmp, 'target') });
await until('target app', state); await sleep(800);

const home = path.join(tmp, 'home'); for (const d of ['Desktop', 'Documents', 'Downloads', 'Private']) mkdirSync(path.join(home, d), { recursive: true });
writeFileSync(path.join(home, 'Private/diary.txt'), 'not for sharing');
let wav = process.env.E2E_WAV;
const bin = path.join(tmp, 'bin'), opened = path.join(tmp, 'opened'); mkdirSync(bin); writeFileSync(path.join(bin, 'calculator'), `#!/bin/sh\ndate +%s%3N >> ${opened}\n`, { mode: 0o755 }); // stands in for an installed app
let offline = 0;
const launch = () => _electron.launch({ executablePath: electronBin, args: ['--no-sandbox', '--password-store=basic', ...(wav ? ['--use-fake-device-for-media-stream', '--use-fake-ui-for-media-stream', `--use-file-for-fake-audio-capture=${wav}%noloop`] : []), root], env: { ...process.env, ...env, NODIVE_DATA: path.join(tmp, 'data'), HOME: home, PATH: `${bin}:${process.env.PATH}`, NODIVE_TEST_WEB: '1' } });
let dive = await launch(), page = await dive.firstWindow();
page.on('pageerror', e => { console.error('PAGE ERROR', e.message); process.exitCode = 1; });
dive.process().stderr.on('data', d => { const t = String(d); if (/nodive|Error:|Unhandled/i.test(t) && !/dbus|gpu|vaapi|ERROR:/.test(t)) console.error('APP', t.trim()); });
await page.waitForSelector('#bar');
await dive.evaluate(({ safeStorage }) => safeStorage.setUsePlainTextEncryption(true)); // this bare display has no keyring
const call = (m, ...a) => page.evaluate(([m, a]) => window.dive.call(m, ...a), [m, a]);
const status = () => page.getAttribute('#shell', 'data-status');
const idle = () => until('idle', async () => (await call('state')).status === 'idle' && await status() === 'idle');
const user = (...a) => execFileSync('python3', [path.join(here, 'user.py'), ...a.map(String)], { env: { ...process.env, ...env } });
const shoot = n => { try { execFileSync('python3', ['-c', `from Xlib import display,X;from PIL import Image;r=display.Display().screen().root;g=r.get_geometry();i=r.get_image(0,0,g.width,g.height,X.ZPixmap,0xffffffff);Image.frombytes('RGB',(g.width,g.height),i.data,'raw','BGRX').save('${path.join(shots, n)}.png')`], { env: { ...process.env, ...env } }); } catch (e) { console.error(String(e.stderr)); } };
const say = async t => { await call('focus'); await sleep(60); await page.fill('#input', t); await page.press('#input', 'Enter'); await until('task registered', async () => (await page.textContent('#request')).split('\n').at(-1) === t); };
const results = body => body.messages.at(-1).content.filter(c => c.type === 'tool_result');
// Points in the 1430x804 screenshot of a 1600x900 screen
const k = Math.min(1, Math.sqrt(1_150_000 / (1600 * 900))), pt = (x, y) => [Math.round(x * k), Math.round(y * k)];
const TO = pt(300, 145), SEND = pt(157, 427), BOLD = pt(354, 427);

let passed = 0; const step = async (name, f) => { const t = Date.now(); try { await f(); passed++; console.log(`ok   ${name} (${Date.now() - t} ms)`); } catch (e) { shoot('failure'); console.log(`FAIL ${name}\n${e.stack}`); process.exitCode = 1; throw e; } };
try {
  await step('first run explains the risks and saves settings', async () => {
    assert.match(await page.textContent('#welcome'), /moves your mouse/); await sleep(300); shoot('1-welcome');
    await page.click('text=I understand'); await page.waitForSelector('text=Choose a model'); shoot('1b-model'); await page.click('text=Continue'); await sleep(200); shoot('1c-control'); await page.click('text=Start using NoDive');
    await page.waitForSelector('#modes'); await sleep(300); shoot('1d-home');
    await call('setKey', 'claude', 'sk-test-secret'); await call('set', { baseUrl: url, model: 'claude-scripted', mouseSpeed: 8, askStart: false, overlay: false }); // this display has no compositor, so a transparent overlay would be opaque
    assert.deepEqual(await call('models'), ['scripted-1', 'scripted-2']);
    assert.ok(!JSON.stringify(await call('state')).includes('sk-test-secret'), 'key never reaches the interface');
    assert.ok(!readFileSync(path.join(tmp, 'data/nodive.db')).includes('sk-test-secret'), 'key is encrypted on disk');
    await page.click('#expand');
  });
  await step('instant commands and Preview need no model', async () => {
    seen.length = 0; await call('set', { mode: 'preview' }); await say('type "not really"'); await idle(); assert.equal(await page.textContent('#caption-text'), 'Preview only. Nothing was changed.'); assert.equal(state().to + state().body, '');
    script = [[{ use: 'left_click', input: { coordinate: SEND } }], [{ text: 'It would press Send.' }]]; await say('Send the letter for me'); await idle();
    assert.equal(state().sent, 0); assert.match(JSON.stringify(results(seen[1].body)), /Preview only/); assert.match(await page.textContent('#steps'), /Send.*after asking you/);
    await call('set', { mode: 'guide' }); script = [[{ use: 'left_click', input: { coordinate: BOLD } }], [{ text: 'Press Bold.' }]]; await say('Make it bold'); await idle(); assert.equal(state().bold, 0);
    await call('set', { mode: 'drive' }); seen.length = 0; user('click', 300, 145); await sleep(200); await say('type "Quick"'); await idle(); await until('typed', () => state().to === 'Quick'); assert.equal(seen.length, 0, 'no model was called');
    await page.click('#expand'); await page.click('#undo'); await until('undone', () => state().to === ''); assert.match(await page.textContent('#caption-text'), /Asked Letters to undo the typing/); shoot('11-undo'); await page.click('#expand');
    await say('type "Quick"'); await idle(); await until('typed again', () => state().to === 'Quick');
    await say('press ctrl+a'); await idle(); await say('press backspace'); await idle(); await until('cleared', () => state().to === '');
  });
  await step('a batch clicks a field and types into the real app', async () => {
    script = [[{ use: 'left_click', input: { coordinate: TO } }, { use: 'type', input: { text: 'Priya é ₹ नमस्ते' } }], [{ text: 'I filled in the name.' }]]; seen.length = 0;
    await say('Write to Priya'); await idle();
    await until('text', () => state().to === 'Priya é ₹ नमस्ते');
    const img = seen[0].body.messages[0].content.find(c => c.type === 'image'); assert.ok(img, 'a screenshot goes with the request');
    assert.ok(seen[0].body.tools.some(t => t.type === 'computer_toolset_20260801'));
    assert.ok(results(seen[1].body).at(-1).content.some(c => c.type === 'image'), 'fresh screenshot after acting');
    assert.equal(await page.textContent('#caption-text'), 'I filled in the name.');
    shoot('2-done');
  });
  await step('long text is pasted and the clipboard is put back', async () => {
    await dive.evaluate(({ clipboard }) => clipboard.writeText('mine')); const long = 'Line one.\nLine two, a bit longer. '.repeat(12).trim();
    script = [[{ use: 'left_click', input: { coordinate: pt(300, 300) } }, { use: 'type', input: { text: long } }], [{ text: 'Done.' }]];
    await say('Write the letter'); await idle(); await until('body', () => state().body === long);
    assert.equal(await dive.evaluate(({ clipboard }) => clipboard.readText()), 'mine');
  });
  await step('Send needs approval, and declining means it is not pressed', async () => {
    script = [[{ use: 'left_click', input: { coordinate: SEND } }], [{ text: 'I left it unsent.' }]]; seen.length = 0;
    await say('Send it'); await page.waitForSelector('#approval:not([hidden])', { timeout: 12000 });
    assert.match(await page.textContent('#approval-reason'), /Send/); shoot('3-approval');
    await page.click('#decline'); await idle(); assert.equal(state().sent, 0); assert.match(JSON.stringify(results(seen[1].body)), /declined/);
  });
  await step('a physical click on Approve sends it, without counting as a takeover', async () => {
    script = [[{ use: 'left_click', input: { coordinate: SEND } }], [{ text: 'Sent.' }]];
    await say('Send it now'); await page.waitForSelector('#approval:not([hidden])', { timeout: 12000 });
    const b = await dive.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => w.getTitle() === 'NoDive').getBounds()), r = await page.locator('#approve').boundingBox();
    user('click', Math.round(b.x + r.x + r.width / 2), Math.round(b.y + r.y + r.height / 2));
    await until('sent', () => state().sent === 1); await idle();
  });
  await step('moving the mouse pauses at once, and Resume continues', async () => {
    script = [[{ use: 'wait', input: { duration: 20 } }, { use: 'left_click', input: { coordinate: BOLD } }], [{ use: 'review_screen', input: { screen_now: 'The letter, bold is off', done_by_user: [], remaining: ['Turn on bold'] } }, { use: 'left_click', input: { coordinate: BOLD } }], [{ text: 'Bold is on.' }]]; seen.length = 0;
    await say('Turn on bold'); await until('working', async () => (await status()) === 'working' && seen.length); await sleep(1300);
    const t = Date.now(); user('move', 900, 700); await until('paused', async () => await status() === 'paused'); console.log(`     paused ${Date.now() - t} ms after the first movement`);
    shoot('4-paused'); await sleep(500); assert.equal(state().bold, 0); assert.equal(seen.length, 1, 'nothing is sent while paused');
    await page.click('#resume'); await until('bold', () => state().bold === 1); await idle();
  });
  await step('Escape twice stops', async () => {
    script = [[{ use: 'wait', input: { duration: 20 } }, { use: 'left_click', input: { coordinate: BOLD } }]];
    await say('Again'); await until('working', async () => await status() === 'working'); await sleep(700); user('esc2'); await idle(); assert.equal(state().bold, 1);
  });
  await step('a new instruction changes the running task', async () => {
    script = [[{ use: 'wait', input: { duration: 20 } }], [{ use: 'left_click', input: { coordinate: BOLD } }], [{ text: 'Switched to bold.' }]]; seen.length = 0;
    await say('Wait here'); await until('working', () => seen.length); await sleep(400); await say('No, click bold instead'); await until('bold', () => state().bold === 2); await idle();
    assert.match(JSON.stringify(seen[1].body.messages.at(-1)), /click bold instead/);
  });
  await step('the model gets a screen summary, and suggested steps run only when clicked', async () => {
    script = [[{ text: 'The letter is ready.' }, { use: 'suggest_next', input: { options: ['Click bold once more', 'Read the letter back to me'] } }]]; seen.length = 0;
    await say('Is the letter ready?'); await idle(); assert.equal(seen.length, 1, 'no extra request'); assert.match(JSON.stringify(seen[0].body.messages.at(-1)), /Screen: front window ..Letters/);
    await page.waitForSelector('#ideas button'); await sleep(300); shoot('12-ideas'); const before = state().bold;
    script = [[{ use: 'left_click', input: { coordinate: BOLD } }], [{ text: 'Bold again.' }]]; await page.click('#ideas button'); await until('bold', () => state().bold === before + 1); await idle(); assert.ok(await page.isHidden('#ideas'));
    script = [[{ use: 'left_click', input: { coordinate: BOLD } }], [{ text: 'Back to normal.' }]]; await call('say', 'And back'); await until('bold', () => state().bold === before + 2); await idle();
  });
  await step('drawings land where the model pointed', async () => {
    await call('set', { overlay: true });
    script = [[{ use: 'annotate', input: { shapes: [{ kind: 'circle', x: SEND[0], y: SEND[1], text: 'This sends the letter' }, { kind: 'arrow', x: BOLD[0] + 220, y: BOLD[1] + 130, x2: BOLD[0] + 70, y2: BOLD[1] + 20 }, { kind: 'highlight', x: pt(85, 120)[0], y: pt(85, 120)[1], x2: pt(695, 170)[0], y2: pt(695, 170)[1], text: 'Who it goes to' }] } }], [{ text: 'Press Send when you are ready.' }]];
    await say('Show me how to send'); await idle(); await sleep(700);
    const over = dive.windows().find(w => w.url().includes('overlay')), box = await over.locator('#ink g').first().locator('.stroke').boundingBox();
    const mark = await over.evaluate(() => document.getElementById('buddy').dataset.state); assert.ok(mark, 'companion is present');
    assert.ok(Math.abs(box.x + box.width / 2 - 157) < 4 && Math.abs(box.y + box.height / 2 - 427) < 4, JSON.stringify(box));
    await over.screenshot({ path: path.join(shots, '5-annotations.png') }); await call('set', { overlay: false }); await sleep(600);
  });
  await step('a text-only model works through another protocol', async () => {
    await call('set', { provider: 'ollama' }); await call('set', { baseUrl: `${url}/v1`, model: 'small-local', vision: false }); seen.length = 0;
    let id; script = [[{ use: 'read_screen' }], body => { const list = body.messages.findLast(m => m.role === 'tool').content; id = list.match(/(\d+) \w+ "Bold"/)?.[1]; assert.ok(id, list); return [{ use: 'click_element', input: { id: Number(id) } }]; }, [{ text: 'Done.' }]];
    await say('Click bold'); await until('bold', () => state().bold === 5); await idle(); assert.ok(!JSON.stringify(seen).includes('image_url')); assert.equal(seen[0].url, '/v1/chat/completions');
  });
  await step('a blocked app is hidden and cannot be clicked', async () => {
    await call('set', { blockedApps: 'Letters', vision: true }); script = [[{ use: 'left_click', input: { coordinate: BOLD } }], [{ text: 'That app is blocked.' }]]; seen.length = 0;
    await say('Click bold'); await idle(); assert.equal(state().bold, 5); assert.match(JSON.stringify(seen[1].body), /blocked list/); assert.match(JSON.stringify(seen[0].body.messages.at(-1)), /a blocked app/); assert.ok(!JSON.stringify(seen[0].body.messages.at(-1)).includes('Letters'), 'its name is not sent'); await call('set', { blockedApps: '' });
  });
  if (wav) await step('spoken words become a task', async () => {
    script = [[{ text: 'I heard you.' }]]; seen.length = 0; await page.click('#mic');
    await until('partial text', () => page.inputValue('#input'), 25_000); shoot('6-listening');
    await until('request', () => seen.length, 15_000); console.log('     heard:', JSON.stringify(seen[0].body.messages.at(-1).content).match(/ask[^"\\]*/i)?.[0]); assert.match(JSON.stringify(seen[0].body), /do for you.*do for your country/i); await page.click('#mic'); await idle();
  });
  await step('history and settings survive a restart', async () => {
    await page.click('#expand'); await sleep(400); shoot('8-activity'); await page.click('[data-view=history]'); await sleep(300); shoot('7-history'); await page.click('#tasks details summary'); await page.waitForSelector('#tasks .again'); await page.click('[data-view=settings]'); await sleep(400); shoot('9-settings'); await page.click('.groups >> text=Control'); await call('set', { theme: 'dark' }); await page.click('.groups >> text=Safety'); await page.click('.groups >> text=Control'); await sleep(300); shoot('9b-control'); await page.click('#back'); await sleep(400);
    script = [[{ use: 'left_click', input: { coordinate: TO } }, { use: 'type', input: { text: ' ok' } }, { use: 'wait', input: { duration: 3 } }], [{ text: 'All set.' }]]; await say('Finish the letter'); await until('waiting', async () => /Wait/.test(await page.textContent('#status'))); shoot('10-dark'); await idle();
    await dive.evaluate(({ app }) => { setTimeout(() => app.quit(), 50); }); await dive.close().catch(() => {}); dive = await launch(); page = await dive.firstWindow(); await dive.evaluate(({ safeStorage }) => safeStorage.setUsePlainTextEncryption(true)); await page.waitForSelector('#bar');
    const s = await call('state'), h = await call('history'); assert.equal(s.settings.model, 'small-local'); assert.ok(s.keys.claude); assert.ok(h.tasks.length >= 9);
    const typed = JSON.stringify(await Promise.all(h.tasks.map(t => call('actions', t.id)))); assert.match(typed, /Type \d+ characters/); assert.ok(!typed.includes('नमस्ते'), 'typed text is not logged by default');
  });
  await step('at rest it is a small pill at the top centre, and it grows when you come near', async () => {
    await page.evaluate(() => { document.activeElement?.blur(); }); user('move', 1300, 800); await page.evaluate(() => window.dispatchEvent(new Event('blur')));
    const box = await dive.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => w.getTitle() === 'NoDive').getBounds()); assert.equal(box.y, 0); assert.equal(box.x, 580);
    user('move', 800, 60); await until('grown', async () => await page.getAttribute('#bar', 'data-size') === 'ask'); user('move', 1300, 800);
  });
  await step('a multi-stage task: plan, web page, folder, Word and Excel files, all checked on disk', async () => {
    seen.length = 0; const P = (...s) => ({ use: 'update_plan', input: { steps: s.map((status, i) => ({ title: ['Read the source', 'Write the report', 'Check it'][i], status })) } }), robots = new Set();
    const rows = [['Agent', 'Price'], ['Alpha', 10], ['Beta', 20], ['Total', '=SUM(B2:B3)'], ['Trap', '=HYPERLINK("http://x","y")']];
    script = [[P('active', 'pending', 'pending'), { use: 'read_web_page', input: { url: `${url}/page` } }], async () => { await sleep(700); shoot('13-plan'); return [P('done', 'active', 'pending'), { use: 'create_folder', input: { path: 'Desktop/AI Research' } }, { use: 'write_file', input: { path: 'Desktop/AI Research/Report.docx', content: '# Agents\n\n**Alpha** costs 10.\n\n- one\n- two\n\n| Agent | Price |\n|---|---|\n| Alpha | 10 |\n\n[Source](https://example.com)' } }, { use: 'write_file', input: { path: 'Desktop/AI Research/Prices.xlsx', rows } }]; },
      async () => { await sleep(800); shoot('14-working'); return [P('done', 'done', 'active'), { use: 'read_file', input: { path: 'Desktop/AI Research/Report.docx' } }, { use: 'read_file', input: { path: 'Desktop/AI Research/Prices.xlsx' } }, { use: 'find_files', input: { query: 'alpha', folder: 'Desktop', in_contents: true } }]; }, [P('done', 'done', 'done'), { text: 'I saved the report and the prices in AI Research on your desktop.' }]];
    await call('hide'); assert.equal(await dive.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => w.getTitle() === 'NoDive').isVisible()), false); // it must carry on while hidden
    await call('say', 'Research agents and save a report'); await sleep(400); await dive.evaluate(({ BrowserWindow }) => BrowserWindow.getAllWindows().find(w => w.getTitle() === 'NoDive').showInactive());
    const watch = setInterval(async () => robots.add(await page.evaluate(() => window.robot.mood).catch(() => '')), 60); await idle(); clearInterval(watch); await sleep(500); shoot('15-done');
    const all = seen.map(s => JSON.stringify(s.body.messages.slice(-4))); assert.match(all[1], /Drawn by a script/); assert.match(all[1], /More about agents/); assert.match(all[2], /Saved .*Report.docx/); assert.match(all[3], /Alpha\\t10/); assert.match(all[3], /Prices.xlsx/);
    assert.ok(existsSync(path.join(home, 'Desktop/AI Research/Report.docx')) && existsSync(path.join(home, 'Desktop/AI Research/Prices.xlsx'))); assert.equal(seen.length, 4, 'a finished plan costs no extra call'); assert.ok(robots.size >= 3, [...robots].join()); console.log('     moods seen:', [...robots].join(', '));
  });
  await step('files outside the allowed folders, and replacing a file, need approval', async () => {
    seen.length = 0; script = [[{ use: 'read_file', input: { path: '~/Private/diary.txt' } }], [{ use: 'write_file', input: { path: 'Desktop/AI Research/Report.docx', content: 'x' } }], [{ use: 'read_file', input: { path: '~/.ssh/id_rsa' } }], [{ text: 'Understood.' }]];
    await call('say', 'Read my diary'); for (const what of [/outside your allowed folders/, /Replace the existing file/]) { await until('approval', async () => what.test(await page.textContent('#approval-reason')) && await page.isVisible('#approval')); await page.click('#decline'); await sleep(150); }
    await idle(); assert.ok(!JSON.stringify(seen).includes('not for sharing')); assert.match(JSON.stringify(seen[3].body), /private keys, passwords/); await until('the robot settles', () => page.evaluate(() => window.robot.mood === 'idle'), 8000);
  });
  await step('a task cut off by a crash is offered again', async () => {
    script = [[{ use: 'wait', input: { duration: 20 } }]]; await call('say', 'Water the plants list'); await until('running', async () => await status() === 'working'); await sleep(300);
    dive.process().kill('SIGKILL'); await sleep(800); dive = await launch(); page = await dive.firstWindow(); await dive.evaluate(({ safeStorage }) => safeStorage.setUsePlainTextEncryption(true)); await page.waitForSelector('#ideas button'); assert.match(await page.textContent('#ideas'), /Water the plants/); shoot('16-recovered');
    const cpu = () => dive.evaluate(({ app }) => app.getAppMetrics().reduce((n, m) => n + m.cpu.percentCPUUsage, 0)); user('move', 1300, 800); await sleep(9000); await cpu(); await sleep(4000); const mem = await dive.evaluate(({ app }) => Math.round(app.getAppMetrics().reduce((n, m) => n + m.memory.workingSetSize, 0) / 1024)); shoot('17-rest'); console.log(`     at rest: ${(await cpu()).toFixed(1)}% CPU, ${mem} MB`); assert.equal(await page.getAttribute('#bar', 'data-size'), 'rest');
  });
  await step('a lost connection is waited out and the task finishes', async () => {
    seen.length = 0; offline = 0;
    script = [[{ use: 'open_app', input: { name: 'calculator' } }], [{ text: 'Opened after the gap.' }]];
    await call('say', 'Open the sums thing for me'); await until('first request', () => seen.length === 1, 8000); offline = 9;
    await until('waiting shown', async () => /No connection/.test(await page.textContent('#status')), 20000); shoot('18-offline'); assert.equal(await status(), 'working'); offline = 0; await idle(); assert.equal(seen.length, 2); assert.match(JSON.stringify(seen[1].body.messages), /connection was lost/); assert.equal(await page.textContent('#caption-text'), 'Opened after the gap.');
  });
  await step('a click that does nothing is reported, and not repeated for ever', async () => {
    seen.length = 0; const dead = { use: 'left_click', input: { coordinate: pt(120, 700) } }; script = [[dead], [dead], [dead], [{ text: 'It does not respond.' }]]; await call('say', 'Press the empty corner'); await idle();
    const t = seen.map(q => JSON.stringify(q.body.messages.slice(-3))); assert.match(t[1], /nothing visibly changed/); assert.match(t[3], /clicked here twice already/);
  });
  if (process.env.E2E_TALK) await step('real speech: opens the app mid-sentence, ignores another person, stops by voice', async () => {
    await dive.close(); await sleep(500); wav = process.env.E2E_TALK; rmSync(opened, { force: true }); dive = await launch(); page = await dive.firstWindow(); await dive.evaluate(({ safeStorage }) => safeStorage.setUsePlainTextEncryption(true)); await page.waitForSelector('#bar'); await call('set', { stt: 'offline', focusVoice: 'near', wakeWord: false }); await call('setKey', 'claude', 'sk-test-secret');
    seen.length = 0; script = [[{ use: 'wait', input: { duration: 28 } }]]; await page.click('#mic');
    await until('app opened', () => existsSync(opened), 30000); const at = Number(readFileSync(opened, 'utf8').trim().split('\n')[0]); shoot('19-headstart');
    await until('task', () => seen.length === 1, 15000); console.log(`     opened the app ${seen[0].at - at} ms before the whole request reached the model`); const asked = JSON.stringify(seen[0].body.messages); assert.match(asked, /Already done while I was speaking: Open calculator/); assert.match(asked, /manager/i); assert.ok(seen[0].at > at);
    await until('stopped by voice', async () => await status() === 'idle', 30000); assert.equal(seen.length, 1, 'the other person changed nothing'); assert.equal(readFileSync(opened, 'utf8').trim().split('\n').length, 1);
    const names = (await call('events')).map(e => e.name); for (const n of ['audio:started', 'audio:partial-transcript', 'audio:completed', 'task:started', 'vision:frame-updated', 'computer:action-completed', 'task:cancelled']) assert.ok(names.includes(n), n); console.log('     measured:', JSON.stringify((await call('history')).speed.live));
  });
  console.log(`\n${passed} end-to-end checks passed`);
} finally { await Promise.race([dive.close().catch(() => {}), sleep(4000)]); server.close(); for (const p of kids) p.kill(); setTimeout(() => process.exit(), 500); }
