/**
 * Commands that run at once with no model, key or network: "scroll down", "press ctrl+t", "open Notepad", "Chrome kholo".
 * They go through the same approvals and mode as everything else.
 *
 * The request is split into words and looked up. Every word has to be accounted for: one word too many, and the request
 * goes to the model, which can tell what was meant.
 */
import { parseCombo } from '../automation/keys.ts';

export interface InstantCall { name: string; input: Record<string, any> }

const words = (s: string) => s.split(/\s+/).filter(Boolean);
const setOf = (s: string) => new Set(words(s));
/** Several ways to say the same thing, separated by "/". */
const says = <T>(...rows: [string, T][]) => new Map(rows.flatMap(([ways, value]) => ways.split('/').map(w => [w.trim(), value] as const)));

const COURTESY = ['hey nodive', 'nodive', 'can you', 'could you', 'would you', 'please', 'plz', 'zara'];
/** With one of these the request has a second part, or describes something instead of naming it. */
const CONNECTS = setOf('about after and at aur before from for if in into ke ki ko mein on onto or par phir se so that then to until when which while with');
const VAGUE = setOf('a an another any it my new some that the these this those up');
const NOT_APPS = setOf('file folder link page tab window');

type Keys = { mac: string; other: string; browser?: boolean };
/** Keys that mean something else outside a browser are marked, and only used in one. */
const KEYS = says<Keys>(
  ['find / find on page / find in page / find on this page / find in this page / open find / show find / open find bar / show find bar', { mac: 'cmd+f', other: 'ctrl+f', browser: true }],
  ['back / go back / peeche jao / piche jao', { mac: 'cmd+[', other: 'alt+left', browser: true }],
  ['go forward / aage jao', { mac: 'cmd+]', other: 'alt+right', browser: true }],
  ['reload / refresh / reload page / refresh page / reload this page / refresh this page / refresh karo', { mac: 'cmd+r', other: 'ctrl+r', browser: true }],
  ['new tab / open new tab / naya tab / naya tab kholo', { mac: 'cmd+t', other: 'ctrl+t', browser: true }],
  ['next tab / go to next tab / switch to next tab / agla tab', { mac: 'ctrl+tab', other: 'ctrl+tab' }],
  ['previous tab / prev tab / go to previous tab / switch to previous tab / pichla tab', { mac: 'ctrl+shift+tab', other: 'ctrl+shift+tab' }],
  ['zoom in', { mac: 'cmd+=', other: 'ctrl+=' }], ['zoom out', { mac: 'cmd+-', other: 'ctrl+-' }],
  ['undo / undo it / undo that / undo this', { mac: 'cmd+z', other: 'ctrl+z' }],
);
const BROWSERS = ['chrome', 'chromium', 'edge', 'firefox', 'brave', 'opera', 'vivaldi', 'safari', 'arc', 'zen browser', 'duckduckgo'];
const CLICKS = says(['click / click here / click there / click it / click that / click karo', 'left_click'], ['double click / double click here / double click it', 'double_click'], ['right click / right click here / right click it', 'right_click']);

const WAYS = says(['up / upar / oopar', 'up'], ['down / neeche / niche', 'down']);
const STEP = 5, PAGE = 8, MOST = 30, REMEMBER_MS = 15_000;
/** What may follow "scroll down", in wheel steps. A plain number works too. */
const AMOUNTS = says(
  [' / more / karo', STEP], ['a bit / a little / a little bit / thoda', 2], ['a lot', 12],
  ['half a page / half a screen', PAGE / 2], ['a page / one page / a full page / a screen / one screen', PAGE], ['two pages / two screens', PAGE * 2], ['three pages / three screens', PAGE * 3],
);
const UNITS = setOf('times steps lines notches');
const AGAIN = says(['again / more / another / once more / one more time / keep going / keep scrolling / aur / phir se', 1], ['a little more / little more / a bit more / a little bit more / bit more / thoda aur', 0.5]);

const OPENS = setOf('open launch start'), HINDI_OPENS = ['kholo', 'khol do', 'open karo', 'chalu karo'];
const ENDINGS = setOf('ai app co com dev edu gov in info io me net org shop tv uk us xyz');

/** "youtube.com" or a full address. Not "notes.txt". */
function isAddress(s: string) {
  if (/^https?:\/\/\S+$/i.test(s)) return true;
  const labels = s.split('/')[0].toLowerCase().split('.');
  return labels.length > 1 && labels.every(l => /^[a-z0-9-]+$/.test(l)) && ENDINGS.has(labels.at(-1)!);
}
function dropCourtesy(s: string) {
  for (let again = true; again;) {
    again = false;
    for (const c of COURTESY) {
      if (s.toLowerCase().startsWith(c) && /^[\s,]/.test(s.slice(c.length))) { s = s.slice(c.length).replace(/^[\s,]+/, ''); again = true; }
    }
  }
  return s.replace(/[\s,]+(?:please|plz)[.!]*$/i, '');
}

