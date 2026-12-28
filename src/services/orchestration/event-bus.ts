/** Everything that happens in the app, in one order, so the engines need not know each other. */
export interface EventMap {
  'audio:started': object; 'audio:partial-transcript': { words: number }; 'audio:completed': { words: number }; 'audio:interrupted': object;
  'vision:frame-updated': { ms: number }; 'vision:screen-changed': { share: number; window: string };
  'ai:reasoning-started': object; 'ai:action-planned': { tool: string }; 'ai:response-generated': object; 'ai:waiting-for-network': object;
  'task:started': object; 'task:progress': { done: number; total: number }; 'task:completed': object; 'task:failed': object; 'task:cancelled': object;
  'computer:action-started': { id: string; tool: string }; 'computer:action-completed': { id: string; tool: string; ok: boolean };
  'safety:confirmation-required': object; 'safety:confirmation-answered': object; 'safety:user-took-over': object;
}
export type EventName = keyof EventMap;
export interface BusEvent<K extends EventName = EventName> { name: K; at: number; task: number; data: EventMap[K] }

/** Listeners run in order and cannot break each other. Holds the last few hundred events and no spoken words, typed text or images. */
export class EventBus {
  private listeners = new Map<string, Set<(e: any) => void>>();
  private ring: BusEvent[] = [];
  /** The running task, stamped on every event. */
  task = 0;
  constructor(private limit = 300, private now = () => performance.now()) {}
  on<K extends EventName>(name: K | '*', fn: (e: BusEvent<K>) => void): () => void {
    const set = this.listeners.get(name) ?? new Set(); this.listeners.set(name, set.add(fn)); return () => { set.delete(fn); };
  }
  emit<K extends EventName>(name: K, data: EventMap[K]) {
    const e: BusEvent<K> = { name, at: this.now(), task: this.task, data };
    this.ring.push(e as BusEvent); if (this.ring.length > this.limit) this.ring.shift();
    for (const key of [name, '*']) for (const fn of this.listeners.get(key) ?? []) try { fn(e); } catch (err) { console.error(`Listener for ${name} failed:`, err); }
  }
  recent() { return [...this.ring]; }
}
