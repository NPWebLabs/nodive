import gsap from 'gsap';

/** The NoDive robot: one drawing, seventeen moods. Every part moves on its own, and the mood follows the real work. */
const EYES = { l: 71, r: 97, y: 59 };
const both = f => f(EYES.l) + f(EYES.r);
const arc = (x, up, w = 7) => `<path d="M${x - w} ${EYES.y + (up ? 3 : -2)}q${w} ${up ? -9 : 8} ${w * 2} 0"/>`;
const ask = (x, y, s, c = '') => `<g class="${c}"><path d="M${x - 4 * s} ${y - 3 * s}a${4 * s} ${4 * s} 0 1 1 ${5.5 * s} ${3.7 * s}q${-1.5 * s} ${0.8 * s} ${-1.5 * s} ${3 * s}M${x} ${y + 7.4 * s}v.1"/></g>`;
const FACES = {
  open: both(x => `<rect x="${x - 3.7}" y="${EYES.y - 8}" width="7.4" height="16" rx="3.700"/>`),
  bars: [4, 10, 20, 12, 24, 14, 9, 4].map((h, i) => `<path class="bar" d="M${63 + i * 6} ${EYES.y - h / 2}v${h}"/>`).join(''),
  calm: both(x => arc(x, false)), happy: both(x => arc(x, true)),
  cross: both(x => `<path d="M${x - 5} ${EYES.y - 5}l10 10m0-10l-10 10"/>`),
  ask: ask(EYES.l, EYES.y - 1, 1) + ask(EYES.r, EYES.y - 1, 1),
  squeeze: `<path d="M65 ${EYES.y - 6}l10 6-10 6M103 ${EYES.y - 6}l-10 6 10 6"/>`,
  talk: `${both(x => arc(x, false))}<ellipse class="mouth fill" cx="84" cy="71" rx="5.500" ry="4.500"/>`,
  wide: both(x => `<circle cx="${x}" cy="${EYES.y - 1}" r="7.500" fill="none"/><circle class="fill" cx="${x}" cy="${EYES.y - 1}" r="3"/>`),
  narrow: both(x => `<path d="M${x - 7} ${EYES.y - 2}h14"/><path class="fill" d="M${x - 4.5} ${EYES.y - 1}h9a4.500 5 0 0 1-9 0z"/>`),
};
const sparks = '<g class="sparks"><path d="M126 27l3-9M134 33l8-7M137 42l9-1"/></g>';
const badge = (fill, mark, tri) => `<g class="badge">${tri ? `<path d="M124 73l15 26h-30z" fill="${fill}" stroke="${fill}" stroke-width="6"/>` : `<circle cx="124" cy="88" r="14" fill="${fill}" stroke="none"/>`}<path d="${mark}" stroke="#fff" stroke-width="3.600"/></g>`;
const PROPS = {
  waves: '<g class="hear"><path d="M33 47q-7 13 0 26M26 41q-10 19 0 38"/><path d="M135 47q7 13 0 26M142 41q10 19 0 38"/></g><g class="mic"><rect x="78.500" y="88" width="11" height="17" rx="5.500" fill="#6f6df0" stroke="none"/><path d="M73.500 98a10.500 10.500 0 0 0 21 0M84 108.500v5M78.500 114h11"/></g>',
  bubble: '<g class="fillp"><circle class="b1" cx="126" cy="31" r="5"/><path class="b2" d="M136 8c7-3 15 1 15 7s-5 8-9 8l-5 4 1-5c-7-2-8-11-2-14z"/></g>',
  sparks,
  laptop: `${sparks}<g class="laptop"><path d="M92 73l47-5-6 33-46 5z" fill="#5b6079" stroke="none"/><path d="M95 76l40-4-5 26-39 4z" fill="#747a96" stroke="none"/><path d="M106 87l5 4-6 3M115 94h6" stroke="#fff" stroke-width="2.200"/><path d="M66 103l21 3 46-5-3 5-41 5-26-5z" fill="#474c63" stroke="none"/></g>`,
  page: '<g class="page"><path d="M83 66l58-9v36l-58 11z" fill="#a9b4ffcc" stroke="#e4e8ff" stroke-width="1.500"/><g stroke="#fff" stroke-width="2.600"><path class="line" d="M90 74l42-6.500"/><path class="line" d="M90 82l33-5"/><path class="line" d="M90 90l42-7"/></g></g>',
  lens: '<g class="lens"><path d="M129 93l11 11" stroke="#4a4f86" stroke-width="7"/><circle cx="118" cy="81" r="14.500" fill="#dfe6ff80" stroke="#4a4f86" stroke-width="4.500"/><path d="M110 77q3-6 9-6" stroke="#fff" stroke-width="2.200"/></g>',
  chart: '<g class="page"><path d="M96 65l44-7v34l-44 9z" fill="#a9b4ffcc" stroke="#e4e8ff" stroke-width="1.500"/><g stroke="#5d5ce0" stroke-width="5" stroke-linecap="butt"><path class="col" d="M106 95v-9"/><path class="col" d="M115 93v-15"/><path class="col" d="M124 91.500v-20"/><path class="col" d="M133 90v-24"/></g></g>',
  sound: '<g class="sound"><path d="M130 50q6 11 0 22"/><path d="M138 43q9 18 0 36"/><path d="M146 50q6 11 0 22"/></g>',
  check: `${sparks}${badge('#2fb457', 'M117.500 88.500l4.500 4.500 9-10')}`,
  bang: badge('#ee4b4b', 'M124 81v9M124 96.500v.1', true), warn: `${sparks}${badge('#f7ab2b', 'M124 81v9M124 96.500v.1', true)}`,
  asks: ask(34, 24, 1.5, 'q1') + ask(137, 24, 1.5, 'q2'),
  stars: '<g class="stars" fill="#ffbe3d" stroke="none"><path d="M33 13l3.500 7 7.500 1-5.500 5.500 1.300 7.500-6.800-3.600-6.800 3.600 1.300-7.500L22 21l7.500-1z"/><path d="M137 21l3.500 7 7.500 1-5.500 5.500 1.300 7.500-6.800-3.600-6.800 3.600 1.300-7.500L126 29l7.500-1z"/><circle cx="22" cy="42" r="2.600"/></g>',
  zzz: '<g class="z"><path class="z1" d="M119 27h7l-7 8h7"/><path class="z2" d="M131 11h10l-10 12h10"/></g>',
  hand: `${sparks}<g class="hand"><path d="M112 96c10 1 19-7 24-20" stroke="#cfcbf0" stroke-width="14"/><path d="M112 95c10 1 19-7 24-20" stroke="#eeedfb" stroke-width="11"/><path d="M131 74l-1-11M136 71l1-13M141 73l5-11M143 79l9-6" stroke="#bfbaea" stroke-width="7.500"/><circle cx="137" cy="76" r="9" fill="#bfbaea" stroke="none"/><path d="M131 74l-1-11M136 71l1-13M141 73l5-11M143 79l9-6" stroke="#f6f5ff" stroke-width="5.500"/><circle cx="137" cy="76" r="8" fill="#f6f5ff" stroke="none"/></g>`,
};
/** face, props, tilt of the body, and how the body moves */
const MOODS = {
  idle: ['open', '', 0, 'rest'], listening: ['bars', 'waves', 0, 'rest'], thinking: ['calm', 'bubble', -5, 'sway'], working: ['happy', 'sparks', 5, 'bounce'],
  typing: ['happy', 'laptop', -4, 'tap'], reading: ['open', 'page', 2, 'scan'], searching: ['open', 'lens', 2, 'scan'], analyzing: ['narrow', 'chart', 3, 'sway'],
  attention: ['wide', 'sparks', 0, 'perk'], speaking: ['talk', 'sound', 3, 'nod'], success: ['happy', 'check', 4, 'hop'], error: ['cross', 'bang', -3, 'shake'], warning: ['open', 'warn', 3, 'nudge'],
  confused: ['ask', 'asks', 7, 'sway'], excited: ['squeeze', 'stars', -5, 'jump'], sleeping: ['calm', 'zzz', 6, 'breathe'], bye: ['happy', 'hand', -5, 'rest'],
};
export const MOOD_NAMES = Object.keys(MOODS);

