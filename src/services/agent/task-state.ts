import type { Activity, PlanStep } from '../../shared/types/index.ts';
import { LOOKING } from '../../shared/constants/looking.ts';

export interface DoneStep { label: string; app: string; by: 'nodive' | 'user'; at: number; ok: boolean }
/** Where the task is after the user had control. "review" means the screen has not been judged yet, so nothing may act. */
export type Resume = 'none' | 'review' | 'reviewed';
export interface Review { now: string; done: string[]; left: string[]; changed: string }

/** Steps that would do harm or make a mess when done twice, and whose input alone tells they are the same step. */
const ONCE = /^(type|open_app|open_url|write_file|edit_file|create_folder|move_file)$/;
const line = (v: unknown, n = 160) => String(v ?? '').replace(/\s+/g, ' ').trim().slice(0, n);
const list = (v: unknown) => (Array.isArray(v) ? v : []).map(s => line(s)).filter(Boolean).slice(0, 12);
const some = (items: string[], n = 12) => items.length > n ? [`(${items.length - n} earlier)`, ...items.slice(-n)] : items;

/**
 * What is known about the running task, apart from the conversation: the objective, what was done and by whom, what is
 * left, and who has control. The screen is only ever described here with the time it was seen, never as current truth.
 */
export class TaskState {
  objective = '';
  changes: string[] = [];
  steps: DoneStep[] = [];
  /** Asked for by the model but not carried out, because the user took over. */
  pending: string[] = [];
  /** The step being carried out now. */
  current = '';
  plan: PlanStep[] = [];
  /** The last picture the model got: when, and what was in front. */
  screen: { at: number; where: string } | null = null;
  control: 'nodive' | 'user' = 'nodive';
  resume: Resume = 'none';
  takeovers = 0;
  /** Something may have changed on the computer, so the result has to be checked before the task counts as finished. */
  acted = false;
  private cut = '';
  private activity: Activity[] = [];
  private ran = new Set<string>();
  private guarded = new Set<string>();
  constructor(private now = () => Date.now()) {}

  begin(objective: string) {
    Object.assign(this, { objective, changes: [], steps: [], pending: [], current: '', plan: [], screen: null, control: 'nodive', resume: 'none', takeovers: 0, acted: false, cut: '', activity: [] });
    this.ran.clear(); this.guarded.clear();
  }
  saw(where: string) { this.screen = { at: this.now(), where }; }
  started(label: string) { this.current = label; }
  finished(name: string, input: object, label: string, app: string, ok: boolean, interrupted: boolean) {
    this.current = '';
    if (interrupted) { this.cut = label; this.acted ||= !LOOKING.test(name); return; }
    if (LOOKING.test(name)) return;
    this.steps.push({ label, app, by: 'nodive', at: this.now(), ok });
    if (ok) { this.acted = true; if (ONCE.test(name)) this.ran.add(key(name, input)); }
  }
  skipped(label: string) { this.pending.push(label); }

