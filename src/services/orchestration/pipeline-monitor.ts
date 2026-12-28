import type { EventBus } from './event-bus.ts';

const KEEP = 60;
const middle = (v: number[]) => v.length ? [...v].sort((a, b) => a - b)[v.length >> 1] : 0;

/** Real delays between events, middle value of the last sixty of each. Nothing is estimated. */
export class PipelineMonitor {
  private marks: Record<string, number> = {};
  private samples: Record<string, number[]> = {};
  constructor(bus: EventBus) {
    const mark = (k: string, at: number) => { this.marks[k] = at; };
    const since = (k: string, name: string, at: number, max = 60_000) => { const from = this.marks[k]; delete this.marks[k]; if (from !== undefined && at - from <= max) this.add(name, at - from); };
    bus.on('audio:started', e => mark('speech', e.at));
    bus.on('audio:partial-transcript', e => since('speech', 'firstWords', e.at));
    bus.on('audio:completed', e => { mark('said', e.at); mark('saidAct', e.at); });
    bus.on('ai:action-planned', e => since('said', 'firstPlan', e.at));
    bus.on('computer:action-started', e => { since('saidAct', 'firstAction', e.at); });
    bus.on('vision:frame-updated', e => this.add('frame', e.data.ms));
    // The next task must not inherit a mark from a request that led to no action.
    for (const n of ['task:completed', 'task:failed', 'task:cancelled'] as const) bus.on(n, () => { this.marks = {}; });
  }
  add(name: string, ms: number) { const v = this.samples[name] ??= []; v.push(ms); if (v.length > KEEP) v.shift(); }
  read(): Record<string, number> { return Object.fromEntries(Object.entries(this.samples).map(([k, v]) => [k, Math.round(middle(v))])); }
}
