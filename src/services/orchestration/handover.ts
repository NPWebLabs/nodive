import type { Activity } from '../../shared/types/index.ts';
import { difference } from '../vision/screen-analysis.ts';

export interface HandoverDeps {
  /** Compared on this computer and dropped. Never stored or sent. */
  grab(): Promise<{ sig: Uint8Array }>;
  window(): string;
  /** Titles of blocked apps are left out. */
  allowed(title: string): boolean;
  /** True while the user is busy, false once they have been still for a moment. */
  busy(on: boolean): void;
}
const STILL_MS = 2500, LOOK_MS = 500;
interface Session { from: number; before: Promise<Uint8Array | null>; clicks: number; keys: number; scrolled: boolean; windows: string[]; title: string; touched: number; busy: boolean; timer: NodeJS.Timeout }

/**
 * Notes what happens while the user has control, so that the task can be picked up from what is really there.
 * It counts clicks and keys but never records which, and it never gives control back by itself.
 */
export class Handover {
  private s?: Session;
  constructor(private d: HandoverDeps, private now = () => Date.now()) {}
  get running() { return !!this.s; }

  begin() {
    if (this.s) return;
    const at = this.now(), title = this.d.window();
    this.s = { from: at, before: this.d.grab().then(f => f.sig, () => null), clicks: 0, keys: 0, scrolled: false, windows: [], title, touched: at, busy: true, timer: setInterval(() => this.tick(), LOOK_MS) };
    this.d.busy(true);
  }
  /** One movement, click, key or turn of the wheel by the user. */
  input(kind: 'move' | 'click' | 'key' | 'wheel') {
    const { s } = this; if (!s) return;
    s.touched = this.now();
    if (kind === 'click') s.clicks++; else if (kind === 'key') s.keys++; else if (kind === 'wheel') s.scrolled = true;
    if (!s.busy) { s.busy = true; this.d.busy(true); }
  }
  tick() {
    const { s } = this; if (!s) return;
    const title = this.d.window();
    if (title && title !== s.title) { s.title = title; if (this.d.allowed(title)) s.windows = [...s.windows.slice(-5), title]; }
    if (s.busy && this.now() - s.touched >= STILL_MS) { s.busy = false; this.d.busy(false); }
  }
  /** Stop watching, and compare the screen now with the moment the user took over. */
  async end(): Promise<Activity | undefined> {
    this.tick();
    const { s } = this; if (!s) return undefined;
    this.s = undefined; clearInterval(s.timer);
    const [a, b] = await Promise.all([s.before, this.d.grab().then(f => f.sig, () => null)]);
    return { ms: this.now() - s.from, clicks: s.clicks, keys: s.keys, scrolled: s.scrolled, windows: s.windows, changed: a && b ? difference(a, b) : null };
  }
  cancel() { if (this.s) clearInterval(this.s.timer); this.s = undefined; }
}
