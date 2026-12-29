import { BrowserWindow, screen, type Display } from 'electron';
import type { AgentStatus, Mode, Rect, Shape } from '../shared/types/index.ts';
import type { Diagram } from '../services/agent/diagram.ts';
import type { WindowController } from '../services/automation/window-controller.ts';
import { nativeBounds } from '../services/vision/screen-capture.ts';
import { lockDown, pageUrl, webPreferences } from './window-manager.ts';

const TITLE = 'NoDive overlay';
/** A click-through window over the controlled display. It is excluded from screen capture. */
export class OverlayManager {
  private win?: BrowserWindow;
  private ready = Promise.resolve();
  private drawn = false;
  private at: Display = screen.getPrimaryDisplay();
  /** Nothing else to show, so the arrow keeps to the user's pointer. */
  private free = true;
  private hearing = false;
  private last = '';
  private timer: NodeJS.Timeout;
  constructor(windows: WindowController, private display: () => Display, private enabled: () => boolean, private follows: () => boolean) { windows.own.add(TITLE); this.timer = setInterval(() => this.follow(), 16); }

  private open() {
    if (!this.win || this.win.isDestroyed()) {
      const win = this.win = new BrowserWindow({ title: TITLE, frame: false, transparent: true, hasShadow: false, focusable: false, skipTaskbar: true, resizable: false, show: false, enableLargerThanScreen: true, webPreferences: webPreferences() });
      win.setIgnoreMouseEvents(true); win.setContentProtection(true); win.setAlwaysOnTop(true, 'screen-saver', -1);
      win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
      win.on('page-title-updated', e => e.preventDefault());
      lockDown(win);
      this.ready = win.loadURL(pageUrl('overlay.html'));
    }
    const want = this.at.bounds, has = this.win.getBounds();
    if (has.x !== want.x || has.y !== want.y || has.width !== want.width || has.height !== want.height) this.win.setBounds(want);
    if (!this.win.isVisible()) this.win.showInactive();
    return this.win;
  }
  private send(msg: object) { if (this.enabled()) { const w = this.open(); void this.ready.then(() => { if (!w.isDestroyed()) w.webContents.send('overlay', msg); }); } }
  /** Native screen coordinates to overlay CSS pixels, which accounts for display scaling. */
  private local(x: number, y: number) { const d = this.at, n = nativeBounds(d); return { x: (x - n.x) / n.width * d.bounds.width, y: (y - n.y) / n.height * d.bounds.height }; }

  /** While nothing runs, stay beside the user's pointer on whichever screen it is. Only the pointer's position is read. */
  private follow() {
    if (!this.free) return;
    if (!this.enabled() || !this.follows()) { if (this.last) { this.last = ''; this.tell({ type: 'state', state: 'gone' }); this.tuck(); } return; }
    const c = screen.getCursorScreenPoint(), key = `${c.x},${c.y}`;
    if (key === this.last) return;
    this.last = key;
    if (!this.drawn) this.at = screen.getDisplayNearestPoint(c);
    this.send({ type: 'cursor', x: c.x - this.at.bounds.x, y: c.y - this.at.bounds.y });
  }
  /** Close the window once the fade is over, unless something is still drawn in it. */
  private tuck() { clearTimeout(this.hide); this.hide = setTimeout(() => { this.hide = undefined; if (!this.drawn && !this.last) this.win?.hide(); }, 250); }
  private rest() { this.hide = undefined; this.free = true; this.hearing = false; this.last = ''; if (this.enabled() && this.follows()) this.follow(); else { this.tell({ type: 'state', state: 'gone' }); this.tuck(); } }
  private settle(ms: number) { clearTimeout(this.hide); this.hide = setTimeout(() => this.rest(), ms); }
  /** NoDive's own place on the screen: where it last acted, or below the robot. Used instead of the user's pointer unless they asked it to follow. */
  private own?: { x: number; y: number };
  private start(user: { x: number; y: number }) {
    if (this.follows()) return user;
    const n = nativeBounds(this.at), { own } = this;
    return own && own.x >= n.x && own.x < n.x + n.width && own.y >= n.y && own.y < n.y + n.height ? own : { x: Math.round(n.x + n.width / 2), y: Math.round(n.y + n.height * 0.2) };
  }
  private take() { clearTimeout(this.hide); this.hide = undefined; this.free = false; this.hearing = false; this.at = this.display(); }
  private keep(ms: number) { clearTimeout(this.fade); if (this.drawn) this.fade = setTimeout(() => this.wipe(), ms); } // drawings never outstay their use
  private wipe() { clearTimeout(this.fade); this.drawn = false; this.tell({ type: 'shapes', shapes: [] }); this.tell({ type: 'diagram' }); if (this.free && !this.last) this.tuck(); }

