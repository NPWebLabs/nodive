import { readFile } from 'node:fs/promises';
import path from 'node:path';

export type Cell = string | number | boolean | null;
export interface Sheet { name?: string; rows: Cell[][] }
export const TEXT = /\.(txt|md|markdown|csv|tsv|json|jsonl|xml|ya?ml|html?|css|scss|js|mjs|cjs|jsx|ts|tsx|php|py|rb|java|kt|c|h|cpp|cs|go|rs|sh|ps1|bat|sql|ini|toml|log|srt|vtt|svg)$/i;
const ext = (f: string) => path.extname(f).toLowerCase();

export async function readDocument(file: string): Promise<string> {
  const data = await readFile(file);
  switch (ext(file)) {
    case '.pdf': { const { extractText, getDocumentProxy } = await import('unpdf'); const { text, totalPages } = await extractText(await getDocumentProxy(new Uint8Array(data)), { mergePages: false }); return `${totalPages} pages\n${(text as string[]).map((t, i) => `--- page ${i + 1} ---\n${t}`).join('\n')}`; }
    case '.docx': { const m = await import('mammoth'); return ((m as any).default ?? m).extractRawText({ buffer: data }).then((r: any) => r.value); }
    case '.xlsx': {
      const book = await openBook(data), out: string[] = [];
      book.eachSheet((s: any) => { out.push(`--- sheet "${s.name}", ${s.rowCount} rows ---`); s.eachRow((r: any) => out.push((r.values as any[]).slice(1).map(cellText).join('\t'))); });
      return out.join('\n');
    }
  }
  if (TEXT.test(file) || !data.subarray(0, 4000).includes(0)) return data.toString('utf8');
  throw new Error(`${ext(file) || 'This'} files cannot be read as text. Open it in its app instead.`);
}
async function openBook(data: Buffer) { const m: any = await import('exceljs'), book = new (m.default ?? m).Workbook(); await book.xlsx.load(data); return book; }
const cellText = (v: any): string => v == null ? '' : v instanceof Date ? v.toISOString().slice(0, 10) : typeof v === 'object' ? cellText(v.result ?? v.text ?? v.richText?.map((t: any) => t.text).join('') ?? v.formula) : String(v);

