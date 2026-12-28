// Diagrams drawn by hand on a sheet of paper, to explain something. From OmniPilot (apps/desktop/src/assist/Diagram.tsx).
// The card builds up while it is explained: a part appears when it is named, or all of them after a moment.
// The words come from a model, so they are only ever set as plain text.
import { arrowHead, hash, PASTELS, roughRect, wobble } from './sketchy.js';

const NW = 188, PAD = 28, BAR = 30, TITLE = 54, STAGGER = 260, REVEAL_ALL_MS = 2600, NS = 'http://www.w3.org/2000/svg';
const paper = document.getElementById('paper');
const div = (className, parent, text) => { const e = document.createElement('div'); e.className = className; if (text) e.textContent = text; parent.append(e); return e; };
const svg = (name, attrs, parent) => { const e = document.createElementNS(NS, name); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); parent.append(e); return e; };

/** Centres of the parts, and the size of the drawing. */
function place(d, nh) {
  const n = d.nodes.length, raw = [];
  if (d.layout === 'steps') { const per = Math.ceil(n / (n > 5 ? 2 : 1)); d.nodes.forEach((_, i) => raw.push({ x: Math.floor(i / per) * (NW + 96), y: (i % per) * (nh + 46) })); }
  else if (d.layout === 'pairs') { const head = d.columns ? 34 : 0; d.nodes.forEach((_, i) => raw.push({ x: (i % 2) * (NW + 150), y: head + Math.floor(i / 2) * (nh + 30) })); }
  else if (d.layout === 'cycle' || d.layout === 'hub') {
    const hub = d.layout === 'hub', ring = hub ? n - 1 : n, rx = Math.max(hub ? 260 : 250, ((NW + 70) * ring) / (2 * Math.PI) * 1.35), ry = Math.max(hub ? 150 : 170, rx * 0.62);
    d.nodes.forEach((_, i) => { if (hub && !i) { raw.push({ x: 0, y: 0 }); return; } const a = -Math.PI / 2 + ((hub ? i - 1 : i) * 2 * Math.PI) / Math.max(1, ring); raw.push({ x: Math.cos(a) * rx, y: Math.sin(a) * ry }); });
  } else if (d.layout === 'tree') {
    const incoming = new Set(d.edges.map(e => e.to)), level = {}, queue = d.nodes.filter(x => !incoming.has(x.id)).map(x => x.id);
    if (!queue.length) queue.push(d.nodes[0].id);
    for (const id of queue) level[id] = 0;
    for (let i = 0; i < queue.length; i++) for (const e of d.edges) if (e.from === queue[i] && level[e.to] === undefined) { level[e.to] = level[e.from] + 1; queue.push(e.to); }
    const rows = []; for (const x of d.nodes) (rows[level[x.id] ??= 0] ??= []).push(x.id);
    const widest = Math.max(...rows.map(r => r.length)), at = {};
    rows.forEach((r, ri) => r.forEach((id, ci) => { at[id] = { x: (ci + (widest - r.length) / 2) * (NW + 40), y: ri * (nh + 64) }; }));
    for (const x of d.nodes) raw.push(at[x.id]);
  } else { const cols = Math.min(n, 4); d.nodes.forEach((_, i) => { const r = Math.floor(i / cols), c = i % cols; raw.push({ x: (r % 2 ? cols - 1 - c : c) * (NW + 64), y: r * (nh + 58) }); }); } // flow snakes, so each link stays short
  const minX = Math.min(...raw.map(p => p.x)), minY = Math.min(0, ...raw.map(p => p.y)), pos = {};
  d.nodes.forEach((x, i) => { pos[x.id] = { x: raw[i].x - minX + NW / 2, y: raw[i].y - minY + nh / 2 }; });
  const all = Object.values(pos);
  return { pos, w: Math.max(...all.map(p => p.x)) + NW / 2, h: Math.max(...all.map(p => p.y)) + nh / 2 };
}
/** Where the line from a towards b leaves a's box. */
function edgeOf(a, b, nh, gap) { const dx = b.x - a.x, dy = b.y - a.y, t = Math.min((NW / 2 + gap) / Math.abs(dx || 1e-6), (nh / 2 + gap) / Math.abs(dy || 1e-6)); return { x: a.x + dx * t, y: a.y + dy * t }; }

/** Near the given spot, never under our own window, and scaled down to fit. */
function placeCard(w, h, spot, avoid) {
  let area = { x: 16, y: 16, w: innerWidth - 32, h: innerHeight - 40 };
  if (avoid && avoid.width > 0) {
    const under = avoid.y + avoid.height + 12;
    if (under < innerHeight * 0.45) area = { ...area, y: Math.max(16, under), h: innerHeight - 24 - Math.max(16, under) };
    else { const right = avoid.x + avoid.width + 16, l = avoid.x - 32, r = innerWidth - 16 - right; area = l >= r ? { ...area, w: l } : { ...area, x: right, w: r }; }
  }
  const scale = Math.max(0.2, Math.min(1, area.w / w, area.h / h)), cx = spot?.x ?? area.x + area.w / 2, cy = spot?.y ?? area.y + area.h / 2;
  const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
  return { left: clamp(cx - w * scale / 2, area.x, area.x + area.w - w * scale), top: clamp(cy - h * scale / 2, area.y, area.y + area.h - h * scale), scale };
}