/** Which mood fits a tool. Where several fit, one is picked at random, so long tasks do not look mechanical. */
export function moodFor(tool = '', input = '') {
  const t = `${tool} ${input}`.toLowerCase(), any = (...m) => m[Math.floor(Math.random() * m.length)];
  if (/write_file|edit_file|\btype\b|^key|hold_key/.test(t)) return 'typing';
  if (/find_files|open_url|search/.test(t)) return 'searching';
  if (/read_|zoom|screenshot|list_folder/.test(t)) return any('reading', 'reading', 'analyzing');
  if (/list_windows|update_plan|annotate|diagram/.test(t)) return any('analyzing', 'thinking');
  return any('working', 'working', 'excited');
}

let ids = 0;
export function createMascot(host) {
  const n = `m${++ids}`, calm = matchMedia('(prefers-reduced-motion: reduce)').matches;
  host.classList.add('mascot');
  host.innerHTML = `<svg viewBox="4 0 156 130" aria-hidden="true"><defs>
    <radialGradient id="${n}b" cx=".38" cy=".24" r=".85"><stop offset="0" stop-color="#fff"/><stop offset=".55" stop-color="#f4f3fd"/><stop offset=".85" stop-color="#d9d6f4"/><stop offset="1" stop-color="#bdb8ea"/></radialGradient>
    <linearGradient id="${n}r" x1="0" x2="1"><stop offset="0" stop-color="#9c86ff"/><stop offset=".5" stop-color="#8fb0ff"/><stop offset="1" stop-color="#b9d6ff" stop-opacity=".2"/></linearGradient>
    <linearGradient id="${n}e" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#cfc6ff"/><stop offset="1" stop-color="#7f98ff"/></linearGradient>
    <radialGradient id="${n}s"><stop offset="0" stop-color="#8d86e8" stop-opacity=".55"/><stop offset="1" stop-color="#8d86e8" stop-opacity="0"/></radialGradient></defs>
    <ellipse class="shade" cx="80" cy="114" rx="40" ry="7" fill="url(#${n}s)"/>
    <g class="all"><path class="ringback" d="M116 47c17 3 20 20 1 30" stroke="#a9c8ff" stroke-width="3.500"/><circle class="dot back" r="3" fill="#a9c8ff"/>
      <g class="body"><ellipse cx="81" cy="64" rx="43" ry="42" fill="url(#${n}b)"/><path d="M58 33q12-9 27-8" stroke="#fff" stroke-width="4" opacity=".9"/>
        <path d="M58 53c1-12 10-17 26-17s25 5 26 17c1 17-9 26-27 26S57 70 58 53z" fill="#0a0a1c"/><path d="M64 48q4-7 13-8" stroke="#fff" stroke-width="2" opacity=".18"/>
        <g class="face" fill="url(#${n}e)" stroke="#a3a6ff" stroke-width="4.200"></g></g>
      <path class="ringfront" d="M43 45C17 50 10 71 31 83c20 9 53 7 76-2-25 4-50 4-66-4C25 69 28 56 45 49z" fill="url(#${n}r)" stroke="none"/><circle class="dot front" r="3.200" fill="#fff" stroke="#8f86ff" stroke-width="1.500"/>
      <g class="props" stroke="#7d74f2" stroke-width="4"></g></g></svg>`;
  const q = s => host.querySelector(s), all = s => host.querySelectorAll(s);
  const svg = q('svg'), body = q('.body'), face = q('.face'), props = q('.props'), whole = q('.all'), shade = q('.shade');
  let mood = '', level = 0, change, loops = [], timer, held = 0, next = null, wait;
  gsap.set(body, { transformOrigin: '50% 60%', svgOrigin: '81 66' }); gsap.set(all('.dot'), { opacity: 0 });
  const loop = t => { loops.push(t); return t; };
  const swing = (target, vars, duration, ease = 'sine.inOut') => loop(gsap.to(target, { ...vars, duration, ease, repeat: -1, yoyo: true }));

  function blink() { if (mood && ['open'].includes(MOODS[mood][0])) gsap.to(face, { scaleY: 0.08, svgOrigin: `84 ${EYES.y}`, duration: 0.07, yoyo: true, repeat: Math.random() < 0.25 ? 3 : 1 }); }
  /** Small things it does on its own, in a random order and at random times. */
  const GESTURES = [
    blink, blink, blink,
    () => gsap.timeline().to(face, { x: gsap.utils.random([-8, 8]), y: gsap.utils.random(-3, 3), duration: 0.25 }).to(face, { x: 0, y: 0, duration: 0.3 }, '+=.8'),
    () => gsap.timeline().to(body, { rotation: `+=${gsap.utils.random([-9, 9])}`, duration: 0.35, ease: 'back.out(2)' }).to(body, { rotation: MOODS[mood]?.[2] ?? 0, duration: 0.4 }, '+=.5'),
    () => gsap.timeline().to(whole, { y: -7, duration: 0.18, ease: 'power2.out' }).to(whole, { y: 0, duration: 0.4, ease: 'bounce.out' }),
    () => orbit(1.1, 0),
  ];
  function gesture() { clearTimeout(timer); if (calm) return; timer = setTimeout(() => { if (!document.hidden && !['sleeping', 'bye'].includes(mood)) gsap.utils.random(GESTURES)(); gesture(); }, gsap.utils.random(1800, 5200)); }
  /** A light that runs round the ring, in front of the robot and then behind it. */
  function orbit(duration, repeat) {
    const p = { a: 0 };
    return gsap.to(p, { a: Math.PI * 2, duration, repeat, ease: 'none', onUpdate() { const x = 78 + 55 * Math.cos(p.a), y = 65 + 18 * Math.sin(p.a), front = Math.sin(p.a) > 0; gsap.set(q('.front'), { attr: { cx: x, cy: y }, opacity: front ? 1 : 0 }); gsap.set(q('.back'), { attr: { cx: x, cy: y }, opacity: front ? 0 : 0.8 }); }, onComplete: () => gsap.set(all('.dot'), { opacity: 0 }) });
  }
  const MOVES = {
    rest() {}, breathe: () => swing(body, { scaleY: 0.96, scaleX: 1.02 }, 1.8),
    sway: tilt => { gsap.set(body, { rotation: tilt - 5 }); swing(body, { rotation: tilt + 5 }, 1.3); loop(orbit(2.4, -1)); },
    bounce: () => { swing(whole, { y: -6 }, 0.34, 'power1.out'); loop(orbit(1.5, -1)); },
    tap: () => { swing(body, { y: 2 }, 0.12); swing('.laptop', { y: 1 }, 0.09); loop(orbit(1.7, -1)); },
    scan: () => { gsap.set(face, { x: -5 }); swing(face, { x: 7 }, 0.75); loop(orbit(2, -1)); },
    nod: () => swing(body, { y: 3, rotation: '+=3' }, 0.3),
    perk: () => gsap.timeline().to(whole, { y: -7, duration: 0.12, ease: 'power2.out' }).to(whole, { y: 0, duration: 0.3, ease: 'back.out(3)' }),
    hop: () => gsap.timeline().to(whole, { y: -13, duration: 0.2, ease: 'power2.out' }).to(whole, { y: 0, duration: 0.55, ease: 'bounce.out' }),
    jump: () => loop(gsap.timeline({ repeat: -1, repeatDelay: 0.25 }).to(whole, { y: -12, rotation: 5, svgOrigin: '81 66', duration: 0.18, ease: 'power2.out' }).to(whole, { y: 0, rotation: 0, duration: 0.4, ease: 'bounce.out' })),
    shake: () => gsap.fromTo(whole, { x: -6 }, { x: 0, duration: 0.7, ease: 'elastic.out(1.500, .2)' }),
    nudge: () => loop(gsap.timeline({ repeat: -1, repeatDelay: 1.1 }).to(whole, { y: -6, duration: 0.14 }).to(whole, { y: 0, duration: 0.35, ease: 'bounce.out' })),
  };
  function animateProps() {
    const $$ = s => [...props.querySelectorAll(s)], each = (s, vars, d, gap, ease) => $$(s).forEach((e, i) => loop(gsap.to(e, { ...vars, duration: d, delay: i * gap, repeat: -1, yoyo: true, ease: ease ?? 'sine.inOut' })));
    each('.sparks path', { opacity: 0.15 }, 0.35, 0.12); each('.sound path', { opacity: 0.15 }, 0.28, 0.12); each('.hear path', { opacity: 0.2 }, 0.45, 0.15);
    each('.b1, .b2', { y: -4 }, 0.8, 0.25); each('.col', { scaleY: 0.45, transformOrigin: '50% 100%' }, 0.45, 0.14); each('.q1, .q2', { y: -6, rotation: 12, transformOrigin: '50% 50%' }, 0.7, 0.3);
    each('.stars > *', { rotation: 40, scale: 0.7, transformOrigin: '50% 50%' }, 0.5, 0.15); each('.lens', { x: -9, y: -7 }, 0.75, 0); each('.badge', { scale: 1.08, transformOrigin: '50% 50%' }, 0.6, 0);
    $$('.line').forEach((e, i) => { const len = e.getTotalLength(); loop(gsap.fromTo(e, { strokeDasharray: len, strokeDashoffset: len }, { strokeDashoffset: 0, duration: 0.5, delay: i * 0.35, repeat: -1, repeatDelay: 1.1 })); });
    $$('.z1, .z2').forEach((e, i) => loop(gsap.fromTo(e, { opacity: 0, y: 8 }, { opacity: 1, y: -5, duration: 1.8, delay: i * 0.8, repeat: -1, ease: 'sine.out' })));
    if ($$('.hand').length) loop(gsap.fromTo($$('.hand'), { rotation: -12, svgOrigin: '112 96' }, { rotation: 14, duration: 0.25, repeat: -1, yoyo: true, ease: 'sine.inOut' }));
  }
  function show(name) {
    if (name === mood) return;
    mood = name; held = performance.now();
    const [f, p, tilt, move] = MOODS[name];
    for (const l of loops.splice(0)) l.kill();
    host.dataset.mood = name; gsap.ticker.fps(40); gsap.ticker.remove(bars); if (name === 'listening' && !calm) gsap.ticker.add(bars);
    change?.kill(); gsap.killTweensOf([whole, body, face, shade]); gsap.set(all('.dot'), { opacity: 0 });
    const swap = () => { face.innerHTML = FACES[f]; face.classList.toggle('lines', f !== 'open'); };
    if (calm) { swap(); props.innerHTML = PROPS[p] ?? ''; gsap.set([face, whole], { x: 0, y: 0, scaleY: 1 }); gsap.set(body, { rotation: tilt }); return; }
    gsap.to(whole, { x: 0, y: 0, rotation: 0, duration: 0.15 });
    change = gsap.timeline().to(face, { scaleY: 0.05, x: 0, y: 0, svgOrigin: `84 ${EYES.y}`, duration: 0.08 }).add(swap).to(face, { scaleY: 1, duration: 0.2, ease: 'back.out(3)' });
    gsap.to(body, { rotation: tilt, y: 0, scaleX: 1, scaleY: 1, duration: 0.35, ease: 'back.out(2)', onComplete: () => { if (mood === name) MOVES[move](tilt); } });
    props.innerHTML = PROPS[p] ?? '';
    if (p) gsap.fromTo(props, { scale: 0.4, opacity: 0, svgOrigin: '100 70' }, { scale: 1, opacity: 1, duration: 0.35, ease: 'back.out(2)' });
    animateProps();
  }
  const bars = () => {
    const t = performance.now() / 1000;
    face.querySelectorAll('.bar').forEach((b, i) => gsap.set(b, { scaleY: 0.35 + Math.abs(Math.sin(t * 5 + i * 1.3)) * (0.2 + Math.min(1, level * 3.500)), transformOrigin: '50% 50%' }));
  };
  // Floating at rest is slow, so ten small steps a second look smooth and let the computer idle.
  if (!calm) setInterval(() => { if (!document.hidden && mood !== 'sleeping') svg.style.transform = `translateY(${(Math.sin(performance.now() / 570) * 1.6).toFixed(2)}px)`; }, 100);
  gesture(); show('idle');
  return {
    /** Change mood. A mood stays at least half a second, so quick steps can still be seen. `now` skips the wait. */
    set(name, now = false) {
      if (!MOODS[name]) return;
      next = name; clearTimeout(wait);
      wait = setTimeout(() => show(next), now ? 0 : Math.max(0, 500 - (performance.now() - held)));
    },
    level(v) { level = v; },
    /** One spoken word: the mouth opens and closes. */
    word() { const m = q('.mouth'); if (m && !calm) gsap.timeline({ overwrite: true }).to(m, { scaleY: gsap.utils.random(0.8, 1.25), transformOrigin: '50% 50%', duration: 0.06 }).to(m, { scaleY: 0.25, duration: 0.11 }); },
    /** It took in some of what you said. */
    nod() { if (!calm && mood === 'listening' && !gsap.isTweening(body)) gsap.timeline().to(body, { y: 2.5, rotation: gsap.utils.random([-4, 4]), duration: 0.12 }).to(body, { y: 0, rotation: 0, duration: 0.25 }); }, get mood() { return mood; },
  };
}
