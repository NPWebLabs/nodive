/** Smoke test of the packaged Windows build under Wine: drives Notepad. Usage: node windows.mjs <path to NoDive.exe> */
import assert from 'node:assert/strict';
import { execSync, spawn } from 'node:child_process';
import { openSync, readFileSync } from 'node:fs';
import { createServer } from 'node:http';
import { chromium } from 'playwright-core';
const sleep = ms => new Promise(r => setTimeout(r, ms)), exe = process.argv[2];
let script = []; const seen = [], fresh = `Dive Test ${Date.now()}`;
const server = createServer((req, res) => { let raw = ''; req.on('data', d => { raw += d; }).on('end', () => {
  if (req.method === 'GET') return res.end('{"data":[{"id":"m"}]}');
  const body = JSON.parse(raw), check = /Before this counts as finished/.test(JSON.stringify(body.messages.at(-1))); if (!check) seen.push(body); const next = check ? [{ use: 'finish_task', input: { outcome: 'done', evidence: 'Seen on the screen.' } }] : script.shift() ?? [{ text: 'End.' }], blocks = typeof next === 'function' ? next(body) : next;
  res.writeHead(200, { 'content-type': 'text/event-stream' });
  res.end([...blocks.map((b, index) => ({ choices: [{ delta: b.text ? { content: b.text } : { tool_calls: [{ index, id: `c${Math.random()}`, function: { name: b.use, arguments: JSON.stringify(b.input ?? {}) } }] } }] })), { choices: [{ delta: {}, finish_reason: 'stop' }] }].map(e => `data: ${JSON.stringify(e)}\n\n`).join(''));
}); }).listen(8123, '127.0.0.1');
spawn('wine', ['notepad'], { stdio: 'ignore' }); await sleep(3000);
const out = openSync('/tmp/nodive-wine.log', 'w');
spawn('wine', [exe, '--no-sandbox', '--disable-gpu', '--remote-debugging-port=9333'], { stdio: ['ignore', out, out] }); // Wine needs plain files here, not sockets
let browser; for (let i = 0; i < 60 && !browser; i++) { await sleep(1000); browser = await chromium.connectOverCDP('http://127.0.0.1:9333').catch(() => null); }
if (!browser) { console.log(readFileSync('/tmp/nodive-wine.log', 'utf8').slice(-3000)); process.exit(1); }
let page; for (let i = 0; i < 20 && !page; i++) { page = browser.contexts()[0].pages().find(p => p.url().includes('index.html')); await sleep(500); }
const call = (m, ...a) => page.evaluate(([m, a]) => window.dive.call(m, ...a), [m, a]);
const shoot = n => execSync(`import -window root /tmp/t/${n}.png 2>/dev/null || python3 -c "from Xlib import display,X;from PIL import Image;r=display.Display().screen().root;g=r.get_geometry();i=r.get_image(0,0,g.width,g.height,X.ZPixmap,0xffffffff);Image.frombytes('RGB',(g.width,g.height),i.data,'raw','BGRX').save('/tmp/t/${n}.png')"`);
const steps = () => page.evaluate(() => [...document.querySelectorAll('#steps li')].map(e => `${e.className}: ${e.textContent}`));
const task = async (t, s) => { script = s; seen.length = 0; await call('say', t); for (let i = 0; i < 300; i++) { await sleep(100); if (await page.getAttribute('#shell', 'data-status') === 'idle') return; } throw new Error('still running'); };
try {
  await sleep(2500); const st = await call('state'); console.log('platform', st.platform, st.version);
  await call('set', { onboarded: true, askStart: false, provider: 'ollama', overlay: false }); await call('set', { baseUrl: 'http://127.0.0.1:8123/v1', model: 'm', mouseSpeed: 9 });
  try { await call('setKey', 'claude', 'secret-test'); console.log('key storage', (await call('state')).keys.claude); } catch (e) { console.log('key storage', e.message); }
  await task('list', [[{ use: 'list_windows' }], [{ text: 'ok' }]]); console.log('windows:', seen[1].messages.at(-1).content);
  await task('type', [[{ use: 'focus_window', input: { title: 'Notepad' } }, { use: 'type', input: { text: 'Hello from NoDive on Windows' } }, { use: 'key', input: { text: 'Return' } }, { use: 'type', input: { text: 'Namaste नमस्ते ₹500' } }], [{ use: 'read_screen' }], [{ text: 'ok' }]]);
  console.log(await steps()); console.log('screen text:', seen[2].messages.at(-1).content?.slice?.(0, 500)); shoot('win1');
  await task('press ctrl+a', []); await task('press delete', []); await task('type "Quick commands work"', []); const back = await call('undo').then(u => u.message, e => e.message); console.log('undo:', back, '| summary sent:', JSON.stringify(seen).includes('Screen: front')); console.log('instant:', await steps(), 'model calls', seen.length); shoot('win2');
  await task('files', [[{ use: 'create_folder', input: { path: `Desktop/${fresh}` } }, { use: 'write_file', input: { path: `Desktop/${fresh}/a.docx`, content: '# Hello\n\nनमस्ते from Windows' } }, { use: 'write_file', input: { path: `Desktop/${fresh}/a.xlsx`, rows: [['A', 'B'], [1, 2]] } }], [{ use: 'read_file', input: { path: `Desktop/${fresh}/a.docx` } }, { use: 'list_folder', input: { path: `Desktop/${fresh}` } }, { use: 'read_file', input: { path: 'C:/Windows/win.ini' } }], [{ text: 'Saved.' }]].map((x, i) => i === 1 ? () => { setTimeout(async () => { console.log('asked:', await page.textContent('#approval-reason')); await call('stop'); }, 2500); return x; } : x));
  console.log('files:', await steps()); console.log(JSON.stringify(seen[1].messages.slice(-3).map(m => m.content))); console.log('undo file:', await call('undo').then(u => u.message, e => e.message)); shoot('win3');
  console.log('pill:', await page.getAttribute('#bar', 'data-size'), await page.evaluate(() => [screenX, screenY, innerWidth, innerHeight, window.robot.mood]));
  await sleep(5000); console.log('settled:', await page.evaluate(() => window.robot.mood)); shoot('win4');
  if (process.env.E2E_TALK) {
    const { WebSocket } = await import('ws'), m = await call('mic'), pcm = readFileSync(process.env.E2E_TALK).subarray(44), sock = new WebSocket(`ws://127.0.0.1:${m.port}/?token=${m.token}`);
    await new Promise((ok, no) => { sock.onopen = ok; sock.onerror = no; }); seen.length = 0; script = [[{ use: 'wait', input: { duration: 28 } }]];
    for (let i = 0; i < pcm.length; i += 1024) { sock.send(pcm.subarray(i, i + 1024)); await sleep(31); }
    await sleep(2500); console.log('spoken requests:', seen.map(q => JSON.stringify(q.messages.at(-1).content.filter(c => c.type === 'text').map(c => c.text)))); console.log('after spoken stop:', (await call('state')).status, JSON.stringify((await call('history')).speed.live)); sock.close();
  }
  const mic = await call('mic').then(a => `ready on ${a.port}`, e => e.message); console.log('speech engine', mic);
} catch (e) { shoot('win1'); console.log('FAILED', e.message, await steps().catch(() => '')); process.exitCode = 1; }
console.log(readFileSync('/tmp/nodive-wine.log', 'utf8').split('\n').filter(l => /Error|cannot|failed/i.test(l) && !/wine|gpu|fixme/i.test(l)).slice(0, 8).join('\n'));
await call('quit').catch(() => {}); await sleep(1000); execSync('wineserver -k || true'); process.exit();
