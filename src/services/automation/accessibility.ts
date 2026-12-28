import { execFile, spawn, type ChildProcessWithoutNullStreams } from 'node:child_process';
import { createInterface } from 'node:readline';
import type { Rect } from '../../shared/types/index.ts';
import { assetFile } from '../../shared/paths.ts';

export interface UiElement { label: string; type: string; rect?: Rect; password?: boolean; process?: string }

const MAC_FOCUS = `(() => { const se = Application('System Events'); const p = se.processes.whose({frontmost: true})[0]; let e = null;
try { e = p.attributes.byName('AXFocusedUIElement').value(); } catch (_) {}
const g = f => { try { return f() || ''; } catch (_) { return ''; } };
return JSON.stringify({ process: p.name(), label: e ? g(() => e.title()) || g(() => e.description()) : '', type: e ? g(() => e.role()).replace('AX','').toLowerCase().replace('textfield','edit').replace('textarea','edit') : '', password: !!e && g(() => e.subrole()) === 'AXSecureTextField' }); })()`;

/** Reads control names from the OS. Every call can return null; callers then fall back to OCR. */
export class Accessibility {
  private proc?: ChildProcessWithoutNullStreams;
  private waiting = new Map<number, { resolve(v: any): void; reject(e: Error): void }>();
  private seq = 0;
  private failures = 0;

  start() {
    if (process.platform !== 'win32' || this.proc || this.failures > 3) return;
    const p = spawn('powershell.exe', ['-NoLogo', '-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-File', assetFile('win-ui.ps1')], { windowsHide: true });
    this.proc = p;
    createInterface({ input: p.stdout }).on('line', line => {
      try { const m = JSON.parse(line); const w = this.waiting.get(m.id); this.waiting.delete(m.id); if (m.ok) w?.resolve(m.result); else w?.reject(new Error(m.error)); } catch { /* stray output */ }
    });
    p.stderr.resume(); p.stdin.on('error', () => {});
    const gone = () => { if (this.proc !== p) return; this.proc = undefined; this.failures++; for (const w of this.waiting.values()) w.reject(new Error('Accessibility helper stopped')); this.waiting.clear(); };
    p.on('error', gone); p.on('exit', gone);
  }
  stop() { const p = this.proc; this.proc = undefined; p?.kill(); }

  call(op: string, args: object = {}, timeout = 1200): Promise<any> {
    this.start();
    const p = this.proc;
    if (!p) return Promise.reject(new Error('Accessibility is not available'));
    const id = ++this.seq;
    return new Promise((resolve, reject) => {
      const t = setTimeout(() => { this.waiting.delete(id); reject(new Error('Accessibility timed out')); }, timeout);
      this.waiting.set(id, { resolve: v => { clearTimeout(t); resolve(v); }, reject: e => { clearTimeout(t); reject(e); } });
      p.stdin.write(JSON.stringify({ id, op, ...args }) + '\n');
    });
  }

  async at(p: { x: number; y: number }): Promise<UiElement | null> {
    if (process.platform !== 'win32') return null;
    const e: UiElement | null = await this.call('at', p).catch(() => null);
    // An element that does not contain the point means the coordinates disagree, so its name can't be trusted.
    const r = e?.rect;
    return r && p.x >= r.x - 2 && p.y >= r.y - 2 && p.x <= r.x + r.width + 2 && p.y <= r.y + r.height + 2 ? e : null;
  }
  async focused(): Promise<UiElement | null> {
    if (process.platform === 'win32') return this.call('focused').catch(() => null);
    if (process.platform === 'darwin') return new Promise(res => execFile('osascript', ['-l', 'JavaScript', '-e', MAC_FOCUS], { timeout: 1500 }, (err, out) => { try { res(err ? null : JSON.parse(out)); } catch { res(null); } }));
    return null;
  }
  async list(handle: number): Promise<UiElement[]> {
    if (process.platform !== 'win32') return [];
    return (await this.call('list', { handle }, 4000).catch(() => null)) ?? [];
  }
}