export class InstantCommands {
  private last?: { call: InstantCall; at: number };
  constructor(private now = () => Date.now()) {}

  match(text: string, o: { platform: string; app: string }): InstantCall | null {
    const asked = text.trim();
    if (asked.length > 220 || asked.includes('\n')) return null;
    const request = dropCourtesy(asked), said = words(request);
    if (said.length === 2 && said[0].toLowerCase() === 'open') { const site = said[1].replace(/\.$/, ''); if (isAddress(site)) return { name: 'open_url', input: { url: site } }; }

    const s = request.replace(/[\s.!]+$/, ''), all = words(s), low = all.map(w => w.toLowerCase()), phrase = low.join(' ');
    const scroll = this.scroll(low) ?? this.again(phrase);
    if (scroll) return scroll;
    const keys = KEYS.get(phrase) ?? KEYS.get(low.filter(w => w !== 'the' && w !== 'a').join(' '));
    if (keys) return keys.browser && !BROWSERS.some(b => o.app.toLowerCase().includes(b)) ? null : { name: 'key', input: { text: o.platform === 'darwin' ? keys.mac : keys.other } };
    const click = CLICKS.get(phrase.replace('-', ' '));
    if (click) return { name: click, input: {} };

    const rest = s.slice(all[0]?.length ?? 0).trim();
    if (low[0] === 'press' && rest) return this.press(low.slice(1), o.platform);
    if (low[0] === 'type' && rest) return this.type(rest);
    if (OPENS.has(low[0])) return this.open(all.slice(1));
    const hindi = HINDI_OPENS.find(h => phrase.endsWith(` ${h}`));
    return hindi ? this.open(all.slice(0, -words(hindi).length)) : null;
  }

  private scroll(low: string[]): InstantCall | null {
    let dir: string | undefined, rest: string[] = [];
    if (low[0] === 'scroll' || (low[0] === 'go' && /page|screen/.test(low.at(-1)!))) { dir = WAYS.get(low[1]); rest = low.slice(2); }
    else if (low[0] === 'page' && low.length === 2) { dir = WAYS.get(low[1]); rest = ['a', 'page']; }
    else if (low.length > 1 && !/^(up|down)$/.test(low[0])) { dir = WAYS.get(low[0]); rest = low.slice(1).filter(w => w !== 'scroll' && w !== 'jao'); } // "neeche scroll karo"
    if (!dir) return null;
    if (rest[0] === 'by') rest = rest.slice(1);
    const count = /^\d{1,2}$/.test(rest[0] ?? '') && (rest.length === 1 || (rest.length === 2 && UNITS.has(rest[1]))) ? Math.min(MOST, Math.max(1, +rest[0])) : AMOUNTS.get(rest.join(' '));
    if (!count) return null;
    const call = { name: 'scroll', input: { scroll_direction: dir, scroll_amount: count } };
    this.last = { call, at: this.now() };
    return call;
  }

  /** "Again" and "a little more" mean something only shortly after a scroll. */
  private again(phrase: string): InstantCall | null {
    const share = AGAIN.get(phrase), { last } = this;
    if (!share || !last || this.now() - last.at > REMEMBER_MS) return null;
    last.at = this.now();
    return { name: 'scroll', input: { ...last.call.input, scroll_amount: Math.max(1, Math.round(last.call.input.scroll_amount * share)) } };
  }

  private press(low: string[], platform: string): InstantCall | null {
    if (low[0] === 'the') low = low.slice(1);
    if (/^keys?$/.test(low.at(-1) ?? '')) low = low.slice(0, -1);
    const combo = low.join('+').replace(/\++/g, '+');
    if (!combo || combo.split('+').length > 4) return null;
    try { parseCombo(combo, platform); return { name: 'key', input: { text: combo } }; } catch { return null; } // not a key, perhaps a button
  }

  /** Words in quotes are typed as they are. Without quotes, "a reply to Anna" is a job for the model. */
  private type(rest: string): InstantCall | null {
    const quoted = /^["'“](.+)["'”]$/.exec(rest);
    return quoted ? { name: 'type', input: { text: quoted[1] } } : this.plainWords(words(rest)) ? { name: 'type', input: { text: rest } } : null;
  }

  private open(name: string[]): InstantCall | null {
    if (/^(the|my)$/i.test(name[0] ?? '')) name = name.slice(1);
    if (name.length > 1 && /^(app|application)$/i.test(name.at(-1)!)) name = name.slice(0, -1);
    const text = name.join(' ');
    if (!name.length || name.length > 4 || text.length > 60 || !this.plainWords(name) || !/^[\p{L}\p{N} .&+-]+$/u.test(text)) return null;
    return name.length === 1 && NOT_APPS.has(text.toLowerCase()) ? null : { name: 'open_app', input: { name: text } };
  }

  /** One thing, said by its name. */
  private plainWords(list: string[]) { return !VAGUE.has(list[0].toLowerCase()) && !list.some(w => CONNECTS.has(w.toLowerCase()) || /[,;:!?]/.test(w)); }
}