  shapes(list: Shape[], keep: boolean) {
    this.at = this.display();
    this.drawn = list.length > 0 || (keep && this.drawn);
    this.keep(60_000);
    this.send({ type: 'shapes', keep, shapes: list.map(s => { const a = this.local(s.x, s.y), b = s.x2 != null ? this.local(s.x2, s.y2!) : null; return { ...s, ...a, x2: b?.x, y2: b?.y }; }) });
  }
  /** Draw a diagram on paper. `spot` is where to centre it, `avoid` is our own window; both in native coordinates. */
  diagram(d: Diagram, spot?: { x: number; y: number }, avoid?: Rect | null) {
    this.at = this.display(); this.drawn = true; this.keep(300_000);
    const a = avoid && this.local(avoid.x, avoid.y), b = avoid && this.local(avoid.x + avoid.width, avoid.y + avoid.height);
    this.send({ type: 'diagram', diagram: d, spot: spot && this.local(spot.x, spot.y), avoid: a && b && { ...a, width: b.x - a.x, height: b.y - a.y } });
  }
  focus(id: string) { this.keep(300_000); this.tell({ type: 'focus', id }); }
  erase() { this.wipe(); }
  pointer(p: { x: number; y: number }, label: string) { this.take(); this.own = p; this.send({ type: 'pointer', ...this.local(p.x, p.y), label }); }
  /** Keep the companion in step with the task. It starts from its own place. */
  state(status: AgentStatus, user: { x: number; y: number }, mode: Mode, theme: string) {
    if (status === 'idle') { if (!this.free && !this.hide) this.settle(400); return; }
    this.take(); const from = this.start(user);
    this.send({ type: 'state', state: status === 'working' || status === 'analyzing' ? 'thinking' : status, mode, theme, from: this.local(from.x, from.y), ...(status === 'analyzing' && { label: 'Analyzing the screen' }) });
  }
  /** The user has control: say so, and say when NoDive is ready to go on. */
  control(busy: boolean) { if (!this.free && !this.hide) this.tell({ type: 'state', state: 'paused', label: busy ? 'You have control' : 'Ready to resume' }); }
  /** Planning the next step, or carrying one out. */
  mood(state: 'thinking' | 'working', mode: Mode, label = '') { if (!this.free && !this.hide) this.tell({ type: 'state', state, mode, label }); }
  /** Show that the user is being heard, with the words so far. */
  listen(on: boolean, user: { x: number; y: number }, text = '') {
    if (!on) { if (this.hearing) this.settle(150); return; }
    this.take(); this.hearing = true;
    if (!this.drawn && this.follows()) this.at = screen.getDisplayNearestPoint(screen.getCursorScreenPoint());
    const from = this.start(user);
    this.send({ type: 'state', state: 'listening', label: text, from: this.local(from.x, from.y) });
  }
  /** How loud the user is right now, 0 to 1. */
  level(level: number) { if (this.hearing) this.tell({ type: 'level', level }); }
  finish(result: string, summary = '') {
    if (result !== 'failed' && result !== 'done') { this.settle(150); return; }
    this.tell({ type: 'state', state: result === 'failed' ? 'error' : 'done', label: result === 'failed' ? summary.replace(/\s+/g, ' ').trim().replace(/^(.{110}).+$/, '$1…') : '' });
    this.settle(result === 'failed' ? 6000 : 2400);
  }
  private hide?: NodeJS.Timeout;
  private fade?: NodeJS.Timeout;
  /** Send only if the overlay is already open. */
  private tell(msg: object) { const w = this.win; if (w && !w.isDestroyed()) void this.ready.then(() => { if (!w.isDestroyed()) w.webContents.send('overlay', msg); }); }
  clear() { this.wipe(); if (!this.free) this.settle(150); }
  close() { clearInterval(this.timer); clearTimeout(this.hide); clearTimeout(this.fade); this.win?.destroy(); }
}
