import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { app, BrowserWindow, Menu, nativeImage, net, protocol, screen, Tray } from 'electron';
import type { Rect } from '../shared/types/index.ts';
import { assetFile, distFile } from '../shared/paths.ts';
import type { ControlWindow } from './control-window.ts';
import type { WindowController } from '../services/automation/window-controller.ts';
import { libnut } from '../services/automation/native.ts';
import { contains } from '../services/vision/screen-analysis.ts';
import { sleep } from '../services/ai/streaming.ts';

export const TITLE = 'NoDive';
const WIDTH = 440;

export function lockDown(win: BrowserWindow) {
  win.webContents.setWindowOpenHandler(() => ({ action: 'deny' }));
  win.webContents.on('will-navigate', e => e.preventDefault());
}
/** Serve our pages from their own origin, so they need none of the extra rights Electron gives file:// pages. */
export function registerPages() {
  const root = distFile('renderer');
  protocol.handle('dive', req => {
    const u = new URL(req.url), file = path.join(root, path.normalize(decodeURIComponent(u.pathname)));
    if (u.host !== 'app' || !file.startsWith(root + path.sep)) return new Response(null, { status: 404 });
    return net.fetch(pathToFileURL(file).href);
  });
}
export const pageUrl = (name: string) => `dive://app/${name}`;
export const webPreferences = () => ({ preload: distFile('preload.js'), contextIsolation: true, sandbox: true, nodeIntegration: false, webviewTag: false, spellcheck: false, backgroundThrottling: false });

export class WindowManager {
  readonly win: BrowserWindow;
  private tray?: Tray;
  private previous = 0;
  private took = false;
  private grab: { x: number; y: number } | null = null;
  /** The height asked for. Reading it back from the window is not safe: at 125% scaling it comes back rounded up, and grows with every move. */
  private height = 170;
  quitting = false;
  /** The dashboard, a second window of ours that must not get NoDive's own clicks and keys either. */
  control?: ControlWindow;

  constructor(private windows: WindowController, private place: { get(): string; set(p: string): void }) {
    windows.own.add(TITLE);
    const at = this.anchor();
    this.win = new BrowserWindow({
      title: TITLE, width: WIDTH, height: 170, ...at,
      frame: false, transparent: true, resizable: false, skipTaskbar: true, maximizable: false, fullscreenable: false, hasShadow: false, show: false, alwaysOnTop: true, icon: assetFile('icon.png'), webPreferences: webPreferences(),
    });
    this.win.setAlwaysOnTop(true, 'screen-saver');
    this.win.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
    this.win.setContentProtection(true); // keeps our own window out of the screenshots
    lockDown(this.win);
    this.win.on('close', e => { if (!this.quitting) { e.preventDefault(); this.win.hide(); } });
    this.win.on('page-title-updated', e => e.preventDefault());
    void this.win.loadURL(pageUrl('index.html'));
    this.win.once('ready-to-show', () => this.win.showInactive());
  }
  addTray(toggle: () => void, stop: () => void, control: () => void) {
    try {
      this.tray = new Tray(nativeImage.createFromPath(assetFile('icon.png')).resize({ width: 18, height: 18 }));
      this.tray.setToolTip(TITLE);
      this.tray.on('click', toggle);
      this.tray.setContextMenu(Menu.buildFromTemplate([{ label: 'Show NoDive', click: () => this.show() }, { label: 'Open NoDive Control', click: control }, { label: 'Stop the current task', click: stop }, { type: 'separator' }, { label: 'Quit', click: () => { this.quitting = true; app.quit(); } }]));
    } catch { /* no tray on this desktop */ }
  }
  send(channel: string, ...args: unknown[]) { if (!this.win.isDestroyed()) this.win.webContents.send(channel, ...args); }

