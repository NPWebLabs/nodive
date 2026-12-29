import gsap from 'gsap';
import { setTheme } from './theme.js';
import { focusPart, showDiagram } from './diagram.js';

const NS = 'http://www.w3.org/2000/svg', ink = document.getElementById('ink');
const buddy = document.getElementById('buddy'), craft = document.getElementById('craft'), rays = buddy.querySelector('.rays'), oops = buddy.querySelector('#oops span span'), trail = document.getElementById('trail'), say = buddy.querySelector('b');
const calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
const el = (name, attrs, parent) => { const e = document.createElementNS(NS, name); for (const [k, v] of Object.entries(attrs)) e.setAttribute(k, v); parent.append(e); return e; };

function draw(s) {
  const g = el('g', {}, ink), { x, y } = s, x2 = s.x2 ?? x + 120, y2 = s.y2 ?? y + 50;
  const line = d => { for (const c of ['casing', 'stroke']) { const p = el('path', { d, class: c }, g); const n = p.getTotalLength(); if (!calm) gsap.fromTo(p, { strokeDasharray: n, strokeDashoffset: n }, { strokeDashoffset: 0, duration: 0.45, ease: 'power2.out', onComplete: () => p.removeAttribute('style') }); } };
  const box = `M${x} ${y}H${x2}V${y2}H${x}Z`;
  let tx = x, ty = y;
  if (s.kind === 'circle') { const r = s.x2 != null ? Math.max(18, Math.hypot(x2 - x, y2 - y)) : 34; line(`M${x} ${y - r}A${r} ${r} 0 1 1 ${x - 0.1} ${y - r}`); ty = y + r + 24; }
  else if (s.kind === 'rect') { line(box); ty = Math.max(y, y2) + 24; tx = (x + x2) / 2; }
  else if (s.kind === 'highlight') { el('path', { d: box, class: 'fill' }, g); ty = Math.max(y, y2) + 24; tx = (x + x2) / 2; }
  else if (s.kind === 'arrow') { const a = Math.atan2(y2 - y, x2 - x), h = q => `${x2 - 18 * Math.cos(a + q)} ${y2 - 18 * Math.sin(a + q)}`; line(`M${x} ${y}L${x2} ${y2}M${h(0.5)}L${x2} ${y2}L${h(-0.5)}`); ty = y + (y2 < y ? 26 : -14); }
  if (s.text) label(g, s.text, tx, ty);
}
function label(g, text, x, y) {
  const lines = []; for (const w of text.split(/\s+/)) { if (lines.length && `${lines.at(-1)} ${w}`.length <= 34) lines[lines.length - 1] += ` ${w}`; else lines.push(w); }
  const tag = el('rect', { class: 'tag', rx: 8 }, g), t = el('text', { 'text-anchor': 'middle' }, g);
  lines.forEach((l, i) => { el('tspan', { x: 0, y: i * 21 }, t).textContent = l; });
  const b = t.getBBox(), w = b.width + 24, h = b.height + 14;
  const left = Math.max(8, Math.min(innerWidth - w - 8, x - w / 2)), top = Math.max(8, Math.min(innerHeight - h - 8, y - 15));
  for (const [k, v] of Object.entries({ x: left, y: top, width: w, height: h })) tag.setAttribute(k, v);
  t.setAttribute('transform', `translate(${left + w / 2} ${top + 7 - b.y})`);
}

// ---- The companion: an arrow that follows your pointer at rest, and flies to the spot NoDive is about to use ----
const WORDS = { listening: 'Listening', thinking: 'Thinking', working: 'Working', paused: 'You have control', approval: 'Waiting for approval', done: 'Done' };
const BESIDE = { x: 18, y: 14 }, NOSE = 113.3; // the drawn arrow points up and to the left; this turns its nose to 0 degrees
const at = { x: innerWidth / 2, y: innerHeight / 2 };
let shown = false, flight, bob;
gsap.set(craft, { svgOrigin: '2 2' });
function place() { gsap.set(buddy, { x: at.x, y: at.y }); buddy.classList.toggle('flip', at.x > innerWidth - 380); buddy.classList.toggle('up', at.y > innerHeight - 110); }
function reveal(on) { if (on === shown) return; shown = on; gsap.to(buddy, { opacity: on ? 1 : 0, duration: calm ? 0 : 0.2 }); if (!on) buddy.dataset.state = 'gone'; }
function level(v) { buddy.style.setProperty('--lvl', Math.min(1, Math.max(0, v))); }
function still() { gsap.ticker.remove(glide); bob?.kill(); bob = undefined; flight?.kill(); buddy.classList.remove('flying', 'moving'); trail.replaceChildren(); gsap.killTweensOf(craft); gsap.set(craft, { rotation: 0, x: 0, y: 0 }); }
function show(state) {
  if (buddy.dataset.state === state) return;
  still(); buddy.dataset.state = state; level(0);
  if (calm) return;
  if (state === 'working') bob = gsap.to(craft, { y: 2, duration: 0.6, repeat: -1, yoyo: true, ease: 'sine.inOut' });
  if (state === 'error') gsap.fromTo(craft, { x: -9 }, { x: 0, duration: 0.7, ease: 'elastic.out(1.3, 0.18)' });
  if (state === 'done') gsap.fromTo(buddy.querySelectorAll('.party, .check'), { opacity: 0 }, { opacity: 1, duration: 0.35, ease: 'power2.out', clearProps: 'opacity' });
}
function land() { if (!calm) gsap.fromTo(rays, { scale: 0.3, opacity: 1, svgOrigin: '2 2' }, { scale: 1.3, opacity: 0, duration: 0.5, ease: 'power2.out' }); }

