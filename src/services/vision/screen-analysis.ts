import type { Rect } from '../../shared/types/index.ts';

export interface Bitmap { width: number; height: number; stride: number; data: Buffer }

/** Cheap luminance thumbnail for comparing frames. */
export function signature(b: Bitmap, cols = 96, rows = 54): Uint8Array {
  const out = new Uint8Array(cols * rows);
  for (let r = 0; r < rows; r++) for (let c = 0; c < cols; c++) {
    // Average 9 samples per cell so thin text changes still register.
    let sum = 0;
    for (let i = 0; i < 9; i++) {
      const x = Math.floor((c + (i % 3 + 0.5) / 3) * b.width / cols), y = Math.floor((r + (Math.floor(i / 3) + 0.5) / 3) * b.height / rows);
      const o = y * b.stride + x * 4;
      sum += b.data[o] + b.data[o + 1] * 2 + b.data[o + 2];
    }
    out[r * cols + c] = sum / 36;
  }
  return out;
}
/** Share of cells that differ, 0 to 1. */
export function difference(a: Uint8Array, b: Uint8Array): number {
  let n = 0;
  for (let i = 0; i < a.length; i++) if (Math.abs(a[i] - b[i]) > 3) n++;
  return n / a.length;
}
/** Black out regions (blocked apps) before anything leaves the computer. */
export function maskRects(b: Bitmap, origin: { x: number; y: number }, rects: Rect[]) {
  for (const r of rects) {
    const x0 = Math.max(0, r.x - origin.x), x1 = Math.min(b.width, r.x - origin.x + r.width);
    const y0 = Math.max(0, r.y - origin.y), y1 = Math.min(b.height, r.y - origin.y + r.height);
    if (x1 > x0) for (let y = y0; y < y1; y++) b.data.fill(0, y * b.stride + x0 * 4, y * b.stride + x1 * 4);
  }
}
export const contains = (r: Rect, p: { x: number; y: number }) => p.x >= r.x && p.y >= r.y && p.x < r.x + r.width && p.y < r.y + r.height;

/**
 * The control around a point: grow until a border or a background change is met. Reading only its inside
 * matters because OCR fails on text enclosed by a button outline. Units are bitmap pixels.
 */
export function controlAround(b: Bitmap, p: { x: number; y: number }, maxW: number, maxH: number): Rect {
  const at = (x: number, y: number) => { const o = y * b.stride + x * 4; return [b.data[o], b.data[o + 1], b.data[o + 2]]; };
  const clampX = (v: number) => Math.max(0, Math.min(b.width - 1, v)), clampY = (v: number) => Math.max(0, Math.min(b.height - 1, v));
  // The most common colour near the point is the control's background, even when the point is on a letter.
  const count = new Map<number, number>(); let bg = [0, 0, 0], best = 0;
  for (let y = clampY(p.y - 14); y <= clampY(p.y + 14); y++) for (let x = clampX(p.x - 30); x <= clampX(p.x + 30); x++) {
    const c = at(x, y), k = (c[0] >> 3 << 10) | (c[1] >> 3 << 5) | c[2] >> 3, n = (count.get(k) ?? 0) + 1;
    count.set(k, n); if (n > best) { best = n; bg = c; }
  }
  const off = (x: number, y: number) => { const c = at(x, y); return Math.abs(c[0] - bg[0]) + Math.abs(c[1] - bg[1]) + Math.abs(c[2] - bg[2]) > 24; };
  const row = (y: number) => { let n = 0; for (let x = clampX(p.x - 16); x <= clampX(p.x + 16); x++) if (off(x, y)) n++; return n > 28; };
  let top = clampY(p.y), bottom = top;
  while (top > 0 && p.y - top < maxH && !row(top - 1)) top--;
  while (bottom < b.height - 1 && bottom - p.y < maxH && !row(bottom + 1)) bottom++;
  const column = (x: number) => { let n = 0; for (let y = top; y <= bottom; y++) if (off(x, y)) n++; return n > (bottom - top + 1) * 0.85; };
  let left = clampX(p.x), right = left;
  while (left > 0 && p.x - left < maxW && !column(left - 1)) left--;
  while (right < b.width - 1 && right - p.x < maxW && !column(right + 1)) right++;
  return { x: left, y: top, width: right - left + 1, height: bottom - top + 1 };
}
/** Share of pixels that differ clearly in a box around a point (bitmap pixels), 0 to 1. */
export function changeNear(a: Bitmap, b: Bitmap, p: { x: number; y: number }, w: number, h: number): number {
  if (a.width !== b.width || a.height !== b.height) return 1;
  const x0 = Math.max(0, Math.round(p.x - w / 2)), x1 = Math.min(a.width, Math.round(p.x + w / 2)), y0 = Math.max(0, Math.round(p.y - h / 2)), y1 = Math.min(a.height, Math.round(p.y + h / 2));
  let n = 0;
  for (let y = y0; y < y1; y++) for (let x = x0; x < x1; x++) { const o = y * a.stride + x * 4, q = y * b.stride + x * 4; if (Math.abs(a.data[o] - b.data[q]) + Math.abs(a.data[o + 1] - b.data[q + 1]) + Math.abs(a.data[o + 2] - b.data[q + 2]) > 60) n++; }
  return n / Math.max(1, (x1 - x0) * (y1 - y0));
}
