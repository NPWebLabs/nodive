const NAMES: Record<string, string> = {
  return: 'enter', enter: 'enter', kp_enter: 'enter', esc: 'escape', escape: 'escape', tab: 'tab', space: 'space', backspace: 'backspace', delete: 'delete', del: 'delete',
  insert: 'insert', home: 'home', end: 'end', page_up: 'pageup', pageup: 'pageup', prior: 'pageup', page_down: 'pagedown', pagedown: 'pagedown', next: 'pagedown',
  up: 'up', down: 'down', left: 'left', right: 'right', arrowup: 'up', arrowdown: 'down', arrowleft: 'left', arrowright: 'right',
  caps_lock: 'caps_lock', capslock: 'caps_lock', print: 'printscreen', printscreen: 'printscreen', menu: 'menu',
  plus: '+', minus: '-', equal: '=', comma: ',', period: '.', slash: '/', backslash: '\\', semicolon: ';', apostrophe: "'", grave: '`', bracketleft: '[', bracketright: ']',
  volumeup: 'audio_vol_up', volumedown: 'audio_vol_down', mute: 'audio_mute',
};
const MODS: Record<string, string> = { ctrl: 'control', control: 'control', shift: 'shift', alt: 'alt', option: 'alt', super: 'META', meta: 'META', cmd: 'META', command: 'META', win: 'META', windows: 'META' };

/** Turn "ctrl+shift+T" or "Return" into names the native library knows. */
export function parseCombo(text: string, platform: string): { key: string; mods: string[] } {
  const meta = platform === 'darwin' ? 'cmd' : platform === 'win32' ? 'win' : 'meta';
  const parts = text.trim() === '+' ? ['+'] : text.trim().replace(/\+\+$/, '+plus').split(/\s*\+\s*/).filter(Boolean);
  if (!parts.length) throw new Error('No key given.');
  const last = parts.pop()!, lower = last.toLowerCase();
  const mods = parts.map(p => { const m = MODS[p.toLowerCase()]; if (!m) throw new Error(`Unknown modifier "${p}". Use ctrl, shift, alt or super.`); return m === 'META' ? meta : m; });
  if (MODS[lower]) return { key: MODS[lower] === 'META' ? meta : MODS[lower], mods };
  if (NAMES[lower]) return { key: NAMES[lower], mods };
  if (/^f([1-9]|1\d|2[0-4])$/.test(lower)) return { key: lower, mods };
  if ([...last].length === 1) return { key: mods.length ? lower : last, mods };
  throw new Error(`Unknown key "${last}".`);
}
