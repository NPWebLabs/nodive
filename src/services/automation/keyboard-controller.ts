import { clipboard, ClipboardItem } from 'electron';
import { sleep } from '../ai/streaming.ts';
import { libnut } from './native.ts';
import type { Takeover } from '../safety/emergency-stop.ts';
import { parseCombo } from './keys.ts';

const mac = process.platform === 'darwin';
const win = process.platform === 'win32';
// Windows 11 Notepad loses and repeats characters typed in bursts, so type one at a time there and paste sooner.
const PASTE_FROM = win ? 60 : 160, CHUNK = win ? 1 : 24, PAUSE = win ? 15 : 8;

export class KeyboardController {
  constructor(private takeover: Takeover) {}

  async press(text: string, repeat: number, signal: AbortSignal) {
    const { key, mods } = parseCombo(text, process.platform);
    for (let i = 0; i < repeat; i++) {
      signal.throwIfAborted();
      this.takeover.expectKeys(key === 'escape' ? 1 : 0);
      libnut.keyTap(key, mods);
      if (repeat > 1) await sleep(25, signal);
    }
    this.takeover.expectKeys(0);
  }

  async hold(text: string, seconds: number, signal: AbortSignal) {
    const { key, mods } = parseCombo(text, process.platform);
    try {
      libnut.keyToggle(key, 'down', mods);
      for (let t = 0; t < seconds * 1000; t += 100) { this.takeover.expectKeys(0); await sleep(100, signal); }
    } finally { libnut.keyToggle(key, 'up', mods); }
  }

  /** Runs `fn` while modifier keys are held, for actions such as ctrl+click. */
  async withModifiers<T>(text: string | undefined, fn: () => Promise<T>): Promise<T> {
    const keys = text ? text.split('+').map(k => parseCombo(k, process.platform).key) : [];
    this.takeover.expectKeys(0);
    try { for (const k of keys) libnut.keyToggle(k, 'down', []); return await fn(); } finally { for (const k of keys) libnut.keyToggle(k, 'up', []); this.takeover.expectKeys(0); }
  }

  async type(text: string, signal: AbortSignal) {
    // Per-key typing mangles scripts such as Devanagari, so anything beyond ASCII is pasted too.
    const saved = text.length >= PASTE_FROM || /[^\x00-\x7f]/.test(text) ? await this.copyClipboard() : null;
    if (saved) return this.paste(text, saved, signal);
    for (const chunk of text.replace(/\r\n?/g, '\n').match(new RegExp(`[^\\n\\t]{1,${CHUNK}}|\\n|\\t`, 'gu')) ?? []) {
      signal.throwIfAborted();
      if (win) this.takeover.expectText(chunk); else this.takeover.expectKeys(0); // elsewhere the number of key events is not known
      if (chunk === '\n') libnut.keyTap('enter', []);
      else if (chunk === '\t') libnut.keyTap('tab', []);
      else libnut.typeString(chunk);
      await sleep(PAUSE, signal);
    }
    if (!win) this.takeover.expectKeys(0);
  }

  /** Long text is pasted: faster, and line breaks cannot trigger "send". The user's clipboard is put back. */
  private async paste(text: string, saved: ClipboardItem[], signal: AbortSignal) {
    await clipboard.writeText(text);
    try {
      // Other apps see the new text a moment later, and would otherwise paste nothing.
      for (let n = 0; n < 20 && await clipboard.readText() !== text; n++) await sleep(20, signal);
      await sleep(80, signal);
      this.takeover.expectKeys(0);
      libnut.keyTap('v', [mac ? 'cmd' : 'control']);
      await sleep(450, signal);
    } finally { if (saved.length) await clipboard.write(saved); else clipboard.clear(); }
  }
  /** A copy of the clipboard, or null if it holds only things such as copied files that cannot be put back. */
  private async copyClipboard(): Promise<ClipboardItem[] | null> {
    try {
      const items = (await clipboard.read()).filter(i => i.types.length);
      return await Promise.all(items.map(async item => {
        const types = item.types.filter(t => /^(text\/(plain|html|rtf)|image\/png)$/.test(t));
        if (!types.length) throw new Error('Not restorable');
        return new ClipboardItem(Object.fromEntries(await Promise.all(types.map(async t => [t, await item.getType(t) as Blob] as const))));
      }));
    } catch { return null; }
  }
}
