import { nativeImage } from 'electron';
import type { Rect } from '../../shared/types/index.ts';
import { ocrDataDir } from '../../shared/paths.ts';
import type { Frame } from './screen-capture.ts';
import type { Worker } from 'tesseract.js';

export interface TextLine { text: string; rect: Rect }
let worker: Promise<Worker> | undefined;

/** Runs offline with the bundled English data. */
function getWorker() {
  worker ??= import('tesseract.js').then(t => (t.default ?? t).createWorker('eng', 1, { langPath: ocrDataDir(), gzip: true, cacheMethod: 'none', errorHandler: () => {} }))
    .then(async w => { await w.setParameters({ tessedit_pageseg_mode: '11' as any }); return w; });
  worker.catch(() => { worker = undefined; });
  return worker;
}
export const warmOcr = () => { getWorker().catch(() => {}); };
export const stopOcr = async () => { await (await worker)?.terminate(); };

/** Read text in `region` (native coordinates). Small regions are enlarged, which small UI text needs. */
export async function readText(f: Frame, region: Rect = f.mapper.screen): Promise<TextLine[]> {
  const s = f.mapper.screen, k = f.bitmap.width / s.width;
  const x = Math.max(s.x, region.x), y = Math.max(s.y, region.y);
  const w = Math.min(s.x + s.width, region.x + region.width) - x, h = Math.min(s.y + s.height, region.y + region.height) - y;
  if (w < 4 || h < 4) return [];
  const { width, height, stride, data } = f.bitmap;
  const crop = { x: Math.round((x - s.x) * k), y: Math.round((y - s.y) * k), width: Math.round(w * k), height: Math.round(h * k) };
  crop.width = Math.min(crop.width, width - crop.x); crop.height = Math.min(crop.height, height - crop.y);
  const cut = Buffer.allocUnsafe(crop.width * crop.height * 4);
  for (let r = 0; r < crop.height; r++) data.copy(cut, r * crop.width * 4, (crop.y + r) * stride + crop.x * 4, (crop.y + r) * stride + (crop.x + crop.width) * 4);
  const up = crop.width < 1000 ? 2 : 1;
  const img = nativeImage.createFromBitmap(cut, { width: crop.width, height: crop.height });
  const png = (up > 1 ? img.resize({ width: crop.width * up, quality: 'best' }) : img).toPNG();
  const { data: res } = await (await getWorker()).recognize(png, {}, { blocks: true });
  const lines: TextLine[] = [];
  for (const b of res.blocks ?? []) for (const p of b.paragraphs) for (const l of p.lines) {
    const words = l.words.filter(v => v.confidence > 35 && /[\p{L}\p{N}]/u.test(v.text));
    // A wide gap means separate buttons that share a baseline.
    let run: typeof words = [];
    const emit = () => {
      if (!run.length) return;
      const x0 = Math.min(...run.map(v => v.bbox.x0)), x1 = Math.max(...run.map(v => v.bbox.x1)), y0 = Math.min(...run.map(v => v.bbox.y0)), y1 = Math.max(...run.map(v => v.bbox.y1));
      const to = (v: number) => v / up / k;
      lines.push({ text: run.map(v => v.text).join(' '), rect: { x: Math.round(x + to(x0)), y: Math.round(y + to(y0)), width: Math.round(to(x1 - x0)), height: Math.round(to(y1 - y0)) } });
      run = [];
    };
    for (const v of words) {
      const prev = run.at(-1);
      if (prev && v.bbox.x0 - prev.bbox.x1 > (prev.bbox.y1 - prev.bbox.y0) * 1.4) emit();
      run.push(v);
    }
    emit();
  }
  return lines;
}
