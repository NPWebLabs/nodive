import { globalShortcut } from 'electron';

export class ShortcutManager {
  private current = '';
  constructor(private action: () => void) {}
  /** Switch to a new shortcut, keeping the old one if the new one is taken or not valid. */
  set(accelerator: string): boolean {
    if (accelerator === this.current) return true;
    let ok = false;
    try { ok = globalShortcut.register(accelerator, this.action); } catch { /* not a valid shortcut */ }
    if (ok) { if (this.current) globalShortcut.unregister(this.current); this.current = accelerator; }
    return ok;
  }
  clear() { if (this.current) globalShortcut.unregister(this.current); this.current = ''; }
  dispose() { globalShortcut.unregisterAll(); }
}
