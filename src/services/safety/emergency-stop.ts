import { EventEmitter } from 'node:events';

type Point = { x: number; y: number };
const ESC = 1, DOUBLE_ESC_MS = 600, ECHO_MS = 500, TRAVEL_PX = 24, GRACE_MS = 900;

/**
 * Watches global input and tells the user's own mouse and keyboard apart from NoDive's.
 * Every synthetic event is announced first with expect*(); anything unannounced is the user.
 * Emits 'takeover' (reason), 'stop' (Escape twice), and 'input' (kind, point) for what the user does while not watched.
 */
export class Takeover extends EventEmitter {
  active = false;
  private moves: (Point & { t: number })[] = [];
  private last?: Point;
  private clickUntil = 0;
  private keyUntil = 0;
  private typing: { until: number; left: number }[] = [];
  private slip = 0;
  private graceUntil = 0;
  private escapes = 0;
  private lastEsc = 0;
  constructor(private now = () => Date.now()) { super(); }

  expectMove(p: Point) { const t = this.now(); this.moves = [...this.moves.filter(m => t - m.t < ECHO_MS), { ...p, t }]; this.last = p; }
  expectClick() { this.slip = 0; this.clickUntil = this.now() + 250; }
  expectKeys(escapes: number) { this.keyUntil = this.now() + 250; this.escapes += escapes; }
  /**
   * Text about to be typed key by key: one key press for a small letter, two for a capital, up to three for a sign. Any
   * press beyond that is the user's, so their typing is noticed even in the middle of NoDive's.
   */
  expectText(text: string) { const t = this.now(); this.typing = [...this.typing.filter(k => k.until > t && k.left > 0), ...[...text].map(c => ({ until: t + 250, left: /[a-z \n\t]/.test(c) ? 1 : /[A-Z]/.test(c) ? 2 : 3 }))]; }
  /** Where the pointer really is between two steps of a glide. If the user keeps pulling it away, the glide is given up instead of fighting them. */
  glide(p: Point) {
    const t = this.now(); if (!this.active || t < this.graceUntil || !this.last || this.moves.some(m => t - m.t < ECHO_MS && Math.abs(m.x - p.x) <= 3 && Math.abs(m.y - p.y) <= 3)) return;
    this.slip += Math.hypot(p.x - this.last.x, p.y - this.last.y);
    if (this.slip > TRAVEL_PX) this.takeover('mouse');
  }
  /** Start watching. For a moment pointer travel is ignored: the hand is still leaving the Approve or Resume button. */
  arm(at: Point) { this.active = true; this.graceUntil = this.now() + GRACE_MS; this.last = at; this.moves = []; this.typing = []; this.escapes = 0; this.slip = 0; }
  disarm() { this.active = false; }

  onMove(p: Point) {
    const t = this.now();
    if (!this.active) { this.last = p; this.emit('input', 'move', p); return; }
    if (this.moves.some(m => t - m.t < ECHO_MS && Math.abs(m.x - p.x) <= 3 && Math.abs(m.y - p.y) <= 3)) return;
    if (t < this.graceUntil) { this.last = p; return; }
    // Small nudges (a bumped desk) are ignored; real travel is not.
    if (!this.last || Math.hypot(p.x - this.last.x, p.y - this.last.y) > TRAVEL_PX) this.takeover('mouse');
  }
  onButton(p?: Point, wheel = false) { if (!this.active) this.emit('input', wheel ? 'wheel' : 'click', p); else if (this.now() > this.clickUntil) this.takeover('mouse'); }
  onKey(code: number) {
    if (!this.active) this.emit('input', 'key');
    if (code === ESC) {
      if (this.escapes > 0) { this.escapes--; return; }
      const t = this.now();
      if (t - this.lastEsc < DOUBLE_ESC_MS) { this.lastEsc = 0; this.emit('stop', 'Escape pressed twice'); return; }
      this.lastEsc = t;
      if (this.active) this.takeover('keyboard');
    } else if (this.active && this.now() > this.keyUntil) {
      const mine = this.typing.find(k => k.until > this.now() && k.left > 0);
      if (mine) mine.left--; else this.takeover('keyboard');
    }
  }
  private takeover(by: string) { this.active = false; this.emit('takeover', by); }

  /** Attach to the OS-wide input hook. */
  start(hook: { on(e: string, f: (ev: any) => void): any; start(): void }) {
    hook.on('mousemove', e => this.onMove(e));
    hook.on('mousedown', e => this.onButton(e));
    hook.on('wheel', e => this.onButton(e, true));
    hook.on('keydown', e => this.onKey(e.keycode));
    hook.start();
  }
}
