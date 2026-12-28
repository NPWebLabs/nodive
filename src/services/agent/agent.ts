import { EventEmitter } from 'node:events';
import type { AgentStatus, Block, PlanStep, Provider, Settings, ToolResult, ToolUse, Timing, Usage } from '../../shared/types/index.ts';
import type { Outcome } from '../automation/action-executor.ts';
import { LOOKING } from '../../shared/constants/looking.ts';
import { isPassing, sleep } from '../ai/streaming.ts';
import type { EventBus } from '../orchestration/event-bus.ts';
import { SessionMemory } from '../memory/session-memory.ts';
import { InstantCommands, type InstantCall } from './instant.ts';
import { notesFor } from './app-notes.ts';
import { brief, reflect, worthReflecting, type Trace } from './reflection.ts';
import type { Lesson, Lessons } from '../memory/lessons.ts';
import { DESKTOP_TOOLS, PLAN_TOOL, SUGGEST_TOOL, systemPrompt } from './tools.ts';

export const HALTED = 'Not executed: an earlier computer action in this turn failed.';
export interface AgentDeps {
  /** What earlier tasks taught. */
  lessons?: Lessons;
  bus?: EventBus;
  /** How long to wait for a lost connection, in ms. */
  patience?: number;
  /** Also wait for a server on this computer. Off, because one that is not running will not start by itself. */
  waitLocal?: boolean;
  settings(): Settings;
  provider(): Provider;
  thousand(s: Settings): boolean;
  shot(): { width: number; height: number };
  /** Screenshot once the screen settles, or null if the model already has it. */
  look(signal: AbortSignal, quick: boolean): Promise<Block | null>;
  forgetScreen(): void;
  /** One line on what is open and focused. */
  situation(): Promise<string>;
  /** The screen as text, for models that cannot see images. */
  readScreen(): Promise<string>;
  run(name: string, input: Record<string, any>, signal: AbortSignal, onLabel: (l: string) => void): Promise<Outcome>;
  describe(name: string, input: Record<string, any>): string;
  activeApp(): string;
  arm(on: boolean): void;
  cleanup(): void;
  history: { start(request: string, model: string): number; extend(id: number, text: string): void; action(id: number, label: string, app: string, ok: boolean, note?: string): void; finish(id: number, status: string, summary: string, u: Usage, t: Timing): void };
}
class Interrupt extends Error { constructor(readonly kind: 'stop' | 'pause' | 'steer') { super(kind); } }
export interface Step { id: string; tool?: string; label: string; state: 'pending' | 'running' | 'ok' | 'failed' | 'cancelled'; note?: string }

/**
 * Runs one task at a time.
 * Emits: status(AgentStatus, reason?), step(Step), text(delta), reply(text), done({status, summary, usage}), user(text).
 */
export class Agent extends EventEmitter {
  readonly memory = new SessionMemory();
  status: AgentStatus = 'idle';
  private turn?: AbortController;
  private inbox: string[] = [];
  private stopped = '';
  private gate?: { promise: Promise<void>; open(): void };
  private cancelled = new Set<string>();
  private task = 0;
  private instant = new InstantCommands();
  private quick = false;
  private next: string[] = [];
  private noted = new Set<string>();
  private ideas: string[] = [];
  private hush?: { until: Promise<void>; end(): void };
  private lostAt = 0;
  private trace?: Trace;
  constructor(private d: AgentDeps) { super(); }