let now = null, timer;
/** Show the parts up to `n`, one after another. */
function reveal(n) {
  const from = now.shown; if (n <= from) return; now.shown = n;
  for (const { el, last, extra } of now.pieces) if (last >= from && last < n) { el.style.setProperty('--d', `${(last - from) * STAGGER + extra}ms`); el.classList.remove('dg-off'); }
}
export function focusPart(id) {
  const i = now?.d.nodes.findIndex(n => n.id === id) ?? -1; if (i < 0) return;
  clearTimeout(timer); reveal(i + 1);
  for (const { el, ids } of now.pieces) { el.classList.toggle('dg-focus', ids.length === 1 && ids[0] === id); el.classList.toggle('dg-dim', ids.length === 2 && !ids.includes(id)); }
}
export function showDiagram(d, spot, avoid) {
  clearTimeout(timer); paper.replaceChildren(); now = null;
  if (!d) return;
  const nh = d.nodes.some(n => n.note) ? 84 : 58, { pos, w, h } = place(d, nh), order = Object.fromEntries(d.nodes.map((n, i) => [n.id, i])), pieces = [];
  const head = BAR + (d.title ? TITLE : 24), W = Math.max(w + PAD * 2, 300, d.title ? Math.min(d.title.length * 12.5 + 70, 900) : 0), H = h + head + PAD, at = placeCard(W, H, spot, avoid);
  const card = div('dg', paper); card.setAttribute('role', 'img'); card.setAttribute('aria-label', d.title || 'Diagram');
  Object.assign(card.style, { left: `${at.left}px`, top: `${at.top}px`, width: `${W}px`, height: `${H}px`, scale: at.scale });
  const bar = div('dg-bar', card); div('dg-dot', bar); bar.append('NoDive'); div('dg-hint', bar, 'Esc twice to close');
  if (d.title) div('dg-title', card, d.title);
  const body = div('dg-body', card); Object.assign(body.style, { left: `${(W - w) / 2}px`, top: `${head}px`, width: `${w}px`, height: `${h}px` });
  d.columns?.forEach((c, i) => { if (c) Object.assign(div('dg-col', body, c).style, { left: `${i * (NW + 150)}px`, width: `${NW}px` }); });
  const lines = svg('svg', { width: w, height: h, class: 'dg-lines' }, body);
  for (const e of d.edges) {
    const A = pos[e.from], B = pos[e.to], p = edgeOf(A, B, nh, 8), q = edgeOf(B, A, nh, 10), r = wobble(hash(e.from + e.to)), m = { x: (p.x + q.x) / 2, y: (p.y + q.y) / 2 };
    let c = { x: m.x + r() * 10, y: m.y + r() * 10 };
    if (d.layout === 'cycle') { const ox = m.x - w / 2, oy = m.y - h / 2, l = Math.hypot(ox, oy) || 1; c = { x: m.x + (ox / l) * 34, y: m.y + (oy / l) * 34 }; } // bowed outwards, so the loop reads as a loop
    const g = svg('g', { class: 'dg-link dg-off' }, lines), mid = { x: (p.x + 2 * c.x + q.x) / 4, y: (p.y + 2 * c.y + q.y) / 4 };
    svg('path', { d: `M${p.x} ${p.y} Q${c.x} ${c.y} ${q.x} ${q.y}`, pathLength: 1, class: 'dg-draw' }, g);
    svg('path', { d: arrowHead(q.x, q.y, Math.atan2(q.y - c.y, q.x - c.x)), class: 'dg-late' }, g);
    if (e.label) { const lw = e.label.length * 7.2 + 14; svg('rect', { x: mid.x - lw / 2, y: mid.y - 12, width: lw, height: 24, rx: 6, class: 'dg-late' }, g); svg('text', { x: mid.x, y: mid.y + 5, 'text-anchor': 'middle', class: 'dg-late' }, g).textContent = e.label; }
    pieces.push({ el: g, last: Math.max(order[e.from], order[e.to]), extra: 200, ids: [e.from, e.to] });
  }
  d.nodes.forEach((n, i) => {
    const p = pos[n.id], [fill, ink] = PASTELS[(d.layout === 'pairs' ? Math.floor(i / 2) : i) % PASTELS.length], b = div('dg-node dg-off', body);
    Object.assign(b.style, { left: `${p.x - NW / 2}px`, top: `${p.y - nh / 2}px`, width: `${NW}px`, height: `${nh}px` }); b.style.setProperty('--fill', fill); b.style.setProperty('--pen', ink);
    svg('path', { d: roughRect(0, 0, NW, nh, hash(n.id) + i), pathLength: 1, class: 'dg-draw' }, svg('svg', { width: NW + 12, height: nh + 12, viewBox: `-6 -6 ${NW + 12} ${nh + 12}`, class: 'dg-frame' }, b));
    if (/^(steps|flow|cycle)$/.test(d.layout)) div('dg-num', b, String(i + 1));
    div('dg-label', b, n.label); if (n.note) div('dg-note', b, n.note);
    pieces.push({ el: b, last: i, extra: 0, ids: [n.id] });
  });
  now = { d, pieces, shown: 0 };
  if (d.focus) focusPart(d.focus); else { reveal(1); timer = setTimeout(() => reveal(d.nodes.length), REVEAL_ALL_MS); }
}
