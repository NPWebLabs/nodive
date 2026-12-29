import { BrowserWindow, screen } from 'electron';
import type { Rect } from '../shared/types/index.ts';
import { assetFile } from '../shared/paths.ts';
import type { WindowController } from '../services/automation/window-controller.ts';
import { lockDown, pageUrl, webPreferences } from './window-manager.ts';

export const CONTROL_TITLE = 'NoDive Control';
/** The user's dashboard: an ordinary window, apart from the robot. NoDive cannot see it, list it or click in it. */
export class ControlWindow {
  private win?: BrowserWindow;
  constructor(private windows: WindowController, private quitting: () => boolean) { windows.own.add(CONTROL_TITLE); }
  /** With `focus` off it comes up without taking the keyboard from the user. */
  open(focus = true) {
    if (!this.win || this.win.isDestroyed()) {
      const a = screen.getPrimaryDisplay().workArea;
      this.win = new BrowserWindow({ title: CONTROL_TITLE, width: Math.min(1040, a.width - 40), height: Math.min(760, a.height - 40), minWidth: 720, minHeight: 520, show: false, autoHideMenuBar: true, icon: assetFile('icon.png'), backgroundColor: '#f4f4fb', webPreferences: webPreferences() });
      this.win.setMenu(null);
      this.win.setContentProtection(true); // keeps it out of the screenshots
      lockDown(this.win);
      this.win.on('page-title-updated', e => e.preventDefault());
      this.win.on('close', e => { if (!this.quitting()) { e.preventDefault(); this.win!.hide(); } });
      const { win } = this; win.once('ready-to-show', () => focus ? win.show() : win.showInactive());
      void win.loadURL(pageUrl('control.html'));
      return;
    }
    if (this.win.isMinimized()) this.win.restore();
    if (focus) { this.win.show(); this.win.focus(); } else { this.win.showInactive(); this.win.moveTop(); }
  }
  owns(sender: unknown) { return !!this.win && !this.win.isDestroyed() && this.win.webContents === sender; }
  get shown() { return !!this.win && !this.win.isDestroyed() && this.win.isVisible() && !this.win.isMinimized(); }
  get focused() { return this.shown && this.windows.hasFocus(this.win!); }
  hide() { this.win?.hide(); }
  send(m: unknown) { if (this.win && !this.win.isDestroyed()) this.win.webContents.send('event', m); }
  rect(): Rect | null { if (!this.shown) return null; const b = this.win!.getBounds(); return process.platform === 'win32' ? screen.dipToScreenRect(this.win!, b) : b; }
  ignoreMouse(on: boolean) { if (this.win && !this.win.isDestroyed()) this.win.setIgnoreMouseEvents(on); }
}
