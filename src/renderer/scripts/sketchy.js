// Hand-drawn strokes for the diagrams, from OmniPilot (apps/desktop/src/assist/sketchy.ts). The same seed always gives the same wobble.
export function wobble(seed) { let s = (Math.abs(Math.floor(seed)) % 2147483646) + 1; return () => { s = (s * 16807) % 2147483647; return s / 2147483647 - 0.5; }; }
export function hash(text) { let h = 7; for (let i = 0; i < text.length; i++) h = (h * 31 + text.charCodeAt(i)) | 0; return h; }
const f = n => n.toFixed(1);
function roughLine(x1, y1, x2, y2, seed, amp = 1.6) {
  const r = wobble(seed), mx = (x1 + x2) / 2 + r() * amp * 2, my = (y1 + y2) / 2 + r() * amp * 2;
  return `M${f(x1 + r() * amp)} ${f(y1 + r() * amp)} Q${f(mx)} ${f(my)} ${f(x2 + r() * amp)} ${f(y2 + r() * amp)}`;
}
/** Four bowed sides whose corners overshoot a little, like a marker. */
export function roughRect(x, y, w, h, seed) {
  const o = 3;
  return [roughLine(x - o, y, x + w + o * 0.4, y, seed), roughLine(x + w, y - o * 0.6, x + w, y + h + o, seed + 1), roughLine(x + w + o * 0.6, y + h, x - o * 0.4, y + h, seed + 2), roughLine(x, y + h + o * 0.5, x, y - o, seed + 3)].join(' ');
}
export function arrowHead(x, y, a, size = 11) {
  const l = a + Math.PI - 0.45, r = a + Math.PI + 0.45;
  return `M${f(x + Math.cos(l) * size)} ${f(y + Math.sin(l) * size)} L${f(x)} ${f(y)} L${f(x + Math.cos(r) * size)} ${f(y + Math.sin(r) * size)}`;
}
export const PASTELS = [['#ECE6FF', '#7C5CFC'], ['#D9F5EA', '#14A588'], ['#FFE0DC', '#E0605A'], ['#FFF1C2', '#C99A00'], ['#DCE8FF', '#4A7BF7']];
