import { createHash } from 'node:crypto';
import { desktopCapturer, nativeImage, screen, type Display } from 'electron';
import type { Block, Rect } from '../../shared/types/index.ts';
import { libnut } from '../automation/native.ts';
import { sleep } from '../ai/streaming.ts';
import { CoordinateMapper } from './coordinate-mapper.ts';
import { difference, maskRects, signature, type Bitmap } from './screen-analysis.ts';

export interface Frame { bitmap: Bitmap; mapper: CoordinateMapper; sig: Uint8Array }

/** Display bounds in the units the OS input APIs use: physical pixels on Windows and Linux, points on macOS. */
export function nativeBounds(d: Display): Rect {
  return process.platform === 'win32' ? screen.dipToScreenRect(null, d.bounds) : d.bounds;
}
export function pickDisplay(id: string): Display {
  return screen.getAllDisplays().find(d => String(d.id) === id) ?? screen.getPrimaryDisplay();
}

export class ScreenCapture {
  private sent = '';
  constructor(private opts: { monitor(): string; thousand(): boolean; blocked(): Rect[]; /** Show the model only this window, or null for the whole screen. */ only?(): Rect | null }) {}
  /** The frame the model decides on, until something is done with it. */
  basis?: Frame;
  /** Fingerprint of the last picture given to the model, to tell at the end whether it judged the screen as it is. */
  judged?: Uint8Array;
  get display() { return pickDisplay(this.opts.monitor()); }
  /** Forget what the model has seen, so the next screenshot is always sent in full. */
  forget() { this.sent = ''; this.basis = undefined; }

  /** `whole` ignores the one-window setting, for checks that stay on this computer. */
  async grab(whole = false): Promise<Frame> {
    const d = this.display, area = nativeBounds(d), mapper = new CoordinateMapper(area, this.opts.thousand());
    const bitmap = process.platform === 'darwin' ? await this.viaElectron(d, mapper) : this.viaNative(area) ?? await this.viaElectron(d, mapper);
    const k = bitmap.width / area.width;
    maskRects(bitmap, { x: 0, y: 0 }, this.opts.blocked().map(r => ({ x: Math.round((r.x - area.x) * k), y: Math.round((r.y - area.y) * k), width: Math.ceil(r.width * k), height: Math.ceil(r.height * k) })));
    const w = whole ? null : this.opts.only?.();
    if (w) { const l = Math.max(area.x, w.x), t = Math.max(area.y, w.y), r = Math.min(area.x + area.width, w.x + w.width), b = Math.min(area.y + area.height, w.y + w.height), W = area.x + area.width, H = area.y + area.height;
      if (r > l && b > t) maskRects(bitmap, { x: 0, y: 0 }, [{ x: area.x, y: area.y, width: area.width, height: t - area.y }, { x: area.x, y: b, width: area.width, height: H - b }, { x: area.x, y: t, width: l - area.x, height: b - t }, { x: r, y: t, width: W - r, height: b - t }].map(q => ({ x: Math.round((q.x - area.x) * k), y: Math.round((q.y - area.y) * k), width: Math.ceil(q.width * k), height: Math.ceil(q.height * k) }))); }
    return { bitmap, mapper, sig: signature(bitmap) };
  }
  private viaNative(a: Rect): Bitmap | null {
    try {
      const b = libnut.screen.capture(a.x, a.y, a.width, a.height);
      return b.image?.length ? { width: b.width, height: b.height, stride: b.byteWidth, data: b.image } : null;
    } catch { return null; }
  }
  private async viaElectron(d: Display, m: CoordinateMapper): Promise<Bitmap> {
    const sources = await desktopCapturer.getSources({ types: ['screen'], thumbnailSize: m.shot });
    const img = (sources.find(s => s.display_id === String(d.id)) ?? sources[0])?.thumbnail;
    if (!img || img.isEmpty()) throw new Error('The screen could not be captured. Allow screen recording for NoDive in the system privacy settings.');
    const { width, height } = img.getSize();
    return { width, height, stride: width * 4, data: Buffer.from(img.toBitmap()) };
  }

  /** Wait until the screen stops changing, checking faster at first, up to `max` ms. */
  async settled(signal: AbortSignal, max = 1500): Promise<Frame> {
    const end = Date.now() + max;
    let prev = await this.grab(), pause = 50;
    while (Date.now() < end) {
      await sleep(pause, signal);
      const next = await this.grab();
      if (difference(prev.sig, next.sig) < 0.004) return next;
      prev = next; pause = Math.min(pause * 1.5, 250);
    }
    return prev;
  }

  image(f: Frame, region?: Rect): Block {
    const { width, height, data, stride } = f.bitmap;
    let img = nativeImage.createFromBitmap(stride === width * 4 ? data : repack(f.bitmap), { width, height });
    if (region) {
      const k = width / f.mapper.screen.width;
      const x = Math.round((region.x - f.mapper.screen.x) * k), y = Math.round((region.y - f.mapper.screen.y) * k);
      img = img.crop({ x, y, width: Math.max(1, Math.min(width - x, Math.round(region.width * k))), height: Math.max(1, Math.min(height - y, Math.round(region.height * k))) });
      const s = img.getSize(), up = Math.min(3, f.mapper.shot.width / s.width, f.mapper.shot.height / s.height);
      img = img.resize({ width: Math.round(s.width * up), quality: 'best' });
    } else if (width !== f.mapper.shot.width) img = img.resize({ ...f.mapper.shot, quality: 'best' });
    return { type: 'image', mime: 'image/jpeg', data: img.toJPEG(82).toString('base64') };
  }
  /** Screenshot for the model, or null when it already has an identical one. */
  update(f: Frame): Block | null {
    this.basis = f; this.judged = f.sig;
    const hash = createHash('sha1').update(f.bitmap.data).digest('hex');
    if (this.sent === hash) return null;
    this.sent = hash;
    return this.image(f);
  }
}
function repack(b: Bitmap): Buffer {
  const out = Buffer.allocUnsafe(b.width * b.height * 4);
  for (let y = 0; y < b.height; y++) b.data.copy(out, y * b.width * 4, y * b.stride, y * b.stride + b.width * 4);
  return out;
}
