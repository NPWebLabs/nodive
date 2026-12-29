import { execFile, spawn } from 'node:child_process';
import { shell } from 'electron';
import type { Rect } from '../../shared/types/index.ts';
import type { Accessibility } from './accessibility.ts';
import { libnut } from './native.ts';

export interface Win { handle: number; title: string; rect: Rect }
const run = (cmd: string, args: string[]) => new Promise<string>((res, rej) => execFile(cmd, args, { timeout: 10_000 }, (e, out, err) => e ? rej(new Error(err.trim() || e.message)) : res(out)));

/** Parts of Windows itself that count as windows but are never what the user works in. */
const SHELL = /^(TaskbarExtendedUIFlyout|PopupHost|Windows Default Lock Screen|Windows Input Experience)$/;

export class WindowController {
  /** Our own window titles, which are never listed or controlled. */
  readonly own = new Set<string>();
  constructor(private ax: Accessibility) {}

  private read(handle: number): Win | null {
    try { const title = String(libnut.getWindowTitle(handle) ?? '').trim(), rect = libnut.getWindowRect(handle); return title && !SHELL.test(title) && rect.width > 40 && rect.height > 20 ? { handle, title, rect } : null; } catch { return null; }
  }
  list(): Win[] {
    try { return (libnut.getWindows() as number[]).map(h => this.read(h)).filter((w): w is Win => !!w && !this.own.has(w.title)); } catch { return []; }
  }
  active(): Win | null { try { const w = this.read(libnut.getActiveWindow()); return w && !this.own.has(w.title) ? w : null; } catch { return null; } }

  /**
   * Whether one of our windows really has the keyboard. Electron can go on saying so after Windows has put another app in
   * front, so there the system's own answer counts.
   */
  hasFocus(w: { isFocused(): boolean }): boolean { return w.isFocused() && !(process.platform === 'win32' && this.active()); }

  find(title: string): Win {
    const q = String(title ?? '').toLowerCase().trim(), all = this.list();
    const hit = q && (all.find(w => w.title.toLowerCase() === q) ?? all.find(w => w.title.toLowerCase().includes(q)));
    if (!hit) throw new Error(`No open window matches "${title}". Open windows: ${all.map(w => w.title).slice(0, 15).join(' | ') || 'none'}`);
    return hit;
  }
  focus(w: Win) { libnut.focusWindow(w.handle); }

  async control(w: Win, action: 'minimize' | 'maximize' | 'restore' | 'close') {
    if (process.platform === 'win32') return this.ax.call('window', { handle: w.handle, action: { minimize: 'Minimized', maximize: 'Maximized', restore: 'Normal', close: 'close' }[action] }, 3000);
    if (process.platform === 'darwin') {
      this.focus(w);
      const button = { minimize: 'AXMinimizeButton', maximize: 'AXZoomButton', restore: 'AXZoomButton', close: 'AXCloseButton' }[action];
      return run('osascript', ['-e', `tell application "System Events" to tell (first process whose frontmost is true) to click (first button of window 1 whose subrole is "${button}")`]);
    }
    throw new Error('Window buttons are not supported on Linux. Click them instead.');
  }

  async openApp(name: string): Promise<string> {
    if (typeof name !== 'string' || !/^[\p{L}\p{N} ._+&()'-]{1,80}$/u.test(name)) throw new Error('Give the app name as shown in the Start menu or Applications folder.');
    if (process.platform === 'win32') {
      const hit = await this.ax.call('open', { name }, 10_000);
      if (!hit) throw new Error(`No installed app matches "${name}".`);
      return hit;
    }
    if (process.platform === 'darwin') { await run('open', ['-a', name]); return name; }
    if (!/^[\w.-]+$/.test(name)) throw new Error('Give the command name.');
    await new Promise<void>((res, rej) => { const p = spawn(name, [], { detached: true, stdio: 'ignore' }); p.once('spawn', () => { p.unref(); res(); }); p.once('error', () => rej(new Error(`"${name}" is not installed.`))); });
    return name;
  }
  async openUrl(url: string) {
    const u = new URL(/^[a-z]+:/i.test(url) ? url : `https://${url}`);
    if (u.protocol !== 'https:' && u.protocol !== 'http:') throw new Error('Only web addresses can be opened.');
    await shell.openExternal(u.href);
    return u.href;
  }
}
