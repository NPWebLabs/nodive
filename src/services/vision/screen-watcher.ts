import { difference } from './screen-analysis.ts';

export interface WatcherDeps {
  grab(): Promise<{ sig: Uint8Array }>;
  window(): string;
  frame(ms: number): void;
  changed(share: number, window: string): void;
}
const FAST = 350, SLOW = 3000;

/**
 * Follows the screen while NoDive is listening or working, and is off at rest. Looks more often while things move and
 * backs off when they do not. Frames are compared and dropped here: nothing is stored or sent.
 */
export class ScreenWatcher {
  private timer?: NodeJS.Timeout;
  private on = false;
  private last?: Uint8Array;
  private pause = FAST;
  private title = '';
  private log: { at: number; title: string }[] = [];
  /** When the screen last changed, for callers that wait for it. */
  constructor(private d: WatcherDeps) {}
  get running() { return this.on; }
  get interval() { return this.pause; }

  set(on: boolean) {
    if (on === this.on) return;
    this.on = on; clearTimeout(this.timer);
    if (on) { this.pause = FAST; this.last = undefined; this.title = this.d.window(); this.log = []; this.next(0); }
  }
  private next(ms: number) { this.timer = setTimeout(() => void this.look(), ms); }
  async look() {
    const from = performance.now();
    try {
      const { sig } = await this.d.grab(), took = performance.now() - from;
      if (!this.on) return;
      this.d.frame(took);
      const share = this.last ? difference(this.last, sig) : 0, title = this.d.window(), moved = !!title && title !== this.title;
      this.last = sig;
      if (moved) { this.title = title; this.log = [...this.log.slice(-4), { at: Date.now(), title }]; }
      if (share > 0.003 || moved) { this.pause = FAST; this.d.changed(share, title); }
      else this.pause = Math.min(SLOW, this.pause * 1.5);
      this.pause = Math.max(this.pause, took * 8); // a slow computer never spends more than about an eighth of its time on this
    } catch { this.pause = SLOW; }
    if (this.on) this.next(this.pause);
  }
  /** Windows that came to the front since the last call, oldest first. */
  recent(allowed: (title: string) => boolean): string { const l = this.log.filter(e => allowed(e.title)); this.log = []; return l.length > 1 ? `Came to the front recently: ${l.map(e => `"${e.title.replace(/\s+/g, ' ').slice(0, 60)}"`).join(', then ')}.` : ''; }
}
