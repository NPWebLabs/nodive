import { backsOut, risksAbroad } from './risk-words.ts';

/** What is known about the screen at the moment an action is about to run. */
export interface ActionContext {
  title?: string;
  process?: string;
  /** Text of the control under the pointer. */
  label?: string;
  /** Neither accessibility nor OCR could be consulted, so the control is unknown. */
  unread?: boolean;
  focused?: { label?: string; type?: string; password?: boolean };
  /** Text typed since the last Enter. */
  typed?: string;
  blocked?: boolean;
}
export type Verdict = { kind: 'allow' } | { kind: 'approve'; reason: string } | { kind: 'block'; reason: string };
const allow: Verdict = { kind: 'allow' };
const approve = (reason: string): Verdict => ({ kind: 'approve', reason });

const RISKY = /\b(send|submit|post|publish|tweet|reply all|pay|pay now|buy|purchase|order now|place (your )?order|subscribe|check ?out|donate|transfer|withdraw|confirm|delete|remove|erase|empty|discard|don'?t save|format|reset|uninstall|install|share|invite|accept|agree|authori[sz]e|grant|allow|approve|unsubscribe|deactivate|close account|cancel (subscription|order|booking)|book now|sign out|log ?out|shut ?down|restart|merge|deploy)\b/i;
const CHAT = /whatsapp|slack|teams|discord|telegram|messenger|signal|\bmessages\b|gmail|outlook|\bmail\b|thunderbird|instagram|linkedin|facebook|\/ x\b|twitter|chatgpt|gemini/i;
const TERMINAL = /powershell|cmd\.exe|command prompt|terminal|\bbash\b|\bzsh\b|\bwsl\b|conhost|iterm|konsole|xterm/i;
/** The Run dialog starts programs and commands, in the languages Windows is most used in. */
const RUN = /^(run|ausführen|exécuter|ejecutar|executar|выполнить|चलाएँ|चलाएं|चालवा|运行|執行|ファイル名を指定して実行|실행)$/i;
const FILES = /^(explorer|finder|nautilus|dolphin|thunar)(\.exe)?$|file explorer|recycle bin|\btrash\b/i;
const DIALOG = /\b(delete|remove|confirm|permanently|are you sure|overwrite|replace|send|payment|format)\b/i;

/** Button text is short. A sentence that happens to contain "send" is not a button. */
export function riskyLabel(label = ''): string | null {
  // Hidden characters could split a word, and icon buttons are often named like "send_button".
  const t = label.normalize('NFC').replace(/’/g, "'").replace(/[\u00ad\u200b-\u200f\u2060-\u2064\ufeff]/g, '').replace(/[\s_]+/g, ' ').trim();
  if (!t || t.split(' ').length > 6 || (backsOut(t) && !/don'?t save/i.test(t))) return null;
  return RISKY.test(t) || risksAbroad(t) ? t : null;
}
/** Card-like number: 13-19 digits that pass the Luhn check. */
export function looksLikeCard(text: string) {
  for (const m of text.matchAll(/(?:\d[ -]?){13,19}/g)) {
    const d = m[0].replace(/\D/g, '');
    let sum = 0;
    for (let i = 0; i < d.length; i++) { let n = +d[d.length - 1 - i]; if (i % 2 && (n *= 2) > 9) n -= 9; sum += n; }
    if (d.length >= 13 && sum % 10 === 0 && !/^0+$/.test(d)) return true;
  }
  return false;
}

/** A terminal window, or a terminal inside an editor, which only the focused control gives away. */
const inTerminal = (c: ActionContext) => TERMINAL.test(`${c.title ?? ''} ${c.process ?? ''}`) || TERMINAL.test(c.focused?.label ?? '') || RUN.test(c.title ?? '');

function enterVerdict(c: ActionContext, where: string): Verdict {
  const app = `${c.title ?? ''} ${c.process ?? ''}`;
  if (inTerminal(c)) return approve(`Run this in the terminal: ${c.typed?.trim() || '(command on the current line)'}`);
  if (CHAT.test(app) && c.focused?.type !== 'search') return approve(`Press Enter in "${c.title || c.process}", which may send a message`);
  const l = riskyLabel(c.focused?.label);
  if (l) return approve(`Press "${l}"`);
  if (c.title && c.title.length < 60 && DIALOG.test(c.title)) return approve(`Confirm "${c.title}"`);
  return where === 'modified' ? approve('Press a shortcut that usually sends or submits') : allow;
}

/** Decide whether an action may run, needs the user's approval, or must not run at all. */
export function validate(name: string, input: Record<string, any>, c: ActionContext, mode: 'sensitive' | 'every'): Verdict {
  const v = check(name, input, c);
  const passive = /^(screenshot|zoom|cursor_position|wait|mouse_move|scroll|read_screen|list_windows|annotate|show_diagram|focus_diagram|clear_screen)$/.test(name);
  return v.kind === 'allow' && mode === 'every' && !passive ? approve('You asked to approve every action') : v;
}

function check(name: string, input: Record<string, any>, c: ActionContext): Verdict {
  if (c.blocked) return { kind: 'block', reason: 'That app is on the user\'s blocked list. Do not try to reach it another way; tell the user.' };
  if (/click|left_mouse_(down|up)|left_click_drag/.test(name)) {
    if (c.unread) return approve('Click a control whose name could not be checked');
    const l = riskyLabel(c.label);
    return l ? approve(`Click "${l}"`) : allow;
  }
  if (name === 'type') {
    if (c.focused?.password) return { kind: 'block', reason: 'This is a password field. Ask the user to type it themselves, then continue.' };
    if (looksLikeCard(String(input.text))) return approve('Type what looks like a card number');
    if (/[\r\n]/.test(input.text) && (inTerminal(c) || String(input.text).length < 160)) return enterVerdict({ ...c, typed: (c.typed ?? '') + input.text }, 'plain');
    return allow;
  }
  if (name === 'key' || name === 'hold_key') {
    const k = String(input.text).toLowerCase().replace(/\s/g, '').replace(/return|kp_enter/, 'enter').replace(/\bdel\b/, 'delete').replace(/cmd|command|meta|win\b|windows/, 'super').replace('control', 'ctrl');
    if (inTerminal(c)) {
      if (/(^|\+)enter$|^ctrl\+[mj]$/.test(k)) return enterVerdict(c, 'plain');
      if (/^((ctrl|super)\+(shift\+)?v|shift\+insert)$/.test(k)) return approve('Paste into the terminal, which may run what is pasted');
    }
    if (/^(ctrl|super)\+enter$/.test(k)) return enterVerdict(c, 'modified');
    if (/(^|\+)enter$/.test(k) && !/shift/.test(k)) return enterVerdict(c, 'plain');
    if (k === 'space') { const l = riskyLabel(c.focused?.label); return l && c.focused?.type === 'button' ? approve(`Press "${l}"`) : allow; }
    if (/shift\+delete$/.test(k)) return approve('Permanently delete the selected items');
    if (/^super\+(alt\+)?backspace$/.test(k)) return approve('Move the selected items to the Trash');
    if (/(^|\+)(delete|ctrl\+d)$/.test(k) && (FILES.test(c.process ?? '') || FILES.test(c.title ?? '') || (!c.process && !c.title)) && c.focused?.type !== 'edit') return approve('Delete the selected files');
    if (/^super\+r$/.test(k)) return allow;
    return allow;
  }
  if (name === 'window_control' && input.action === 'close') return allow; // unsaved work raises the app's own dialog, which is checked on click
  return allow;
}