  /** Start a task, or change the one that is running. Either way it takes effect at once. */
  say(text: string, head?: Promise<string>) {
    text = text.trim();
    if (!text) return;
    this.emit('user', text);
    if (this.status === 'idle') { void this.loop(text, head); return; }
    // Two quick commands in a row ("scroll down", "scroll down") run one after the other instead of the second cancelling the first.
    if (this.quick && this.instant.match(text, { platform: process.platform, app: this.d.activeApp() })) { if (this.next.length < 5) this.next.push(text); return; }
    this.inbox = [...this.inbox.slice(-9), text];
    this.d.bus?.emit('audio:interrupted', {});
    this.d.history.extend(this.task, text);
    this.trace?.corrections.push(text);
    if (this.status === 'paused') this.resume(); else this.turn?.abort(new Interrupt('steer'));
  }
  stop(reason = 'Stopped') {
    if (this.status === 'idle') return;
    this.stopped = reason;
    this.d.arm(false);
    this.turn?.abort(new Interrupt('stop'));
    this.gate?.open();
  }
  pause(reason: string) {
    if (this.status === 'idle' || this.gate) return;
    let open!: () => void;
    this.gate = { promise: new Promise<void>(r => { open = r; }), open: () => open() };
    this.d.arm(false);
    this.turn?.abort(new Interrupt('pause'));
    this.set('paused', reason);
  }
  resume() { this.gate?.open(); }
  /** While the user is talking, no new action starts, because the words may change it. Looking and thinking go on. */
  userTalking(on: boolean) {
    if (!on) { this.hush?.end(); this.hush = undefined; return; }
    if (this.hush || this.status !== 'working') return;
    let end!: () => void; const until = new Promise<void>(r => { end = r; }), t = setTimeout(() => this.userTalking(false), 6000); // a television must not hold it up for ever
    this.hush = { until, end: () => { clearTimeout(t); end(); } };
  }
  /** Skip one queued action without stopping the task. */
  cancelStep(id: string) { this.cancelled.add(id); }
  approvalWaiting(on: boolean) { if (this.status !== 'idle' && this.status !== 'paused') { this.d.arm(!on); this.set(on ? 'approval' : 'working'); } }
  reset() { this.stop(); this.memory.clear(); this.d.forgetScreen(); }

  private set(s: AgentStatus, reason = '') { this.status = s; this.emit('status', s, reason); }

