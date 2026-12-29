import type { Block, Message, ToolResult } from '../../shared/types/index.ts';

const KEEP_IMAGES = 4, PRUNE_AT = 16, IDLE_MS = 45 * 60_000, MAX_CHARS = 400_000;

/** The running conversation. Held in memory only, and gone when the app closes. */
export class SessionMemory {
  messages: Message[] = [];
  private touched = 0;

  /** Merge into the last message when the role repeats, which every provider accepts. */
  append(role: Message['role'], content: Block[]) {
    if (!content.length) return;
    this.touched = Date.now();
    const last = this.messages.at(-1);
    if (last?.role === role) last.content.push(...content); else this.messages.push({ role, content });
  }
  /** Start fresh after a long gap, so an old task does not colour a new one. */
  expire(now = Date.now()) { if (this.messages.length && now - this.touched > IDLE_MS) this.clear(); }
  clear() { this.messages = []; }

  /**
   * The user had control, so every picture so far is out of date. Only the last one stays, marked as such, so that the
   * model can compare it with the new one.
   */
  retire() {
    const slots = this.pictures(), last = slots.pop();
    for (const s of slots) s.list[s.i] = { type: 'text', text: '[older screenshot removed]' };
    if (last) last.list.splice(last.i + 1, 0, { type: 'text', text: '[The picture above is from BEFORE the user took over. It is out of date. Use it only to compare, never to choose where to click.]' });
  }
  private pictures() {
    const slots: { list: Block[]; i: number }[] = [];
    for (const m of this.messages) for (const list of [m.content, ...m.content.filter((b): b is ToolResult => b.type === 'tool_result').map(b => b.content)]) list.forEach((b, i) => { if (b.type === 'image') slots.push({ list, i }); });
    return slots;
  }

  /** Drop old screenshots in batches, which keeps prompt caching effective. With `images` off (a text-only model), drop them all. Returns true if anything went. */
  prune(images = true): boolean {
    const slots = this.pictures();
    let cut = false;
    const extra = !images ? slots : slots.length > PRUNE_AT ? slots.slice(0, -KEEP_IMAGES) : [];
    if (extra.length) { cut = true; for (const s of extra) s.list[s.i] = { type: 'text', text: '[older screenshot removed]' }; }
    const size = (m: Message) => m.content.reduce((n, b) => n + (b.type === 'text' ? b.text.length : b.type === 'tool_result' ? b.content.reduce((k, c) => k + (c.type === 'text' ? c.text.length : 0), 0) : b.type === 'raw' ? JSON.stringify(b.raw).length : 200), 0);
    // Cut whole exchanges from the front, and never leave a tool result without its call.
    while (this.messages.length > 6 && this.messages.reduce((n, m) => n + size(m), 0) > MAX_CHARS) {
      const next = this.messages.findIndex((m, i) => i > 0 && m.role === 'user' && !m.content.some(b => b.type === 'tool_result'));
      if (next < 0) break;
      this.messages.splice(0, next); cut = true;
    }
    return cut;
  }
}
