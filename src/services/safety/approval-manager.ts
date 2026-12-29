import { randomUUID } from 'node:crypto';

/** "start": may this task begin. "access": may it use something for this task. "step": one sensitive action. */
export interface Approval { id: string; kind: 'start' | 'access' | 'step'; reason: string; app: string; plan?: string[] }
/** One pending question at a time. It takes a physical click in one of NoDive's own windows, except that the start of a task may also be answered by voice. */
export class ApprovalManager {
  private pending?: { ask: Approval; done(ok: boolean): void };
  constructor(private notify: (a: Approval | null) => void) {}
  get current() { return this.pending?.ask ?? null; }

  request(reason: string, app: string, signal: AbortSignal, more: Partial<Pick<Approval, 'kind' | 'plan'>> = {}): Promise<boolean> {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      const ask: Approval = { id: randomUUID(), kind: 'step', reason, app, ...more };
      const finish = () => { this.pending = undefined; signal.removeEventListener('abort', cancel); this.notify(null); };
      const cancel = () => { finish(); reject(signal.reason); };
      signal.addEventListener('abort', cancel, { once: true });
      this.pending = { ask, done: ok => { finish(); resolve(ok); } };
      this.notify(ask);
    });
  }
  answer(id: string, ok: boolean) { if (this.pending?.ask.id === id) this.pending.done(ok === true); }
}