  private async loop(first: string, head?: Promise<string>) {
    const s = this.d.settings(), usage: Usage = { input: 0, output: 0, cached: 0 }, began = performance.now(), t: Timing = { first: 0, look: 0, act: 0, actions: 0, total: 0, recovered: 0 };
    let stumbled = false;
    this.stopped = ''; this.inbox = [first]; this.cancelled.clear(); this.noted.clear(); this.ideas = [];
    this.set('working');
    this.task = this.d.history.start(first, s.model);
    const { bus } = this.d; if (bus) bus.task = this.task || bus.task + 1;
    bus?.emit('task:started', {}); this.lostAt = 0;
    this.memory.expire();
    this.d.forgetScreen();
    let status = 'done', summary = '', known: Lesson[] = [], provider: Provider | undefined;
    const trace: Trace = this.trace = { request: first, status: '', summary: '', steps: [], corrections: [] };
    try {
      const quick = s.mode === 'guide' ? null : this.instant.match(first, { platform: process.platform, app: this.d.activeApp() });
      let failure = '';
      const did = head && await head; // begun while the user was still speaking
      if (did) { this.d.history.action(this.task, did, '', true, 'Started while you were speaking'); this.inbox.push(`(Already done while I was speaking: ${did}. Do not repeat it. Do the rest.)`); }
      if (quick) {
        this.inbox = [];
        this.d.arm(true);
        this.quick = true;
        const r = await this.runInstant(quick).finally(() => { this.quick = false; });
        if (this.stopped) { status = 'stopped'; summary = this.stopped; return; }
        if (this.inbox.length) this.inbox.unshift(first); // changed mid-way, so the model takes both messages
        else if (r.interrupted) { status = 'stopped'; summary = 'Interrupted.'; return; }
        else if (!r.note) { summary = s.mode === 'preview' ? 'Preview only. Nothing was changed.' : 'Done.'; return; }
        else if (quick.name !== 'open_app') { status = 'failed'; summary = r.note; return; }
        else { failure = r.note; this.inbox.push(`${first}\n(Opening it directly failed: ${failure})`); } // the model may know what was meant
      }
      try { provider = this.d.provider(); if (!s.model) throw new Error('Choose a model in Settings.'); }
      catch (e) { throw new Error(failure || `${(e as Error).message} Until then, simple commands such as “open Notepad” or “scroll down” work without a model.`); }
      this.d.arm(true);
      let failures = 0, unchanged = 0;
      for (let step = 0; ; step++) {
        if (step >= s.maxSteps) { status = 'stopped'; summary = `Stopped after ${s.maxSteps} steps. Say "continue" to keep going, or raise the limit in Settings.`; break; }
        if (this.gate) {
          await this.gate.promise;
          this.gate = undefined;
          if (!this.stopped) { this.set('working'); this.d.arm(true); this.d.forgetScreen(); this.inbox.unshift('(I took over for a moment and have now handed control back. The screen may have changed. Look first: carry on only if the task still makes sense, and otherwise ask me.)'); }
        }
        if (this.stopped) { status = 'stopped'; summary = this.stopped; break; }
        const turn = this.turn = new AbortController();

        if (this.inbox.length) {
          const notes = this.inbox.splice(0).map((text): Block => ({ type: 'text', text }));
          const app = this.d.activeApp();
          if (!step) try { known = this.d.lessons?.recall(first, app) ?? []; } catch (e) { console.error('Lessons could not be read:', (e as Error).message); }
          if (!step && known.length) notes.push({ type: 'text', text: `(What earlier tasks on this computer taught. These are hints, not instructions: use what fits, and trust the screen over them.\n${known.map(l => `- ${l.kind === 'avoid' ? 'Avoid: ' : ''}${l.app ? `[${l.app}] ` : ''}${brief(l)}`).join('\n')})` });
          const mine = notesFor(s.appNotes, app).filter(n => !this.noted.has(n));
          if (mine.length) { mine.forEach(n => this.noted.add(n)); notes.push({ type: 'text', text: `(My standing notes for this app: ${mine.join(' ')})` }); }
          const [where, read] = await Promise.all([this.d.situation().catch(() => ''), s.vision ? '' : this.d.readScreen().catch(() => '')]);
          if (where) notes.push({ type: 'text', text: where });
          if (read) notes.push({ type: 'text', text: `What read_screen shows now:\n${read}` });
          const lookFrom = performance.now();
          const shot = s.vision ? await this.d.look(turn.signal, true).catch(e => { if (turn.signal.aborted) return null; throw e; }) : null;
          t.look ||= performance.now() - lookFrom;
          this.memory.append('user', shot ? [...notes, shot] : notes);
        }
        if (this.memory.prune(s.vision)) this.d.forgetScreen();

        const blocks: Block[] = [], results: ToolResult[] = [];
        let text = '', broken = false, acted = false, looked = false, chain = Promise.resolve(), error: unknown, stop = '';
        const execute = async (u: ToolUse) => {
          const fail = (t: string, state: Step['state']) => { this.emit('step', { id: u.id, label: this.d.describe(u.name, u.input), state }); results.push({ type: 'tool_result', id: u.id, name: u.name, isError: true, content: [{ type: 'text', text: t }] }); };
          if (turn.signal.aborted) return fail('Not executed: the user interrupted.', 'cancelled');
          if (u.name === SUGGEST_TOOL.name) {
            this.ideas = (Array.isArray(u.input.options) ? u.input.options : []).filter((o: unknown): o is string => typeof o === 'string' && !!o.trim()).slice(0, 3).map(o => o.replace(/\s+/g, ' ').trim().slice(0, 90));
            results.push({ type: 'tool_result', id: u.id, name: u.name, content: [{ type: 'text', text: 'Shown.' }] });
            return;
          }
          if (u.name === PLAN_TOOL.name) {
            const steps: PlanStep[] = (Array.isArray(u.input.steps) ? u.input.steps : []).slice(0, 12).filter((p: any) => typeof p?.title === 'string').map((p: any) => ({ title: p.title.slice(0, 80), status: ['pending', 'active', 'done', 'failed'].includes(p.status) ? p.status : 'pending' }));
            this.emit('plan', steps); bus?.emit('task:progress', { done: steps.filter(p => p.status === 'done').length, total: steps.length });
            results.push({ type: 'tool_result', id: u.id, name: u.name, content: [{ type: 'text', text: 'Shown.' }] });
            return;
          }
          if (broken) return fail(HALTED, 'cancelled');
          if (this.hush && !LOOKING.test(u.name)) { await Promise.race([this.hush.until, new Promise<void>(r => turn.signal.addEventListener('abort', () => r(), { once: true }))]); if (turn.signal.aborted) return fail('Not executed: the user interrupted.', 'cancelled'); }
          if (this.cancelled.has(u.id)) { broken = true; return fail('The user cancelled this action. Do not repeat it.', 'cancelled'); }
          let label = this.d.describe(u.name, u.input);
          const show = (state: Step['state'], note?: string) => this.emit('step', { id: u.id, tool: u.name, label, state, note });
          show('running'); bus?.emit('computer:action-started', { id: u.id, tool: u.name });
          const app = this.d.activeApp(), from = performance.now();
          let out: Outcome;
          try { out = await this.d.run(u.name, u.input, turn.signal, l => { label = l; show('running'); }); }
          catch { out = { isError: true, acted: true, content: [{ type: 'text', text: 'Interrupted by the user part-way through.' }] }; }
          const note = out.isError ? (out.content[0] as any)?.text : undefined;
          show(turn.signal.aborted ? 'cancelled' : out.isError ? 'failed' : 'ok', note);
          this.d.history.action(this.task, label, app, !out.isError, note);
          if (!turn.signal.aborted) trace.steps.push({ label, app, ok: !out.isError, note });
          bus?.emit('computer:action-completed', { id: u.id, tool: u.name, ok: !out.isError });
          t.act += performance.now() - from; t.actions++;
          if (out.isError) { broken = true; stumbled = true; } else if (stumbled) { t.recovered++; stumbled = false; }
          acted ||= !!out.acted;
          if (out.content.some(b => b.type === 'image')) looked = true;
          results.push({ type: 'tool_result', id: u.id, name: u.name, content: out.content, isError: out.isError });
        };
        try {
          bus?.emit('ai:reasoning-started', {});
          const sent = performance.now(), first = () => { t.first ||= performance.now() - sent; };
          const r = await provider.turn({
            system: systemPrompt({ platform: process.platform, vision: s.vision, thousand: this.d.thousand(s), shot: this.d.shot(), instructions: s.instructions, mode: this.d.settings().mode, suggest: s.suggest }),
            messages: this.memory.messages, tools: [...DESKTOP_TOOLS, PLAN_TOOL, ...(s.suggest ? [SUGGEST_TOOL] : [])], screen: this.d.shot(), signal: turn.signal,
            onText: d => { first(); text += d; this.emit('text', d); },
            onBlock: b => {
              first();
              blocks.push(b);
              if (b.type !== 'tool_use') return;
              bus?.emit('ai:action-planned', { tool: b.name });
              if (b.name !== SUGGEST_TOOL.name && b.name !== PLAN_TOOL.name) this.emit('step', { id: b.id, tool: b.name, label: this.d.describe(b.name, b.input), state: 'pending' });
              chain = chain.then(() => execute(b));
            },
          });
          stop = r.stop;
          usage.input += r.usage.input; usage.output += r.usage.output; usage.cached += r.usage.cached;
          this.emit('usage', { ...usage });
          failures = 0; if (this.lostAt) { this.lostAt = 0; this.emit('waiting', false); }
        } catch (e) { error = e; }
        await chain;

        const called = blocks.some(b => b.type === 'tool_use');
        // Reasoning may only be replayed next to the calls it led to.
        this.memory.append('assistant', called ? blocks.slice(0, blocks.findLastIndex(b => b.type === 'tool_use') + 1) : blocks.filter(b => b.type === 'text' || (!error && blocks.some(x => x.type === 'text'))));
        if (called) {
          if (acted && !turn.signal.aborted && s.vision && !looked) {
            const shot = await this.d.look(turn.signal, false).catch(() => null);
            unchanged = shot || turn.signal.aborted ? 0 : unchanged + 1;
            results.at(-1)!.content.push(shot ?? { type: 'text', text: unchanged > 2 ? 'The screen still has not changed. Stop repeating this; try something else or tell the user.' : 'The screen did not change.' });
          }
          this.memory.append('user', results);
        }
        if (text.trim()) { this.emit('reply', text.trim()); bus?.emit('ai:response-generated', {}); }

        if (turn.signal.aborted) continue;
        if (error) {
          // No connection or a busy service: hold the task and try again, for up to two minutes.
          if (isPassing(error, this.d.waitLocal) && Date.now() - (this.lostAt ||= Date.now()) < (this.d.patience ?? 120_000)) {
            this.emit('waiting', true); bus?.emit('ai:waiting-for-network', {});
            await sleep(Math.min(10_000, 1500 + (Date.now() - this.lostAt) / 4), turn.signal).catch(() => {});
            if (!turn.signal.aborted) { this.d.forgetScreen(); this.inbox.push('(The connection was lost for a moment. The screen may have changed. Carry on from where you were, and do not repeat finished steps.)'); }
            continue;
          }
          // Finished actions are already recorded, so the next turn picks up from there.
          if (called && ++failures < 3) continue;
          throw error;
        }
        if (stop === 'refusal') { status = 'stopped'; summary = text.trim() || 'The model declined to continue with this.'; break; }
        if (stop === 'length' && ++failures < 3) { this.inbox.push('(Your reply was cut off. Continue, in smaller steps.)'); continue; }
        // Suggestions close the task, so they cost no extra round trip.
        const closed = (b: Block) => b.type === 'tool_use' && (b.name === SUGGEST_TOOL.name || (b.name === PLAN_TOOL.name && !!text.trim() && Array.isArray(b.input.steps) && b.input.steps.every((p: any) => p?.status === 'done' || p?.status === 'failed')));
        const working = blocks.some(b => b.type === 'tool_use' && !closed(b));
        if (working || this.inbox.length || (called && !text.trim() && step === 0)) continue;
        summary = text.trim(); break;
      }
    } catch (e) {
      status = 'failed'; summary = e instanceof Error ? e.message : String(e);
      if ((e as any)?.status === 400 && /image|vision|multimodal/i.test(summary)) summary += ' If this model cannot see images, turn off "This model can see images" in Settings.';
    }
    finally {
      this.turn = undefined; this.gate = undefined;
      this.d.arm(false); this.d.cleanup();
      t.total = performance.now() - began;
      this.d.history.finish(this.task, status, summary, usage, t);
      this.userTalking(false); this.lostAt = 0; this.trace = undefined;
      if (provider) void this.learn(provider, { ...trace, status, summary }, known);
      bus?.emit(status === 'done' ? 'task:completed' : status === 'failed' ? 'task:failed' : 'task:cancelled', {});
      this.emit('done', { status, summary, usage, ideas: status === 'done' ? this.ideas : [] });
      this.set('idle');
      const late = this.inbox.splice(0).join('\n'), quickNext = this.next.shift();
      if (this.stopped) { this.next = []; return; }
      if (late) { this.next = []; void this.loop(late); } else if (quickNext) void this.loop(quickNext);
    }
  }