/** At rest: keep close beside the user's pointer, with the ribbon showing only while it moves. */
let rested, goal;
/** Below and to the right of the pointer, or on the other side of it where the screen ends. */
const beside = p => ({ x: p.x + (p.x > innerWidth - 66 ? -54 : BESIDE.x), y: p.y + (p.y > innerHeight - 62 ? -50 : BESIDE.y) });
function glide(_time, ms) {
  const k = 1 - Math.exp(-Math.min(ms, 50) / 22), dx = goal.x - at.x, dy = goal.y - at.y;
  if (Math.hypot(dx, dy) < 0.4) { Object.assign(at, goal); gsap.ticker.remove(glide); } else { at.x += dx * k; at.y += dy * k; }
  place();
}
function follow(p) {
  goal = beside(p);
  if (!shown) Object.assign(at, goal);
  show('idle'); reveal(true); clearTimeout(rested);
  if (calm) { Object.assign(at, goal); place(); return; }
  buddy.classList.add('moving'); rested = setTimeout(() => buddy.classList.remove('moving'), 180);
  gsap.ticker.add(glide); // adding it twice has no effect
}

/** Fly along a shallow arc, nose first, and leave a short wake. */
function fly(to) {
  gsap.ticker.remove(glide); flight?.kill(); trail.replaceChildren(); clearTimeout(rested);
  const from = { ...at }, d = Math.hypot(to.x - from.x, to.y - from.y);
  if (calm || d < 12) { Object.assign(at, to); place(); land(); return; }
  const mid = { x: (from.x + to.x) / 2, y: (from.y + to.y) / 2 - Math.min(90, d * 0.18) }, wake = el('path', {}, trail), n = { t: 0 };
  const point = t => ({ x: (1 - t) ** 2 * from.x + 2 * t * (1 - t) * mid.x + t * t * to.x, y: (1 - t) ** 2 * from.y + 2 * t * (1 - t) * mid.y + t * t * to.y });
  const turn = t => { const a = point(Math.max(0, t - 0.02)), b = point(Math.min(1, t + 0.02)), r = Math.atan2(b.y - a.y, b.x - a.x) * 180 / Math.PI + NOSE; return r > 180 ? r - 360 : r; };
  buddy.classList.add('flying');
  flight = gsap.to(n, {
    t: 1, duration: Math.min(0.75, 0.25 + d / 2200), ease: 'power2.inOut',
    onUpdate: () => { Object.assign(at, point(n.t)); place(); gsap.set(craft, { rotation: turn(n.t) * Math.min(1, n.t * 6, (1 - n.t) * 6) }); const tail = []; for (let i = 0; i <= 8; i++) { const p = point(Math.max(0, n.t - 0.16 * (1 - i / 8))); tail.push(`${p.x} ${p.y}`); } wake.setAttribute('d', `M${tail.join('L')}`); },
    onComplete: () => { buddy.classList.remove('flying'); gsap.set(craft, { rotation: 0 }); gsap.to(wake, { opacity: 0, duration: 0.25, onComplete: () => wake.remove() }); land(); },
  });
}

window.dive.onOverlay(m => {
  if (m.type === 'shapes') { if (!m.keep) ink.replaceChildren(); m.shapes.forEach(draw); }
  else if (m.type === 'diagram') showDiagram(m.diagram, m.spot, m.avoid);
  else if (m.type === 'focus') focusPart(m.id);
  else if (m.type === 'cursor') follow(m);
  else if (m.type === 'level') level(m.level);
  else if (m.type === 'pointer') { if (!shown) Object.assign(at, { x: m.x, y: m.y }); show('working'); reveal(true); say.textContent = m.label; fly({ x: m.x, y: m.y }); }
  else if (m.type === 'state') {
    if (m.state === 'gone') { still(); reveal(false); return; }
    if (m.theme) setTheme(m.theme);
    const spot = m.from && beside(m.from);
    show(m.state);
    if (spot && (!shown || m.state === 'listening')) { Object.assign(at, spot); place(); reveal(true); }
    if (m.state === 'error') oops.textContent = m.label || 'Couldn’t complete the task';
    else say.textContent = m.state === 'listening' && m.label ? m.label.slice(-60) : m.mode === 'preview' && /working|thinking/.test(m.state) ? 'Preview' : m.label || WORDS[m.state] || '';
  }
});
