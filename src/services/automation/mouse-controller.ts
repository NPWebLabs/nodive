import { sleep } from '../ai/streaming.ts';
import type { Takeover } from '../safety/emergency-stop.ts';
import { libnut } from './native.ts';

type Point = { x: number; y: number };
export class MouseController {
  private held = false;
  constructor(private takeover: Takeover, private speed: () => number) {}
  position(): Point { return libnut.getMousePos(); }

  /** Glide to a point. Speed 10 jumps straight there; 1 is slow enough to follow. */
  async move(to: Point, signal: AbortSignal) {
    const from = this.position(), dist = Math.hypot(to.x - from.x, to.y - from.y), speed = this.speed();
    const steps = speed >= 10 ? 1 : Math.max(1, Math.round(Math.min(900, 120 + dist * 0.5) / speed / 1.2 / 8));
    for (let i = 1; i <= steps; i++) {
      if (i > 1) this.takeover.glide(this.position());
      signal.throwIfAborted();
      const t = i / steps, e = t < 0.5 ? 4 * t ** 3 : 1 - (-2 * t + 2) ** 3 / 2;
      const p = { x: Math.round(from.x + (to.x - from.x) * e), y: Math.round(from.y + (to.y - from.y) * e) };
      this.takeover.expectMove(p);
      if (this.held && process.platform === 'darwin') libnut.dragMouse(p.x, p.y); else libnut.moveMouse(p.x, p.y);
      if (i < steps) await sleep(8, signal);
    }
  }
  async click(button: 'left' | 'right' | 'middle', count: number, signal: AbortSignal) {
    for (let i = 0; i < count; i++) {
      signal.throwIfAborted();
      this.takeover.expectClick();
      if (count === 2 && process.platform === 'darwin') { libnut.mouseClick(button, true); return; } // macOS needs a click count of 2
      libnut.mouseClick(button, false);
      if (i < count - 1) await sleep(60, signal);
    }
  }
  toggle(down: boolean) { this.takeover.expectClick(); libnut.mouseToggle(down ? 'down' : 'up', 'left'); this.held = down; }
  async drag(from: Point, to: Point, signal: AbortSignal) {
    await this.move(from, signal);
    this.toggle(true);
    try { await sleep(90, signal); await this.move(to, signal); await sleep(90, signal); } finally { this.toggle(false); }
  }
  async scroll(dir: string, amount: number, signal: AbortSignal) {
    const unit = process.platform === 'win32' ? 120 : process.platform === 'darwin' ? 10 : 1;
    const dx = dir === 'left' ? 1 : dir === 'right' ? -1 : 0, dy = dir === 'up' ? 1 : dir === 'down' ? -1 : 0;
    if (!dx && !dy) throw new Error('scroll_direction must be up, down, left or right.');
    for (let i = 0; i < amount; i++) { signal.throwIfAborted(); this.takeover.expectClick(); libnut.scrollMouse(dx * unit, dy * unit); await sleep(12, signal); }
  }
  release() { if (this.held) this.toggle(false); }
}