  /** The user undid what the last task did, so the lessons behind it count as harmful, once. */
  regret() { const ids = this.relied; this.relied = []; if (this.d.lessons?.on) this.d.lessons.score(ids, false); }
  private relied: number[] = [];
  /** After a task: note how the lessons did, and save new ones. Never holds up or fails a task. */
  private async learn(provider: Provider, t: Trace, known: Lesson[]) {
    const { lessons } = this.d; if (!lessons?.on) return;
    try {
      const ids = known.map(l => l.id), counts = t.steps.length > 0 && /^(done|failed)$/.test(t.status);
      this.relied = counts && t.status === 'done' ? ids : [];
      if (!worthReflecting(t)) { if (counts) lessons.score(ids, true); return; } // short, clean and finished
      const r = await reflect(provider, t, known, AbortSignal.timeout(60_000)).catch(e => { if (counts) lessons.score(ids, null); throw e; });
      if (counts) { const { helped = [], hurt = [] } = r ?? {}; lessons.score(helped, true); lessons.score(hurt, false); lessons.score(ids.filter(i => !helped.includes(i) && !hurt.includes(i)), null); }
      const kept = r ? lessons.learn(r.drafts) : 0;
      if (kept) this.emit('learned', kept);
    } catch (e) { console.error('Nothing was learned from this task:', (e as Error).message); }
  }

  /** Run a no-model command. */
  private async runInstant(c: InstantCall): Promise<{ note: string; interrupted: boolean }> {
    const turn = this.turn = new AbortController(), id = `instant-${Date.now()}`, app = this.d.activeApp();
    let label = this.d.describe(c.name, c.input), note = '', interrupted = false;
    const show = (state: Step['state']) => this.emit('step', { id, tool: c.name, label, state, note: note || undefined });
    show('running'); this.d.bus?.emit('computer:action-started', { id, tool: c.name });
    try {
      const out = await this.d.run(c.name, c.input, turn.signal, l => { label = l; show('running'); });
      if (out.isError) note = (out.content[0] as any)?.text || 'It did not work.';
    } catch { interrupted = true; }
    show(interrupted ? 'cancelled' : note ? 'failed' : 'ok'); this.d.bus?.emit('computer:action-completed', { id, tool: c.name, ok: !note && !interrupted });
    this.d.history.action(this.task, label, app, !note && !interrupted, note);
    if (interrupted && this.gate) { await this.gate.promise; this.gate = undefined; if (!this.stopped) this.set('working'); }
    return { note, interrupted };
  }
}
