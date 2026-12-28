/**
 * Commands that run at once with no model, key or network: "scroll down", "press ctrl+t", "open Notepad".
 * They go through the same approvals and mode as everything else. A phrase that is only close to one goes to the model.
 * Grammar after Freefall's instant.py (MIT, see THIRD_PARTY.md), plus everyday Hinglish.
 */
import { parseCombo } from '../automation/keys.ts';

export interface InstantCall { name: string; input: Record<string, any> }
const TASKY = /\b(and|then|in|into|on|onto|to|with|for|from|at|about|after|before|until|so|that|which|if|aur|phir|mein|par)\b|[,;:!?]/i;
const ARTICLE = /^(a|an|the|my|some|this|that|new)\b/i;
const BROWSER = /(chrome|chromium|edge|firefox|brave|opera|vivaldi|arc|safari|zen browser|duckduckgo)/i;
const SHORTCUTS: [RegExp, { mac: string; other: string }, boolean][] = [
  [/^(find|find (on|in) (this |the )?page|(open|show) (the )?find( bar)?)$/, { mac: 'cmd+f', other: 'ctrl+f' }, true],
  [/^((go )?back|(peeche|piche) jao)$/, { mac: 'cmd+[', other: 'alt+left' }, true],
  [/^(go forward|aage jao)$/, { mac: 'cmd+]', other: 'alt+right' }, true],
  [/^((reload|refresh)( (the|this) page)?|refresh karo)$/, { mac: 'cmd+r', other: 'ctrl+r' }, true],
  [/^((open )?(a )?new tab|naya tab( kholo)?)$/, { mac: 'cmd+t', other: 'ctrl+t' }, true],
  [/^((go to |switch to )?(the )?next tab|agla tab)$/, { mac: 'ctrl+tab', other: 'ctrl+tab' }, false],
  [/^((go to |switch to )?(the )?prev(ious)? tab|pichla tab)$/, { mac: 'ctrl+shift+tab', other: 'ctrl+shift+tab' }, false],
  [/^zoom in$/, { mac: 'cmd+=', other: 'ctrl+=' }, false], [/^zoom out$/, { mac: 'cmd+-', other: 'ctrl+-' }, false],
  [/^(undo( (that|it|this))?)$/, { mac: 'cmd+z', other: 'ctrl+z' }, false],
];
const REPEAT_MS = 15_000;
const SITE = /^(https?:\/\/\S+|(?:[a-z0-9-]+\.)+(?:com|in|org|net|io|dev|ai|app|co|edu|gov|shop|me|tv|uk|us|info|xyz)(?:\/\S*)?)$/i;

export class InstantCommands {
  private last?: { call: InstantCall; at: number };
  constructor(private now = () => Date.now()) {}

  match(text: string, o: { platform: string; app: string }): InstantCall | null {
    if (text.length > 220 || text.trim().includes('\n')) return null;
    let s = text.trim().replace(/^((please|zara|hey claude ?dive|claude ?dive|can you|could you)[,\s]+)+/i, '').replace(/[,\s]+(please|plz)[.!]*$/i, '');
    const site = s.match(/^open\s+(\S+?)\.?$/i)?.[1];
    if (site && SITE.test(site)) return { name: 'open_url', input: { url: site } };
    s = s.replace(/[\s.!]+$/, '');
    const low = s.toLowerCase().replace(/\s+/g, ' ');

    const scroll = this.scroll(low);
    if (scroll) { this.last = { call: scroll, at: this.now() }; return scroll; }
    if (this.last && this.now() - this.last.at <= REPEAT_MS) {
      const less = /^(a )?(little|bit|tiny)( bit)? more$|^thoda aur$/.test(low);
      if (less || /^(again|once more|one more time|keep (going|scrolling)|more|another|aur|phir se)$/.test(low)) {
        const { call } = this.last, n = call.input.scroll_amount;
        this.last.at = this.now();
        return { name: 'scroll', input: { ...call.input, scroll_amount: less ? Math.max(1, Math.round(n / 2)) : n } };
      }
    }
    if (!/["'“”]/.test(s)) for (const [re, keys, browserOnly] of SHORTCUTS) if (re.test(low)) {
      return browserOnly && !BROWSER.test(o.app) ? null : { name: 'key', input: { text: o.platform === 'darwin' ? keys.mac : keys.other } };
    }
    const click = low.match(/^(?:(double|right)[ -])?click(?: (?:here|there|it|that|karo))?$/);
    if (click) return { name: click[1] === 'double' ? 'double_click' : click[1] === 'right' ? 'right_click' : 'left_click', input: {} };

    const [, verb = '', rest = ''] = s.match(/^(\S+)\s+(.+)$/) ?? [];
    if (/^press$/i.test(verb)) {
      const combo = rest.replace(/^the /i, '').replace(/ keys?$/i, '').replace(/\s*\+\s*|\s+/g, '+');
      try { if (combo.split('+').length <= 4) { parseCombo(combo, o.platform); return { name: 'key', input: { text: combo } }; } } catch { /* not a key */ }
      return null;
    }
    if (/^type$/i.test(verb)) {
      const quoted = rest.match(/^["'“](.+)["'”]$/)?.[1];
      return quoted ? { name: 'type', input: { text: quoted } } : ARTICLE.test(rest) || TASKY.test(rest) ? null : { name: 'type', input: { text: rest } };
    }
    const name = (/^(open|launch|start)$/i.test(verb) ? rest : low.match(/^(.+) (kholo|khol do|open karo|chalu karo)$/) ? s.replace(/ (kholo|khol do|open karo|chalu karo)$/i, '') : '').replace(/^(the|my)\s+/i, '').replace(/\s+(app|application)$/i, '');
    if (name && name.length <= 60 && name.split(' ').length <= 4 && /^[\p{L}\p{N} .&+-]+$/u.test(name) && !ARTICLE.test(name) && !TASKY.test(name) && !/^(tab|window|it|this|that|up|file|folder|link)$/i.test(name)) return { name: 'open_app', input: { name } };
    return null;
  }

  private scroll(low: string): InstantCall | null {
    const make = (dir: string, n: number) => ({ name: 'scroll', input: { scroll_direction: dir, scroll_amount: n } });
    const m = low.match(/^scroll (up|down)(?: (?:by )?(\d{1,2})(?: (?:times|notches|steps|lines))?| (a (?:little )?bit|a little|a lot|more))?$/);
    if (m) return make(m[1], m[2] ? Math.max(1, Math.min(30, +m[2])) : m[3]?.includes('lot') ? 12 : m[3] && m[3] !== 'more' ? 2 : 5);
    const page = low.match(/^(?:(?:scroll|go) (up|down) (?:by )?(half a|a|one|two|three)(?: full)? (?:page|screen)s?|page (up|down))$/);
    if (page) return make(page[1] ?? page[3], { 'half a': 4, two: 16, three: 24 }[page[2]] ?? 8);
    const hi = low.match(/^(neeche|niche|upar|oopar)( scroll)?( karo| jao)$/) ?? low.match(/^scroll (neeche|niche|upar|oopar)( karo)?$/);
    return hi ? make(/^n/.test(hi[1]) ? 'down' : 'up', 5) : null;
  }
}
