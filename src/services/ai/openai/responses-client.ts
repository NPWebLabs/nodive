import type { Block, Message, Provider, TurnRequest, TurnResult } from '../../../shared/types/index.ts';
import type { ClientConfig } from '../claude/claude-client.ts';
import { COMPUTER_FUNCTIONS } from '../claude/computer-use.ts';
import { ApiError, getModels, parseArgs, postStream } from '../streaming.ts';

const part = (b: Block) => b.type === 'image' ? { type: 'input_image', image_url: `data:${b.mime};base64,${b.data}`, detail: 'high' } : { type: 'input_text', text: (b as any).text };

export function toResponsesInput(messages: Message[], owner: string) {
  const out: any[] = [];
  for (const m of messages) for (const b of m.content) {
    if (b.type === 'raw') { if (b.owner === owner) out.push(b.raw); }
    else if (b.type === 'tool_use') out.push({ type: 'function_call', call_id: b.id, name: b.name, arguments: JSON.stringify(b.input) });
    else if (b.type === 'tool_result') out.push({ type: 'function_call_output', call_id: b.id, output: b.content.map(part) });
    else if (m.role === 'assistant') out.push({ role: 'assistant', content: [{ type: 'output_text', text: (b as any).text }] });
    else out.push({ role: 'user', content: [part(b)] });
  }
  return out;
}

/** OpenAI's Responses API. Its newest models accept tools only here. */
export class ResponsesClient implements Provider {
  constructor(private cfg: ClientConfig) {}
  private get headers() { return { authorization: `Bearer ${this.cfg.apiKey}` }; }
  private get root() { return this.cfg.baseUrl.replace(/\/+$/, ''); }
  listModels() { return getModels(`${this.root}/models`, this.headers); }

  async turn(req: TurnRequest): Promise<TurnResult> {
    const owner = `openai:${this.cfg.model}`;
    const make = (reasoning: boolean) => ({
      model: this.cfg.model, instructions: req.system, input: toResponsesInput(req.messages, owner), stream: true, store: false,
      tools: [...COMPUTER_FUNCTIONS, ...req.tools].map(t => ({ type: 'function', name: t.name, description: t.description, parameters: t.schema, strict: false })),
      ...(reasoning && { include: ['reasoning.encrypted_content'], ...(this.cfg.effort && { reasoning: { effort: this.cfg.effort === 'minimal' ? 'low' : this.cfg.effort } }) }),
    });
    let emitted = false;
    const wrapped = { ...req, onBlock: (b: Block) => { emitted = true; req.onBlock(b); } };
    try { return await this.once(make(true), wrapped, owner); } catch (e) {
      if (emitted || !(e instanceof ApiError) || e.status !== 400 || !/reasoning|effort|encrypted/i.test(e.message)) throw e;
      return this.once(make(false), wrapped, owner);
    }
  }

  private async once(body: any, req: TurnRequest, owner: string): Promise<TurnResult> {
    let tools = false;
    for await (const ev of postStream(`${this.root}/responses`, this.headers, body, req.signal)) {
      if (ev.type === 'response.output_text.delta' || ev.type === 'response.refusal.delta') req.onText(ev.delta);
      else if (ev.type === 'response.output_item.done') {
        const it = ev.item;
        if (it.type === 'function_call') { tools = true; req.onBlock({ type: 'tool_use', id: it.call_id, name: it.name, input: parseArgs(it.arguments) }); }
        else if (it.type === 'message') { const text = it.content.map((c: any) => c.text ?? c.refusal ?? '').join(''); if (text) req.onBlock({ type: 'text', text }); }
        else if (it.type === 'reasoning') req.onBlock({ type: 'raw', owner, raw: it });
      } else if (ev.type === 'response.completed' || ev.type === 'response.incomplete') {
        const u = ev.response.usage ?? {}, why = ev.response.incomplete_details?.reason;
        return {
          stop: why === 'content_filter' ? 'refusal' : why ? 'length' : tools ? 'tools' : 'end',
          usage: { input: u.input_tokens ?? 0, output: u.output_tokens ?? 0, cached: u.input_tokens_details?.cached_tokens ?? 0 },
        };
      } else if (ev.type === 'response.failed' || ev.type === 'error') throw new ApiError(ev.response?.error?.message ?? ev.message ?? ev.error?.message ?? 'OpenAI returned an error', 500);
    }
    throw new Error('The connection to the model dropped.');
  }
}
