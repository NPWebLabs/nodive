import type { Settings } from '../../shared/types/index.ts';
import { LOOKING } from '../../shared/constants/looking.ts';
import type { Approval } from './approval-manager.ts';

/** What the user decides about in NoDive Control. The setting of the same name holds "allow", "ask" or "off". */
export const ACCESS = {
  mayPointer: { label: 'Mouse and keyboard', does: 'click, type and scroll' },
  mayApps: { label: 'Apps and windows', does: 'open apps and switch windows' },
  mayWeb: { label: 'Web pages', does: 'open and read web pages' },
  mayRead: { label: 'Read files', does: 'look through and read your files' },
  mayFiles: { label: 'Change files', does: 'create, edit, move and delete files' },
} as const;
export type Access = keyof typeof ACCESS;

/** Which permission a tool needs, or null when it only looks at the screen or talks to the user. A tool nobody listed counts as mouse and keyboard, so a new one is never free by accident. */
export function accessFor(name: string): Access | null {
  if (/^(open_app|focus_window|window_control)$/.test(name)) return 'mayApps';
  if (/^(open_url|read_web_page)$/.test(name)) return 'mayWeb';
  if (/^(list_folder|find_files|read_file)$/.test(name)) return 'mayRead';
  if (/^(write_file|edit_file|create_folder|move_file|delete_file)$/.test(name)) return 'mayFiles';
  return LOOKING.test(name) || name === 'request_approval' ? null : 'mayPointer';
}

export interface AccessDeps {
  settings(): Settings;
  /** What the task is, for the question. */
  task(): { objective: string; plan: string[] };
  ask(a: Pick<Approval, 'kind' | 'reason' | 'plan'>, signal: AbortSignal): Promise<boolean>;
  /** The user said no to the task as a whole. */
  declined(): void;
}
/**
 * The user's own limits, checked before every action. They come on top of the approval for sensitive steps and never
 * replace it: a started task still has to ask before it sends or deletes something.
 */
export class AccessControl {
  private started = false;
  private granted = new Set<Access>();
  private refused = new Set<Access>();
  constructor(private d: AccessDeps) {}
  /** A new task starts with nothing granted. */
  begin() { this.started = false; this.granted.clear(); this.refused.clear(); }
  /** The user took over. The task may go on when they press Resume, but what was granted for it is asked again. */
  renew() { this.granted.clear(); }

  /** Null when the action may go on, otherwise why not. `asked` tells whether the user was interrupted for it. */
  async check(name: string, label: string, signal: AbortSignal): Promise<{ refusal: string | null; asked: boolean }> {
    const need = accessFor(name), s = this.d.settings(), hands = s.mode === 'drive' || s.mode === 'background';
    let asked = false;
    if (!need) return { refusal: null, asked };
    const { does } = ACCESS[need], off = () => `Not done: the user does not let you ${does}. Do not look for another way to do the same. Tell the user what you would need it for.`;
    if (s[need] === 'off' || this.refused.has(need)) return { refusal: off(), asked };
    if (hands && s.askStart && !this.started && !LOOKING.test(name)) {
      asked = true;
      const { objective, plan } = this.d.task();
      if (!await this.d.ask({ kind: 'start', reason: objective || label, plan: plan.length ? plan : [label] }, signal)) { this.d.declined(); return { refusal: 'The user did not let this task start.', asked }; }
      this.started = true;
    }
    if (this.d.settings()[need] === 'off') return { refusal: off(), asked }; // changed while the question was open
    if (this.d.settings()[need] === 'ask' && !this.granted.has(need) && (hands || LOOKING.test(name))) {
      asked = true;
      if (!await this.d.ask({ kind: 'access', reason: `Let it ${does} for this task? First: ${label}` }, signal)) { this.refused.add(need); return { refusal: off(), asked }; }
      this.granted.add(need);
    }
    return { refusal: null, asked };
  }
}

/** A whole phrase that means yes or no. Anything longer is a new instruction, not an answer. */
export function spokenAnswer(text: string): 'yes' | 'no' | null {
  const t = text.toLowerCase().replace(/[^\p{L}\p{M} ]/gu, ' ').replace(/\s+/g, ' ').trim().replace(/^(hey |ok(ay)? )?(no ?dive|know dive) /, '');
  if (/^((yes|yeah|yep|sure|ok|okay|alright)( (please|start|go|go ahead|do it|approve|approved|you may|you can|begin))*|(please )?(start|begin|go ahead|do it|approve|approved|start (it|now|the task|working)|go)( please| now)?|haan?( ji| shuru karo)?|shuru kar(o|iye)|chalu kar(o|a)|हाँ|हां|शुरू करो|हो|सुरू करा)$/.test(t)) return 'yes';
  if (/^((no|nope)( (thanks|thank you|do not|dont|don t|not now))*|not now|do not start|don t( start| do it)?|decline|nahi+n?|mat karo|नहीं|नको|नाही)$/.test(t)) return 'no';
  return null;
}
