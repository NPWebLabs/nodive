import type { Block, Rect, Settings, Shape } from '../../shared/types/index.ts';
import { LOOKING } from '../../shared/constants/looking.ts';
import { sleep } from '../ai/streaming.ts';
import { COMPUTER_ACTIONS } from '../ai/claude/computer-use.ts';
import type { Approval, ApprovalManager } from '../safety/approval-manager.ts';
import type { AccessControl } from '../safety/access.ts';
import type { Takeover } from '../safety/emergency-stop.ts';
import { FILE_TOOLS, type Files } from '../filesystem/files.ts';
import type { WebReader } from '../browser/web-reader.ts';
import { validate, type ActionContext } from '../safety/action-validator.ts';
import { changeNear, contains, controlAround, difference, maskRects, signature } from '../vision/screen-analysis.ts';
import { nativeBounds, type Frame, type ScreenCapture } from '../vision/screen-capture.ts';
import { CoordinateMapper } from '../vision/coordinate-mapper.ts';
import { cleanDiagram, type Diagram } from '../agent/diagram.ts';
import { usesThousandGrid } from '../ai/index.ts';
import { readText } from '../vision/ocr.ts';
import type { Accessibility, UiElement } from './accessibility.ts';
import type { KeyboardController } from './keyboard-controller.ts';
import { parseCombo } from './keys.ts';
import type { MouseController } from './mouse-controller.ts';
import type { WindowController } from './window-controller.ts';

export interface Outcome { content: Block[]; isError?: boolean; /** The desktop may have changed, so a fresh screenshot is worth sending. */ acted?: boolean }
export interface ExecutorHost {
  settings(): Settings;
  overlay: { shapes(s: Shape[], keep: boolean): void; pointer(p: { x: number; y: number }, label: string): void; diagram(d: Diagram, spot?: { x: number; y: number }, avoid?: Rect | null): void; focus(id: string): void; erase(): void };
  /** Let input reach the app underneath when our own window covers the target. */
  passThrough<T>(p: { x: number; y: number } | null, fn: () => Promise<T>): Promise<T>;
  releaseFocus(): Promise<void>;
  /** Where our own window is, in native coordinates, or null when hidden. */
  ownRect(): Rect | null;
  /** Is one of our own windows over this spot? */
  covers(p: { x: number; y: number }): boolean;
  onApproval(waiting: boolean): void;
}
type Point = { x: number; y: number };
const text = (t: string): Block[] => [{ type: 'text', text: t }];
const seconds = (v: unknown, max: number) => Math.min(max, Math.max(0, Number(v) || 0));

/** Short, human description shown in the activity list, on screen and in the audit log. */
export function describe(name: string, i: Record<string, any>, keepText = true): string {
  const t = String(i.text ?? '');
  switch (name) {
    case 'left_click': return 'Click'; case 'right_click': return 'Right-click'; case 'middle_click': return 'Middle-click';
    case 'double_click': return 'Double-click'; case 'triple_click': return 'Select the line'; case 'click_element': return i.button === 'right' ? 'Right-click' : 'Click';
    case 'left_click_drag': return 'Drag'; case 'mouse_move': return 'Point'; case 'left_mouse_down': return 'Hold the mouse button'; case 'left_mouse_up': return 'Release the mouse button';
    case 'scroll': return `Scroll ${i.scroll_direction}`; case 'wait': return 'Wait';
    case 'type': return keepText ? `Type “${t.length > 60 ? t.slice(0, 60) + '…' : t}”` : `Type ${t.length} characters`;
    case 'key': return `Press ${t}`; case 'hold_key': return `Hold ${t}`;
    case 'screenshot': case 'zoom': return 'Look at the screen'; case 'read_screen': return 'Read the screen'; case 'cursor_position': return 'Check the pointer';
    case 'open_app': return `Open ${i.name}`; case 'open_url': return `Open ${i.url}`; case 'list_windows': return 'List open windows'; case 'focus_window': return `Switch to ${i.title}`;
    case 'window_control': return `${String(i.action).replace(/^./, c => c.toUpperCase())} ${i.title}`; case 'annotate': return i.shapes?.length ? 'Draw on the screen' : 'Clear the drawings'; case 'request_approval': return 'Ask for approval';
    case 'show_diagram': return 'Draw a diagram'; case 'focus_diagram': return 'Explain the diagram'; case 'clear_screen': return 'Clear the drawings';
    case 'review_screen': return 'Check what changed'; case 'finish_task': return 'Check the result';
    case 'read_web_page': return `Read ${hostOf(i.url)}`; case 'list_folder': return `Look in ${leaf(i.path)}`; case 'find_files': return `Search files for “${String(i.query).slice(0, 40)}”`; case 'read_file': return `Read ${leaf(i.path)}`;
    case 'write_file': return `Write ${leaf(i.path)}`; case 'edit_file': return `Edit ${leaf(i.path)}`; case 'create_folder': return `Create the folder ${leaf(i.path)}`; case 'move_file': return `Move ${leaf(i.from)} to ${leaf(i.to)}`; case 'delete_file': return `Delete ${leaf(i.path)}`;
    default: return name;
  }
}

