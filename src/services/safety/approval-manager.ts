import { randomUUID } from 'node:crypto';

export interface Approval { id: string; reason: string; app: string }
/** One pending question at a time. Only a physical click in NoDive's own window can answer it. */
export class ApprovalManager {
  private pending?: { ask: Approval; done(ok: boolean): void };
  constructor(private notify: (a: Approval | null) => void) {}
  get current() { return this.pending?.ask ?? null; }

  request(reason: string, app: string, signal: AbortSignal): Promise<boolean> {
    signal.throwIfAborted();
    return new Promise((resolve, reject) => {
      const ask = { id: randomUUID(), reason, app };
      const finish = () => { this.pending = undefined; signal.removeEventListener('abort', cancel); this.notify(null); };
      const cancel = () => { finish(); reject(signal.reason); };
      signal.addEventListener('abort', cancel, { once: true });
      this.pending = { ask, done: ok => { finish(); resolve(ok); } };
      this.notify(ask);
    });
  }
  answer(id: string, ok: boolean) { if (this.pending?.ask.id === id) this.pending.done(ok === true); }
}
