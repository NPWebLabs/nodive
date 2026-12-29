import type { Block, Message, Provider, TurnRequest, TurnResult } from '../../../shared/types/index.ts';
import type { ClientConfig } from '../claude/claude-client.ts';
import { COMPUTER_FUNCTIONS } from '../claude/computer-use.ts';
import { ApiError, getModels, parseArgs, postStream } from '../streaming.ts';

const part = (b: Block) => b.type === 'image' ? { type: 'image_url', image_url: { url: `data:${b.mime};base64,${b.data}` } } : { type: 'text', text: (b as any).text };
const textOf = (bs: Block[]) => bs.filter(b => b.type === 'text').map(b => (b as any).text).join('\n');

/** Tool results are text-only in this protocol, so their images follow in a user message. */
export function toChatMessages(system: string, messages: Message[], owner: string) {
  const out: any[] = [{ role: 'system', content: system }];
  for (const m of messages) {
    if (m.role === 'assistant') {
      const calls = m.content.filter(b => b.type === 'tool_use').map((b: any) => ({ id: b.id, type: 'function', function: { name: b.name, arguments: JSON.stringify(b.input) }, ...b.extra }));
      const raw = m.content.find(b => b.type === 'raw' && b.owner === owner) as any;
      out.push({ role: 'assistant', content: textOf(m.content) || (calls.length ? null : ''), ...(calls.length && { tool_calls: calls }), ...raw?.raw });
      continue;
    }
    const after: any[] = [];
    for (const b of m.content) {
      if (b.type === 'tool_result') {
        out.push({ role: 'tool', tool_call_id: b.id, content: (b.isError ? 'Error: ' : '') + (textOf(b.content) || 'Done. Screenshot attached below.') });
        after.push(...b.content.filter(c => c.type === 'image').map(part));
      } else after.push(part(b));
    }
    if (after.length) out.push({ role: 'user', content: after.every(p => p.type === 'text') ? after.map(p => p.text).join('\n') : after });
  }
  return out;
}

/** Any server that speaks OpenAI Chat Completions: Gemini, OpenRouter, Groq, Ollama, LM Studio, vLLM and others. */
export class ChatClient implements Provider {
  constructor(private cfg: ClientConfig) {}
  private get headers(): Record<string, string> { return this.cfg.apiKey ? { authorization: `Bearer ${this.cfg.apiKey}` } : {}; }
  private get root() { return this.cfg.baseUrl.replace(/\/+$/, ''); }
  listModels() { return getModels(`${this.root}/models`, this.headers); }

  async turn(req: TurnRequest): Promise<TurnResult> {
    const owner = `chat:${this.root}:${this.cfg.model}`;
    const tools = [...COMPUTER_FUNCTIONS.filter(t => this.cfg.vision || t.name !== 'screenshot'), ...req.tools].map(t => ({ type: 'function', function: { name: t.name, description: t.description, parameters: t.schema } }));
    const optional: Record<string, any> = { stream_options: { include_usage: true }, ...(this.cfg.effort && { reasoning_effort: this.cfg.effort }) };
    let emitted = false;
    const wrapped = { ...req, onBlock: (b: Block) => { emitted = true; req.onBlock(b); } };
    for (;;) {
      try {
        return await this.once({ model: this.cfg.model, messages: toChatMessages(req.system, req.messages, owner), tools, stream: true, ...optional }, wrapped, owner);
      } catch (e) {
        // Servers differ in which optional fields they accept, so drop the one named in the error and retry.
        const bad = !emitted && e instanceof ApiError && (e.status === 400 || e.status === 422)
          && Object.keys(optional).find(k => e.message.includes(k) || (k === 'reasoning_effort' && /reasoning|effort|thinking/i.test(e.message)));
        if (!bad) throw e;
        if (bad === 'reasoning_effort' && optional[bad] === 'minimal') optional[bad] = 'low'; else delete optional[bad]; // not every model goes that low
      }
    }
  }

  private async once(body: any, req: TurnRequest, owner: string): Promise<TurnResult> {
    const usage = { input: 0, output: 0, cached: 0 };
    const calls: any[] = [];
    let text = '', reasoning = '', details: any[] = [], finish = '', flushed = 0;
    const flush = (n: number) => { for (; flushed < n; flushed++) { const c = calls[flushed]; if (c?.name) req.onBlock({ type: 'tool_use', id: c.id, name: c.name, input: parseArgs(c.args), extra: c.extra }); } };
    const flushText = () => {
      if (details.length) req.onBlock({ type: 'raw', owner, raw: { reasoning_details: details } });
      else if (reasoning && /deepseek|moonshot/.test(this.root)) req.onBlock({ type: 'raw', owner, raw: { reasoning_content: reasoning } });
      if (text) req.onBlock({ type: 'text', text });
      text = ''; reasoning = ''; details = [];
    };
    for await (const ev of postStream(`${this.root}/chat/completions`, this.headers, body, req.signal)) {
      if (ev.error) throw new ApiError(ev.error.message ?? 'The model returned an error', Number(ev.error.code) || 500);
      if (ev.usage) { usage.input = ev.usage.prompt_tokens ?? 0; usage.output = ev.usage.completion_tokens ?? 0; usage.cached = ev.usage.prompt_tokens_details?.cached_tokens ?? 0; }
      const ch = ev.choices?.[0];
      if (!ch) continue;
      const d = ch.delta ?? {};
      if (d.content) { text += d.content; req.onText(d.content); }
      if (d.reasoning_content) reasoning += d.reasoning_content;
      if (d.reasoning_details) details.push(...d.reasoning_details);
      for (const tc of d.tool_calls ?? []) {
        let i = tc.index ?? calls.length;
        // Some servers send every parallel call with index 0; a new id means a new call.
        if (calls[i] && tc.id && calls[i].id !== tc.id) i = calls.findIndex(c => c.id === tc.id) >= 0 ? calls.findIndex(c => c.id === tc.id) : calls.length;
        if (!calls[i]) { flushText(); flush(i); calls[i] = { id: tc.id || `call_${Date.now()}_${i}`, name: '', args: '' }; }
        if (tc.function?.name) calls[i].name += tc.function.name;
        if (tc.function?.arguments) calls[i].args += tc.function.arguments;
        if (tc.extra_content) calls[i].extra = { extra_content: tc.extra_content }; // Gemini needs its thought signature back
      }
      if (ch.finish_reason) finish = ch.finish_reason;
    }
    if (!finish && !calls.length && !text) throw new Error('The connection to the model dropped.');
    flushText();
    if (finish !== 'length') flush(calls.length); // a truncated call must not run
    return { stop: finish === 'content_filter' ? 'refusal' : finish === 'length' ? 'length' : calls.length ? 'tools' : 'end', usage };
  }
}