const leaf = (p: unknown) => String(p ?? '').split(/[\\/]/).filter(Boolean).at(-1) ?? '';
const hostOf = (u: unknown) => String(u ?? '').replace(/^https?:\/\/(www\.)?/, '').split(/[/?#]/)[0];

export class ActionExecutor {
  private elements: { rect: Rect; label: string; frame: Frame }[] = [];
  private typed = '';
  private parts = new Set<string>();
  constructor(private d: { host: ExecutorHost; screen: ScreenCapture; mouse: MouseController; keyboard: KeyboardController; windows: WindowController; ax: Accessibility; approvals: ApprovalManager; access: AccessControl; takeover: Takeover; files: Files; web: WebReader }) {}

  blockedRects(): Rect[] {
    const names = this.d.host.settings().blockedApps.split(/[,\n]/).map(s => s.trim().toLowerCase()).filter(Boolean);
    return names.length ? this.d.windows.list().filter(w => names.some(n => w.title.toLowerCase().includes(n))).map(w => w.rect) : [];
  }

  /** Name of the control at a point: accessibility first, then OCR around the pointer. */
  private async labelAt(p: Point): Promise<{ label: string; el: UiElement | null; unread: boolean }> {
    const el = await this.d.ax.at(p);
    if (el?.label && !/^(pane|window|document|group)$/.test(el.type)) return { label: el.label, el, unread: false };
    try {
      const f = await this.d.screen.grab(true), o = f.mapper.screen, k = f.bitmap.width / o.width;
      const c = controlAround(f.bitmap, { x: Math.round((p.x - o.x) * k), y: Math.round((p.y - o.y) * k) }, Math.round(170 * k), Math.round(34 * k));
      const lines = await readText(f, { x: o.x + c.x / k, y: o.y + c.y / k, width: c.width / k, height: c.height / k });
      const hit = lines.find(l => contains({ x: l.rect.x - 14, y: l.rect.y - 12, width: l.rect.width + 28, height: l.rect.height + 24 }, p));
      return { label: hit?.text ?? '', el, unread: false };
    } catch { return { label: '', el, unread: true }; }
  }

  private async context(name: string, input: Record<string, any>, targets: Point[]): Promise<ActionContext> {
    const active = this.d.windows.active(), blocked = this.blockedRects();
    const keyboard = /^(type|key|hold_key)$/.test(name) && this.d.host.settings().mode !== 'background'; // there, focus belongs to whatever the user is doing
    const [at, focused] = await Promise.all([targets.length && /click|mouse_(down|up)|drag/.test(name) ? this.labelAt(targets.at(-1)!) : null, keyboard ? this.d.ax.focused() : null]);
    const onBlocked = targets.some(t => blocked.some(r => contains(r, t))) || (keyboard && !!active && blocked.some(r => r.x === active.rect.x && r.y === active.rect.y && r.width === active.rect.width && r.height === active.rect.height));
    const names = this.d.host.settings().blockedApps.toLowerCase().split(/[,\n]/).map(s => s.trim()).filter(Boolean);
    const asks = String(input.title ?? input.name ?? '').toLowerCase();
    return { title: active?.title, process: focused?.process ?? at?.el?.process, label: at?.label, unread: at?.unread, focused: focused ?? undefined, typed: this.typed, blocked: onBlocked || (!!asks && names.some(n => asks.includes(n) || n.includes(asks))) };
  }

  /** Check, ask if needed, then run one action. Throws only when `signal` aborts. */
  async run(name: string, input: Record<string, any>, signal: AbortSignal, onLabel: (l: string) => void): Promise<Outcome> {
    try {
      signal.throwIfAborted();
      if ('_invalid' in input) throw new Error('The arguments were not valid JSON.');
      const { d } = this, map = this.mapper(), s = d.host.settings();
      // The user's own limits come first. Nothing below runs without them.
      const may = await d.access.check(name, describe(name, input, s.saveTypedText), signal);
      if (may.refusal) return { content: text(may.refusal), isError: true };
      if (may.asked) { await d.host.releaseFocus(); await sleep(120, signal); }
      if (name === 'read_web_page') { onLabel(describe(name, input)); return { content: text(await d.web.read(String(input.url ?? ''), signal)) }; }
      if (FILE_TOOLS.has(name)) return await this.onFiles(name, input, signal, onLabel, s);
      let targets = [input.start_coordinate, input.coordinate].filter(Boolean).map(c => map.toScreen(c));
      if (name === 'click_element') {
        const el = this.elements[Number(input.id) - 1];
        if (!el) throw new Error('No such id. Call read_screen again.');
        const now = await d.screen.grab();
        if (difference(el.frame.sig, now.sig) > 0.06) { this.elements = []; throw new Error('The screen has changed since read_screen. Call it again.'); }
        targets = [{ x: Math.round(el.rect.x + el.rect.width / 2), y: Math.round(el.rect.y + el.rect.height / 2) }];
        name = input.button === 'right' ? 'right_click' : input.double ? 'double_click' : 'left_click';
      } else if (/click|mouse_(down|up)/.test(name) && !targets.length) targets = [d.mouse.position()];

      // The model chose this spot from a picture. If that spot looks quite different now, look again instead of clicking blind.
      const { basis } = d.screen;
      if (basis && input.coordinate && /click|drag/.test(name) && s.mode !== 'preview') {
        const o = basis.mapper.screen, k = basis.bitmap.width / o.width, p = targets.at(-1)!, now = await d.screen.grab();
        if (this.moved !== d.screen.basis && changeNear(basis.bitmap, now.bitmap, { x: (p.x - o.x) * k, y: (p.y - o.y) * k }, 150 * k, 70 * k) > 0.4) { this.moved = now; d.screen.basis = now; throw Object.assign(new Error('That spot has changed since your last screenshot, so nothing was clicked. Look again and choose the spot from the new picture.'), { acted: true }); }
      }
      // The same for the keyboard: a window that came up since the last picture would get the keys instead.
      if (basis && this.front && /^(type|key|hold_key)$/.test(name) && s.mode === 'drive') { const now = d.windows.active(); if (now && now.handle !== this.front) { this.front = now.handle; throw Object.assign(new Error('Another window came to the front since your last screenshot, so nothing was typed. Look again and make sure the right window has the focus.'), { acted: true }); } }
      if (!LOOKING.test(name)) d.screen.basis = undefined;

      const base = describe(name, input, s.saveTypedText);
      onLabel(base);
      const read = () => d.host.passThrough(targets.at(-1) ?? null, () => this.context(name, input, targets)); // the control below our own window, not ours
      let ctx = await read();
      if (ctx.label && ctx.label.length < 60 && /click/.test(name)) onLabel(`${base} “${ctx.label}”`);
      if (s.mode === 'guide' && !LOOKING.test(name)) return { content: text('Guide mode is on, so you cannot act. Show the user with annotate and explain in words.'), isError: true };
      if (name === 'request_approval' && s.mode === 'preview') return { content: text('Preview mode: the user would be asked here.') };
      if (name === 'request_approval') {
        if (!String(input.action ?? '').trim()) throw new Error('Say what will happen in "action".');
        const ok = await this.ask(String(input.action).slice(0, 300), ctx, signal);
        return { content: text(ok ? 'The user approved. Do exactly that now.' : 'The user declined. Do not do it or look for another way.') };
      }
      const v = validate(name, input, ctx, s.approval);
      if (v.kind === 'block') return { content: text(`Blocked: ${v.reason}`), isError: true };
      if (s.mode === 'preview' && !LOOKING.test(name)) {
        const asks = v.kind === 'approve' ? ', after asking you' : '', seen = ctx.label && ctx.label.length < 60 ? `${base} “${ctx.label}”` : base;
        onLabel(`${seen}${asks}`);
        if (targets.length) d.host.overlay.pointer(targets.at(-1)!, `${seen}${asks}`);
        await sleep(targets.length ? 1100 : 250, signal);
        return { content: text('Preview only: shown to the user, not done. The screen has not changed.') };
      }
      if (v.kind === 'approve') {
        if (!await this.ask(v.reason, ctx, signal, targets.at(-1))) return { content: text('The user declined this step. Do not do it or look for another way.'), isError: true };
        // Time passed while the user decided, so make sure this is still the same button.
        await d.host.releaseFocus();
        for (let n = 0; n < 12 && d.windows.active()?.title !== ctx.title; n++) await sleep(50, signal); // focus returns a moment after the click
        const again = await read();
        if (again.label !== ctx.label || again.title !== ctx.title) return { content: text('The screen changed while waiting for approval, so nothing was done. Look again.'), isError: true, acted: true };
        ctx = again;
      }
      signal.throwIfAborted();
      if (s.mode === 'background' && !LOOKING.test(name) && !/^(open_app|open_url)$/.test(name)) return await this.inBackground(name, input, targets, base);
      if (/^(type|key|hold_key)$/.test(name)) await d.host.releaseFocus();
      if (targets.length) d.host.overlay.pointer(targets.at(-1)!, base);
      return await d.host.passThrough(targets.at(-1) ?? null, () => this.perform(name, input, targets, signal, s));
    } catch (e) {
      if (signal.aborted) throw signal.reason;
      return { content: text(e instanceof Error ? e.message : String(e)), isError: true, acted: !!(e as any)?.acted };
    }
  }
  private moved?: Frame;
  private front?: number;
  /** The model has just been given a picture. Remember which window it showed in front. */
  looked() { this.front = this.d.windows.active()?.handle; }
  private dud = { name: '', x: 0, y: 0, times: 0 };

  private async onFiles(name: string, input: Record<string, any>, signal: AbortSignal, onLabel: (l: string) => void, s: Settings): Promise<Outcome> {
    const { files } = this.d, acts = !LOOKING.test(name), label = describe(name, input);
    onLabel(label);
    if (acts && s.mode === 'guide') return { content: text('Guide mode is on, so you cannot change files. Explain in words.'), isError: true };
    const why = await files.check(name, input) || (acts && s.approval === 'every' ? label : '');
    if (acts && s.mode === 'preview') { onLabel(`${label}${why ? ', after asking you' : ''}`); return { content: text('Preview only: shown to the user, not done.') }; }
    if (why && !await this.ask(why, {}, signal)) return { content: text('The user declined this. Do not do it or look for another way.'), isError: true };
    signal.throwIfAborted();
    const r = await files.run(name, input, signal);
    if (r.undo) this.edits = [...this.edits.slice(-19), { handle: 0, title: '', what: r.what ?? label, revert: r.undo }];
    return { content: text(r.text) };
  }

  /** Act through accessibility only: the pointer stays put and the user can keep working. Windows only. */
  private async inBackground(name: string, i: Record<string, any>, targets: Point[], label: string): Promise<Outcome> {
    if (process.platform !== 'win32') throw new Error('Background mode works on Windows only. Tell the user to choose Drive.');
    const at = targets.at(-1), { ax } = this.d;
    if (at && this.d.host.covers(at)) throw new Error('NoDive\'s own window covers that spot. Ask the user to move it.');
    if (at) this.d.host.overlay.pointer(at, label);
    if (name === 'left_click') { const r = await ax.call('press', at!, 4000); return { content: text(r === 'field' ? 'The field is ready. Type into it now.' : 'Pressed.'), acted: true }; }
    if (name === 'type') { await ax.call('fill', { text: String(i.text ?? '') }, 4000); return { content: text('Filled in.'), acted: true }; }
    if (name === 'scroll') { await ax.call('scroll', { ...at!, dir: i.scroll_direction, amount: Number(i.scroll_amount) || 3 }, 4000); return { content: text('Scrolled.'), acted: true }; }
    throw new Error('Background mode can only press buttons, fill empty fields, scroll, and open apps or web pages. If this step is needed, tell the user to switch to Drive mode.');
  }

  private async ask(reason: string, ctx: ActionContext, signal: AbortSignal, at?: Point) {
    if (at) this.d.host.overlay.pointer(at, 'Waiting for you');
    return this.question({ kind: 'step', reason }, ctx.title ?? ctx.process ?? '', signal);
  }
  /** Hold the task until the user has answered. */
  async question(a: Pick<Approval, 'kind' | 'reason' | 'plan'>, app: string, signal: AbortSignal) {
    this.d.host.onApproval(true);
    try { return await this.d.approvals.request(a.reason, app, signal, a); } finally { this.d.host.onApproval(false); }
  }
  private mapper() { return new CoordinateMapper(nativeBounds(this.d.screen.display), usesThousandGrid(this.d.host.settings())); }

  private async perform(name: string, i: Record<string, any>, targets: Point[], signal: AbortSignal, s: Settings): Promise<Outcome> {
    const { mouse, keyboard, windows, screen, host } = this.d;
    const done = (t = 'OK'): Outcome => ({ content: text(t), acted: true });
    const click = async (b: 'left' | 'right' | 'middle', n: number) => {
      await mouse.move(targets[0], signal);
      await sleep(Math.max(15, s.clickPause), signal); // time to see where it is about to click
      const at = targets[0], same = this.dud.name === name && Math.hypot(this.dud.x - at.x, this.dud.y - at.y) < 7;
      if (same && this.dud.times >= 2) { this.dud.times = 0; throw Object.assign(new Error('You clicked here twice already and nothing changed, so it was not clicked again. Try another way: a menu, the keyboard, or another control.'), { acted: true }); }
      const look = async () => { const f = await screen.grab(true), own = process.platform === 'linux' ? host.ownRect() : null; if (!own) return f; const s = f.mapper.screen; maskRects(f.bitmap, s, [{ ...own, height: own.height + 4 }]); return { ...f, sig: signature(f.bitmap) }; }; // our own robot moves; elsewhere the system leaves it out of captures
      const before = await look(), o = before.mapper.screen, k = before.bitmap.width / o.width;
      await keyboard.withModifiers(i.text, () => mouse.click(b, n, signal));
      this.typed = '';
      let worked = false;
      for (const wait of [60, 200]) { await sleep(wait, signal); const now = await look(); if (difference(before.sig, now.sig) > 0.0015 || changeNear(before.bitmap, now.bitmap, { x: (at.x - o.x) * k, y: (at.y - o.y) * k }, 420 * k, 240 * k) > 0.0001) { worked = true; break; } }
      this.dud = worked ? { name: '', x: 0, y: 0, times: 0 } : { name, ...at, times: same ? this.dud.times + 1 : 1 };
      return done(worked ? 'OK' : 'Clicked, but nothing visibly changed yet. Check the screen before you rely on it.');
    };
    switch (name) {
      case 'left_click': return click('left', 1);
      case 'right_click': return click('right', 1);
      case 'middle_click': return click('middle', 1);
      case 'double_click': return click('left', 2);
      case 'triple_click': return click('left', 3);
      case 'mouse_move': await mouse.move(targets[0], signal); return done();
      case 'left_mouse_down': mouse.toggle(true); return done();
      case 'left_mouse_up': mouse.toggle(false); return done();
      case 'left_click_drag': if (targets.length < 2) throw new Error('Both start_coordinate and coordinate are needed.'); await keyboard.withModifiers(i.text, () => mouse.drag(targets[0], targets[1], signal)); this.remember('the move'); return done();
      case 'scroll':
        if (targets[0]) await mouse.move(targets[0], signal);
        await keyboard.withModifiers(i.text, () => mouse.scroll(i.scroll_direction, Math.min(50, Math.max(1, Math.round(Number(i.scroll_amount) || 3))), signal)); return done();
      case 'type': await keyboard.type(String(i.text ?? ''), signal); this.typed = (this.typed + i.text).slice(-400); this.remember('the typing'); return done();
      case 'key': {
        const combo = parseCombo(String(i.text), process.platform), own = parseCombo(s.shortcut.replace('CommandOrControl', process.platform === 'darwin' ? 'cmd' : 'ctrl'), process.platform);
        if (combo.key === own.key && [...combo.mods].sort().join() === [...own.mods].sort().join()) throw new Error('That shortcut belongs to NoDive.');
        await keyboard.press(String(i.text), Math.min(100, Math.max(1, Number(i.repeat) || 1)), signal);
        if (combo.key === 'enter') this.typed = '';
        if (/^(delete|backspace)$/.test(combo.key) || (/^[vxd]$/.test(combo.key) && combo.mods.length === 1 && /control|cmd/.test(combo.mods[0]))) this.remember('the edit');
        await sleep(50, signal); return done();
      }
      case 'hold_key': await keyboard.hold(String(i.text), seconds(i.duration, 30), signal); return done();
      case 'wait': await sleep(seconds(i.duration, 30) * 1000, signal); return done();
      case 'cursor_position': { const [x, y] = this.mapper().toModel(mouse.position()); return { content: text(`X=${x}, Y=${y}`) }; }
      case 'screenshot': { const f = await screen.grab(); screen.forget(); this.looked(); return { content: [screen.update(f)!] }; }
      case 'zoom': {
        const f = await screen.grab(), r = i.region ?? [], a = f.mapper.toScreen(r.slice(0, 2)), b = f.mapper.toScreen(r.slice(2, 4));
        if (b.x <= a.x || b.y <= a.y) throw new Error('region must be [x0, y0, x1, y1] with x1 > x0 and y1 > y0.');
        return { content: [screen.image(f, { x: a.x, y: a.y, width: b.x - a.x, height: b.y - a.y })] };
      }
      case 'read_screen': return { content: text(await this.readScreen()) };
      case 'open_app': { const n = await windows.openApp(i.name); await sleep(700, signal); return done(`Opened ${n}. It may still be loading.`); }
      case 'open_url': { const u = await windows.openUrl(String(i.url)); await sleep(700, signal); return done(`Opened ${u}. It may still be loading.`); }
      case 'list_windows': { const a = windows.active()?.handle; return { content: text(windows.list().map(w => `${w.handle === a ? '* ' : ''}${w.title}`).slice(0, 40).join('\n') || 'No windows are open.') }; }
      case 'focus_window': { const w = windows.find(i.title); windows.focus(w); await sleep(150, signal); return done(`Switched to ${w.title}`); }
      case 'window_control': { const w = windows.find(i.title); if (!['minimize', 'maximize', 'restore', 'close'].includes(i.action)) throw new Error('Unknown action.'); await windows.control(w, i.action); await sleep(200, signal); return done(); }
      case 'annotate': {
        if (!s.overlay) throw new Error('The user has turned on-screen drawings off. Explain in words.');
        const map = this.mapper();
        const shapes = (Array.isArray(i.shapes) ? i.shapes : []).slice(0, 20).map((q: any): Shape => {
          const a = map.toScreen([q.x, q.y]), b = q.x2 != null && q.y2 != null ? map.toScreen([q.x2, q.y2]) : undefined;
          return { kind: q.kind, ...a, ...(b && { x2: b.x, y2: b.y }), text: q.text ? String(q.text).slice(0, 140) : undefined };
        });
        host.overlay.shapes(shapes, !!i.keep); return { content: text('Drawn. The user can see it; it does not appear in your screenshots.') };
      }
      case 'show_diagram': {
        if (!s.overlay) throw new Error('The user has turned on-screen drawings off. Explain in words.');
        const d = cleanDiagram(i);
        if (!d) throw new Error('A diagram needs at least one part with a label.');
        this.parts = new Set(d.nodes.map(n => n.id));
        host.overlay.diagram(d, Number.isFinite(i.x) && Number.isFinite(i.y) ? this.mapper().toScreen([i.x, i.y]) : undefined, host.ownRect());
        return { content: text(`Drawn, with the parts ${[...this.parts].join(', ')}. The user can see it; it does not appear in your screenshots.`) };
      }
      case 'focus_diagram': {
        if (!this.parts.has(String(i.id))) throw new Error(this.parts.size ? `No such part. The parts are ${[...this.parts].join(', ')}.` : 'No diagram is on screen.');
        host.overlay.focus(String(i.id)); await sleep(2200, signal); // time to read a part before the next one is highlighted
        return { content: text('Highlighted.') };
      }
      case 'clear_screen': this.parts.clear(); host.overlay.erase(); return { content: text('Cleared.') };
      default: throw new Error(COMPUTER_ACTIONS.has(name) ? 'Not supported here.' : `Unknown tool "${name}".`);
    }
  }

  /** Edits the app itself can take back. Sent messages and closed windows are not among them. */
  private edits: { handle: number; title: string; what: string; revert?: () => Promise<string> }[] = [];
  private remember(what: string) { const w = this.d.windows.active(); if (w) this.edits = [...this.edits.slice(-19), { handle: w.handle, title: w.title, what }]; }
  get undoable() { return this.edits.length; }
  /** Ask the app that was last edited to undo. Works on one edit at a time, newest first. */
  async undo(): Promise<string> {
    const e = this.edits.at(-1), { windows, keyboard, host } = this.d, signal = AbortSignal.timeout(5000);
    if (!e) throw new Error('There is nothing left to undo.');
    if (e.revert) { this.edits.pop(); return e.revert(); }
    const w = windows.list().find(x => x.handle === e.handle);
    if (!w) { this.edits.pop(); throw new Error(`${e.title} is closed, so ${e.what} cannot be undone.`); }
    if (this.blockedRects().some(r => contains(r, w.rect))) throw new Error('That app is on your blocked list.');
    await host.releaseFocus();
    windows.focus(w);
    for (let n = 0; n < 20 && windows.active()?.handle !== w.handle; n++) await sleep(40, signal);
    if (windows.active()?.handle !== w.handle) throw new Error(`Click ${e.title} first, then undo.`);
    await sleep(80, signal);
    await keyboard.press(process.platform === 'darwin' ? 'cmd+z' : 'ctrl+z', 1, signal);
    this.edits.pop();
    return `Asked ${w.title} to undo ${e.what}.`;
  }

  /** What is open and focused, in one line. Blocked apps are never named. */
  async situation(recent?: (ok: (t: string) => boolean) => string): Promise<string> {
    const { windows, ax } = this.d, s = this.d.host.settings(), hide = s.blockedApps.toLowerCase().split(/[,\n]/).map(n => n.trim()).filter(Boolean);
    const ok = (t: string) => !hide.some(n => t.toLowerCase().includes(n)), short = (t: string) => `"${t.replace(/\s+/g, ' ').slice(0, 80)}"`;
    const front = windows.active(), focus = front && ok(front.title) ? await ax.focused() : null;
    const parts = [front ? `front window ${ok(front.title) ? short(front.title) : '(a blocked app)'}` : 'no window in front'];
    if (focus?.type) parts.push(`focused ${focus.type}${focus.label ? ` ${short(focus.label)}` : ''}${focus.password ? ' (password)' : ''}`);
    if (s.shareWindows) { const rest = [...new Set(windows.list().filter(w => w.handle !== front?.handle && ok(w.title)).map(w => short(w.title)))].slice(0, 8); if (rest.length) parts.push(`also open: ${rest.join(', ')}`); }
    const before = s.shareWindows ? recent?.(ok) : '';
    return `Screen: ${parts.join('; ')}.${before ? ` ${before}` : ''}`;
  }

  async readScreen(): Promise<string> {
    const { windows, ax, screen } = this.d, frame = await screen.grab(), active = windows.active();
    const [els, lines] = await Promise.all([active ? ax.list(active.handle) : [], readText(frame)]);
    const all = els.flatMap(e => e.rect && contains(frame.mapper.screen, e.rect) ? [{ label: e.label, type: e.type, rect: e.rect }] : []);
    for (const l of lines) {
      const mid = { x: l.rect.x + l.rect.width / 2, y: l.rect.y + l.rect.height / 2 };
      if (!all.some(e => e.type !== 'text' && e.rect.height < 90 && contains(e.rect, mid))) all.push({ label: l.text, type: 'text', rect: l.rect });
    }
    const blocked = this.blockedRects();
    const visible = all.filter(e => !blocked.some(r => contains(r, e.rect))).slice(0, 220);
    this.elements = visible.map(e => ({ rect: e.rect, label: e.label, frame }));
    const list = visible.map((e, n) => `${n + 1} ${e.type} "${e.label.replace(/\s+/g, ' ').slice(0, 90)}" [${frame.mapper.toModel({ x: e.rect.x + e.rect.width / 2, y: e.rect.y + e.rect.height / 2 }).join(',')}]`);
    return `Active window: ${active?.title ?? 'unknown'}\n${list.join('\n') || 'Nothing readable on screen.'}`;
  }
  reset() { this.dud.times = 0; this.elements = []; this.typed = ''; this.d.mouse.release(); }
}