/** Only plain calculations. Functions that fetch or link outward could leak data from a page that was read. */
const FORMULA = /^=[A-Z0-9$:(),.+\-*/ %<>=&"!']+$/i, OUTWARD = /HYPERLINK|WEBSERVICE|IMPORT|FILTERXML|RTD|DDE|CALL|EXEC|\|/i;

export async function buildDocument(file: string, content: string, sheets: Sheet[]): Promise<Buffer | string> {
  if (ext(file) === '.xlsx') {
    if (!sheets.length) throw new Error('Give rows for a spreadsheet.');
    const m: any = await import('exceljs'), book = new (m.default ?? m).Workbook();
    sheets.forEach((s, i) => {
      const ws = book.addWorksheet((s.name || `Sheet${i + 1}`).replace(/[\\/?*[\]:]/g, ' ').slice(0, 31));
      for (const r of s.rows) ws.addRow(r.map(c => typeof c === 'string' && FORMULA.test(c) && !OUTWARD.test(c) ? { formula: c.slice(1) } : c));
      const head = ws.getRow(1); head.font = { bold: true, color: { argb: 'FFFFFFFF' } }; head.fill = { type: 'pattern', pattern: 'solid', fgColor: { argb: 'FF3B3486' } }; head.alignment = { vertical: 'middle', wrapText: true };
      ws.views = [{ state: 'frozen', ySplit: 1 }];
      (s.rows[0] ?? []).forEach((_, c) => { ws.getColumn(c + 1).width = Math.min(48, Math.max(11, ...s.rows.map(r => String(r[c] ?? '').length + 2))); ws.getColumn(c + 1).alignment = { vertical: 'top', wrapText: true }; });
    });
    return Buffer.from(await book.xlsx.writeBuffer());
  }
  if (/\.(csv|tsv)$/i.test(file) && sheets.length) {
    const sep = ext(file) === '.tsv' ? '\t' : ',';
    return '\ufeff' + sheets[0].rows.map(r => r.map(c => { const t = c == null ? '' : String(c); return /["\n\r,\t]/.test(t) ? `"${t.replace(/"/g, '""')}"` : t; }).join(sep)).join('\r\n');
  }
  if (ext(file) === '.docx') return buildDocx(content, sheets);
  if (!TEXT.test(file)) throw new Error('Save as .docx, .xlsx, .csv, .md or .txt.');
  return content;
}

/** Simple Markdown to Word: headings, lists, bold, links and tables. */
async function buildDocx(content: string, sheets: Sheet[]): Promise<Buffer> {
  const d = await import('docx');
  const runs = (t: string) => t.split(/(\*\*[^*]+\*\*|\[[^\]]+\]\(https?:\/\/[^)\s]+\))/).filter(Boolean).map(p => {
    const link = p.match(/^\[([^\]]+)\]\((.+)\)$/);
    if (link) return new d.ExternalHyperlink({ link: link[2], children: [new d.TextRun({ text: link[1], style: 'Hyperlink' })] });
    return p.startsWith('**') ? new d.TextRun({ text: p.slice(2, -2), bold: true }) : new d.TextRun(p);
  });
  const table = (rows: Cell[][]) => new d.Table({ width: { size: 100, type: d.WidthType.PERCENTAGE }, rows: rows.map((r, i) => new d.TableRow({ tableHeader: i === 0, children: r.map(c => new d.TableCell({ margins: { top: 60, bottom: 60, left: 100, right: 100 }, children: [new d.Paragraph({ children: [new d.TextRun({ text: String(c ?? ''), bold: i === 0 })] })] })) })) });
  const body: any[] = [], lines = content.split(/\r?\n/);
  for (let i = 0; i < lines.length; i++) {
    const l = lines[i].trimEnd(), h = l.match(/^(#{1,3})\s+(.*)/);
    if (!l.trim()) continue;
    if (/^\|.*\|$/.test(l)) {
      const rows: string[][] = [];
      for (; i < lines.length && /^\|.*\|\s*$/.test(lines[i]); i++) if (!/^\|[\s:|-]+\|\s*$/.test(lines[i])) rows.push(lines[i].trim().slice(1, -1).split('|').map(c => c.trim()));
      i--; const w = Math.max(...rows.map(r => r.length)); body.push(table(rows.map(r => [...r, ...Array(w - r.length).fill('')])), new d.Paragraph('')); continue;
    }
    if (h) body.push(new d.Paragraph({ heading: [d.HeadingLevel.HEADING_1, d.HeadingLevel.HEADING_2, d.HeadingLevel.HEADING_3][h[1].length - 1], children: runs(h[2]) }));
    else if (/^\s*[-*]\s+/.test(l)) body.push(new d.Paragraph({ bullet: { level: 0 }, children: runs(l.replace(/^\s*[-*]\s+/, '')) }));
    else if (/^\s*\d+[.)]\s+/.test(l)) body.push(new d.Paragraph({ numbering: { reference: 'n', level: 0 }, children: runs(l.replace(/^\s*\d+[.)]\s+/, '')) }));
    else body.push(new d.Paragraph({ spacing: { after: 140 }, children: runs(l) }));
  }
  for (const s of sheets) body.push(table(s.rows));
  return d.Packer.toBuffer(new d.Document({ numbering: { config: [{ reference: 'n', levels: [{ level: 0, format: d.LevelFormat.DECIMAL, text: '%1.', alignment: d.AlignmentType.START, style: { paragraph: { indent: { left: 720, hanging: 360 } } } }] }] }, sections: [{ children: body.length ? body : [new d.Paragraph('')] }] }));
}
