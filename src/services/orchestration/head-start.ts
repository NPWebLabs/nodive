import { InstantCommands, type InstantCall } from '../agent/instant.ts';

const JOIN = /^(.+?)(?:\s*,\s*(?:and\s+|then\s+)*|\s+(?:and\s+then|and|then|aur|phir)\s+)(\S+)/i;
/** The second half must really begin an instruction, so "open Command and Conquer" is not cut in two. */
const VERB = /^(search|google|go|type|find|look|play|write|create|make|click|check|read|show|open|navigate|start|draft|compose|reply|scroll|tell|download|send|log|sign|add|copy|paste|select|press|search|dhundo|likho|karo|dikhao)$/i;

/** "Open Chrome and search …" gives the first step while the rest is still being said. Only opening an app or page counts: it changes nothing and is easy to close. */
export function firstStep(partial: string): InstantCall | null {
  const m = partial.trim().match(JOIN);
  if (!m || !VERB.test(m[2].replace(/[^\p{L}]/gu, ''))) return null;
  const call = new InstantCommands().match(m[1], { platform: process.platform, app: '' });
  return call && /^open_(app|url)$/.test(call.name) ? call : null;
}

export interface HeadStartDeps { allowed(): boolean; run(c: InstantCall, signal: AbortSignal): Promise<string> }

/** Runs that first step early, once per sentence, and tells the task what is already done. */
export class HeadStart {
  private seen = '';
  private current?: { done: Promise<string>; stop: AbortController };
  constructor(private d: HeadStartDeps) {}
  /** The same step must be heard twice in a row, because early guesses get corrected. */
  hear(partial: string) {
    if (this.current || !this.d.allowed()) return;
    const step = firstStep(partial), key = step ? JSON.stringify(step) : '';
    if (step && key === this.seen) { const stop = new AbortController(); this.current = { stop, done: this.d.run(step, stop.signal).catch(() => '') }; }
    this.seen = key;
  }
  /** The sentence is complete. Returns what was already done, or undefined. */
  take(): Promise<string> | undefined { const c = this.current; this.seen = ''; this.current = undefined; return c?.done; }
  cancel() { this.current?.stop.abort(new Error('stopped')); this.current = undefined; this.seen = ''; }
}
