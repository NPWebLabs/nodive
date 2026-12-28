import type { Rect } from '../../shared/types/index.ts';

/** Largest size every supported model accepts without rescaling the image itself. */
export function fitSize(width: number, height: number) {
  const k = Math.min(1, 1568 / Math.max(width, height), Math.sqrt(1_150_000 / (width * height)));
  return { width: Math.round(width * k), height: Math.round(height * k) };
}

/** Maps model coordinates to native input coordinates (`screen`: where the captured display sits) and back. */
export class CoordinateMapper {
  readonly shot: { width: number; height: number };
  constructor(readonly screen: Rect, readonly thousand = false) { this.shot = fitSize(screen.width, screen.height); }
  private get space() { return this.thousand ? { width: 1000, height: 1000 } : this.shot; }

  toScreen(c: unknown): { x: number; y: number } {
    const [x, y] = Array.isArray(c) ? c.map(Number) : [NaN, NaN];
    const { width, height } = this.space;
    if (!Number.isFinite(x) || !Number.isFinite(y)) throw new Error('coordinate must be [x, y] numbers.');
    if (x < 0 || y < 0 || x > width || y > height) throw new Error(`[${x}, ${y}] is outside the ${width}x${height} screenshot.`);
    const at = (v: number, size: number, native: number) => Math.min(native - 1, Math.round(v / size * native));
    return { x: this.screen.x + at(x, width, this.screen.width), y: this.screen.y + at(y, height, this.screen.height) };
  }
  toModel(p: { x: number; y: number }): [number, number] {
    const { width, height } = this.space;
    return [Math.round((p.x - this.screen.x) / this.screen.width * width), Math.round((p.y - this.screen.y) / this.screen.height * height)];
  }
}