  show() { this.win.showInactive(); }
  /** Give the window keyboard focus for typing, remembering where the user was. */
  takeFocus() {
    this.remember();
    this.took = true;
    this.win.setFocusable(true); this.win.show(); this.win.focus();
  }
  /** The user's own window in front, to go back to. Called now and then, because clicking the dashboard gives no warning. */
  remember() { const w = this.windows.active(); if (w) this.previous = w.handle; }
  /** Hand focus back so typed keys land in the user's app and never in ours. */
  async releaseFocus() {
    // blur() would hand the focus to whatever comes next, which can be a hidden part of the taskbar that swallows the next click.
    if (this.control?.focused) this.took = true;
    if (!this.took && !this.windows.hasFocus(this.win) && this.windows.active()) return; // isFocused() alone can be wrong after setFocusable()
    this.took = false;
    this.win.setFocusable(false); if (this.win.isFocused()) this.win.blur();
    if (this.previous) try { libnut.focusWindow(this.previous); } catch { /* it closed */ }
    for (let i = 0; i < 10 && (this.windows.hasFocus(this.win) || this.control?.focused); i++) await sleep(20);
    if (this.windows.hasFocus(this.win) || this.control?.focused) throw new Error('NoDive still has keyboard focus. Click the target field first.');
    // A key sent before the other window is ready is simply lost.
    for (let i = 0; i < 20 && this.previous && this.windows.active()?.handle !== this.previous; i++) await sleep(25);
    await sleep(90);
  }
  /** Buttons work without focus, so the window only becomes focusable again in takeFocus(). */
  setStatus(status: string) { if (status === 'working') void this.releaseFocus().catch(() => {}); this.win.setAlwaysOnTop(true, 'screen-saver'); }

  async passThrough<T>(p: { x: number; y: number } | null, fn: () => Promise<T>): Promise<T> {
    if (!p || !this.covers(p)) return fn();
    this.win.setIgnoreMouseEvents(true); this.control?.ignoreMouse(true);
    try { return await fn(); } finally { this.win.setIgnoreMouseEvents(false); this.control?.ignoreMouse(false); }
  }
  covers(p: { x: number; y: number }) { return [this.ownRect(), this.control?.rect()].some(r => !!r && contains(r, p)); }
  ownRect(): Rect | null { if (!this.win.isVisible()) return null; const b = this.win.getBounds(); return process.platform === 'win32' ? screen.dipToScreenRect(this.win, b) : b; }

  /** Top centre of the main display, or where the user dragged it if that is still on a screen. */
  private anchor(): { x: number; y: number } {
    const m = this.place.get().match(/^(-?\d+),(-?\d+)$/);
    if (m) { const p = { x: Number(m[1]), y: Number(m[2]) }, a = screen.getDisplayNearestPoint({ x: p.x + WIDTH / 2, y: p.y }).workArea; if (p.x + WIDTH / 2 >= a.x && p.x + WIDTH / 2 <= a.x + a.width && p.y >= a.y - 4 && p.y < a.y + a.height - 60) return p; }
    const a = screen.getPrimaryDisplay().workArea;
    return { x: Math.round(a.x + (a.width - WIDTH) / 2), y: a.y };
  }
  /** Fit the content. It hangs from the top and opens downward. Only the given parts are drawn and take clicks. */
  fit(height: number, rects: Rect[]) {
    if (this.grab) return;
    const at = this.anchor(), area = screen.getDisplayNearestPoint({ x: at.x + WIDTH / 2, y: at.y }).workArea;
    const h = Math.round(Math.min(area.height, Math.max(60, height))), y = Math.max(area.y, Math.min(at.y, area.y + area.height - h)), b = this.win.getBounds();
    this.height = h;
    if (b.x !== at.x || b.y !== y || b.height !== h || b.width !== WIDTH) this.win.setBounds({ x: at.x, y, width: WIDTH, height: h });
    if (process.platform === 'darwin' || !rects.length) return;
    this.win.setShape(rects.map(r => { const x = Math.max(0, Math.floor(r.x)), y = Math.max(0, Math.floor(r.y)); return { x, y, width: Math.ceil(Math.min(WIDTH, r.x + r.width)) - x, height: Math.ceil(Math.min(h, r.y + r.height)) - y }; }).filter(r => r.width > 0 && r.height > 0));
  }
  /** The robot is the handle. The spot is remembered; "home" returns to the top centre. */
  drag(what: string) {
    const c = screen.getCursorScreenPoint(), b = this.win.getBounds();
    if (what === 'start') this.grab = { x: c.x - b.x, y: c.y - b.y };
    else if (what === 'move' && this.grab) this.win.setBounds({ x: c.x - this.grab.x, y: c.y - this.grab.y, width: WIDTH, height: this.height });
    else if (what === 'end') { const start = this.anchor(); this.grab = null; if (Math.abs(b.x - start.x) + Math.abs(b.y - start.y) > 4 && this.moved) this.place.set(`${b.x},${b.y}`); }
    else if (what === 'home') { this.place.set(''); const a = this.anchor(); this.win.setBounds({ ...a, width: WIDTH, height: this.height }); }
    this.moved = what === 'move';
  }
  private moved = false;
}