  tookOver() { if (this.control === 'user') return; this.control = 'user'; this.takeovers++; }
  /** The user gave control back. Returns what the model is told; from here on nothing acts until it calls review_screen. */
  handedBack(a?: Activity): string {
    this.control = 'nodive'; this.resume = 'review'; this.acted = true;
    if (a) this.activity.push(a);
    const did = this.steps.filter(s => s.by === 'nodive' && s.ok).map(s => s.label), mine = this.steps.filter(s => s.by === 'user').map(s => s.label);
    return ['(I took over and have now handed control back to you. I may have done some of the steps, half of one, all of them, or something else.',
      `Task: ${line(this.objective, 400)}${this.changes.length ? ` Later I added: ${this.changes.slice(-5).map(c => line(c, 200)).join(' / ')}` : ''}`,
      `Steps you finished before: ${some(did).join('; ') || 'none'}.`,
      ...(mine.length ? [`Steps I did in earlier takeovers: ${some(mine).join('; ')}.`] : []),
      ...(this.cut ? [`Cut off part-way, so check whether it took effect: ${this.cut}.`] : []),
      ...(this.pending.length ? [`Planned but not carried out: ${some(this.pending).join('; ')}.`] : []),
      ...(this.plan.length ? [`Your plan was: ${this.plan.map(p => `${p.title} [${p.status}]`).join('; ')}.`] : []),
      ...(this.screen ? [`Before I took over, ${this.screen.where || 'the screen was last seen'} (${Math.max(1, Math.round((this.now() - this.screen.at) / 1000))} s ago). That is out of date now.`] : []),
      ...this.activity.map(describe),
      'What you see next was captured just now. Judge only by it. First call review_screen: say what is on the screen, which steps I already did, and what is left. Every other action is refused until then. After that, carry on from the first step that is really left, and do not repeat finished ones. Approvals I gave before do not count any more. If I changed the goal or you cannot tell what I want, ask me.)'].join('\n');
  }
  /** NoDive itself was closed in the middle of the task. */
  recovered(done: string[]): string {
    this.resume = 'review'; this.acted = true;
    for (const label of done) this.steps.push({ label, app: '', by: 'nodive', at: 0, ok: true });
    return `(NoDive was closed before this task was finished. Steps recorded as done before that: ${some(done).join('; ') || 'none'}. The computer may have changed since. What you see next was captured just now. First call review_screen: say what is on the screen, which steps are already done and what is left. Every other action is refused until then. Do not repeat finished steps.)`;
  }

  /** The model's judgement of the fresh screen: what the user did is recorded, and the plan is rebuilt from what is left. */
  review(input: Record<string, any>): Review {
    const r = { now: line(input.screen_now, 400), done: list(input.done_by_user), left: list(input.remaining), changed: line(input.goal_change, 300) };
    if (!r.now) throw new Error('Say in screen_now what the new screenshot shows.');
    if (!Array.isArray(input.done_by_user) || !Array.isArray(input.remaining)) throw new Error('Send done_by_user and remaining as lists. An empty list is fine.');
    for (const label of r.done) this.steps.push({ label, app: '', by: 'user', at: this.now(), ok: true });
    const before = this.plan.filter(p => p.status === 'done' && !r.left.includes(p.title)), had = new Set(before.map(p => p.title));
    this.plan = [...before, ...r.done.filter(d => !had.has(d)).map((title): PlanStep => ({ title: title.slice(0, 80), status: 'done', by: 'user' })), ...r.left.map((title, i): PlanStep => ({ title: title.slice(0, 80), status: i ? 'pending' : 'active' }))].slice(-12);
    this.guarded = new Set(this.ran); this.pending = []; this.cut = ''; this.activity = []; this.resume = 'reviewed';
    return r;
  }
  /** True once for a step that was already done before the user took over, so it is not done twice by habit. */
  repeats(name: string, input: object): boolean { return ONCE.test(name) && this.guarded.delete(key(name, input)); }

  /** For the interface, the checks and the history. */
  snapshot() {
    const { objective, changes, current, control, resume, takeovers, screen } = this;
    return { objective, changes: [...changes], completed: this.steps.map(s => ({ ...s })), pending: this.plan.filter(p => p.status === 'pending' || p.status === 'active').map(p => p.title).concat(this.pending), current, control, resume, takeovers, screen: screen && { ...screen } };
  }
}
const key = (name: string, input: object) => `${name} ${JSON.stringify(input)}`;
/** What could be observed while the user had control. Counts and window titles only. */
function describe(a: Activity): string {
  const n = (k: number, what: string) => k ? `${k} ${what}${k === 1 ? '' : 's'}` : '';
  const did = [n(a.clicks, 'click'), n(a.keys, 'key press').replace('presss', 'presses'), a.scrolled ? 'scrolling' : ''].filter(Boolean).join(', ');
  return `While I had control, for ${Math.max(1, Math.round(a.ms / 1000))} s, NoDive noticed: ${did || 'no clicks or keys'}${a.windows.length ? `; windows that came to the front: ${a.windows.map(w => `"${line(w, 60)}"`).join(', then ')}` : ''}${a.changed == null ? '' : a.changed < 0.002 ? '; the screen looks the same as when I took over' : `; about ${Math.max(1, Math.round(a.changed * 100))}% of the screen looks different`}.`;
}
