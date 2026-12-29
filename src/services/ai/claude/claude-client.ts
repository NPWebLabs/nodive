import Anthropic from '@anthropic-ai/sdk';
import type { Block, Message, Provider, TurnRequest, TurnResult } from '../../../shared/types/index.ts';
import { ApiError, OfflineError, parseArgs, withIdleLimit } from '../streaming.ts';
import { COMPUTER_ACTIONS, COMPUTER_FUNCTIONS, LEGACY_BETA, rememberTier, stepDown, tierFor, type ComputerTier } from './computer-use.ts';

export interface ClientConfig { apiKey: string; baseUrl: string; model: string; effort: string; vision: boolean }
const CACHE = { cache_control: { type: 'ephemeral' } };

export function toClaudeMessages(messages: Message[], tier: ComputerTier, owner: string) {
  const block = (b: Block): any => {
    switch (b.type) {
      case 'text': return { type: 'text', text: b.text };
      case 'image': return { type: 'image', source: { type: 'base64', media_type: b.mime, data: b.data } };
      case 'raw': return b.owner === owner ? b.raw : null;
      case 'tool_use': {
        const base = { type: 'tool_use', id: b.id };
        if (!COMPUTER_ACTIONS.has(b.name) || tier === 'functions') return { ...base, name: b.name, input: b.input };
        return tier === 'toolset' ? { ...base, name: b.name, toolset_name: 'computer', input: b.input } : { ...base, name: 'computer', input: { action: b.name, ...b.input } };
      }
      case 'tool_result': return {
        type: 'tool_result', tool_use_id: b.id, content: b.content.map(block), ...(b.isError && { is_error: true }),
        ...(tier === 'toolset' && COMPUTER_ACTIONS.has(b.name) && { toolset_name: 'computer' }),
      };
    }
  };
  const out = messages.map(m => ({ role: m.role, content: m.content.map(block).filter(Boolean) })).filter(m => m.content.length);
  const last = out.at(-1)?.content;
  if (last?.length) last[last.length - 1] = { ...last[last.length - 1], ...CACHE };
  return out;
}

export class ClaudeClient implements Provider {
  constructor(private cfg: ClientConfig) {}
  private sdk?: Anthropic;
  /** The official SDK handles sign-in, retries and streaming. */
  private get client() { return this.sdk ??= new Anthropic({ apiKey: this.cfg.apiKey, baseURL: this.root, maxRetries: 3 }); }
  private explain(e: unknown): unknown {
    if (e instanceof Anthropic.APIUserAbortError || e instanceof ApiError) return e;
    if (e instanceof Anthropic.APIConnectionError) return new OfflineError(new URL(this.root).host);
    if (e instanceof Anthropic.APIError) return new ApiError((e.error as any)?.error?.message ?? e.message, e.status ?? 529);
    return e;
  }
  private get root() { return this.cfg.baseUrl.replace(/\/+$/, '').replace(/\/v1$/, ''); }

  async listModels() { try { const ids: string[] = []; for await (const m of this.client.models.list({ limit: 100 })) ids.push(m.id); return ids; } catch (e) { throw this.explain(e); } }

  async turn(req: TurnRequest): Promise<TurnResult> {
    let effort = this.cfg.effort === 'minimal' ? 'low' : this.cfg.effort; // low is the least it offers
    for (;;) {
      const tier = tierFor(this.cfg.model);
      let emitted = false;
      try {
        return await this.once({ ...req, onBlock: b => { emitted = true; req.onBlock(b); } }, tier, effort);
      } catch (e) {
        if (!(e instanceof ApiError) || emitted) throw e;
        if (effort && e.status === 400 && /effort|output_config/i.test(e.message)) { effort = ''; continue; }
        const next = stepDown(tier, e.status, e.message);
        if (!next) throw e;
        rememberTier(this.cfg.model, next);
      }
    }
  }

  private async once(req: TurnRequest, tier: ComputerTier, effort: string): Promise<TurnResult> {
    const owner = `claude:${this.cfg.model}`;
    const fns = [...req.tools, ...(tier === 'functions' ? COMPUTER_FUNCTIONS : [])];
    const tools: any[] = fns.map(t => ({ name: t.name, description: t.description, input_schema: t.schema }));
    if (tier === 'toolset') tools.push({ type: 'computer_toolset_20260801' });
    if (tier === 'legacy') tools.push({ type: 'computer_20251124', name: 'computer', display_width_px: req.screen.width, display_height_px: req.screen.height, enable_zoom: true });
    const body = {
      model: this.cfg.model, max_tokens: 8192, stream: true, tools,
      system: [{ type: 'text', text: req.system, ...CACHE }],
      messages: toClaudeMessages(req.messages, tier, owner),
      ...(effort && { output_config: { effort } }),
    };
    const usage = { input: 0, output: 0, cached: 0 };
    const open = new Map<number, any>();
    let stop: TurnResult['stop'] | '' = '';
    const events = async function* (this: ClaudeClient) {
      try { yield* withIdleLimit(await this.client.messages.create(body as any, { signal: req.signal, headers: tier === 'legacy' ? { 'anthropic-beta': LEGACY_BETA } : {} }) as any as AsyncIterable<any>); }
      catch (e) { if (req.signal.aborted) throw req.signal.reason; throw this.explain(e); }
    }.call(this);
    for await (const ev of events) {
      if (ev.type === 'message_start') {
        const u = ev.message.usage ?? {};
        usage.cached = u.cache_read_input_tokens ?? 0;
        usage.input = (u.input_tokens ?? 0) + usage.cached + (u.cache_creation_input_tokens ?? 0);
      } else if (ev.type === 'content_block_start') open.set(ev.index, { ...ev.content_block, json: '' });
      else if (ev.type === 'content_block_delta') {
        const b = open.get(ev.index), d = ev.delta;
        if (d.type === 'text_delta') { b.text += d.text; req.onText(d.text); }
        else if (d.type === 'input_json_delta') b.json += d.partial_json;
        else if (d.type === 'thinking_delta') b.thinking += d.thinking;
        else if (d.type === 'signature_delta') b.signature = (b.signature ?? '') + d.signature;
      } else if (ev.type === 'content_block_stop') {
        const { json, ...b } = open.get(ev.index);
        if (b.type === 'text') { if (b.text) req.onBlock({ type: 'text', text: b.text }); }
        else if (b.type === 'tool_use') {
          let input = json ? parseArgs(json) : (b.input ?? {}), name = b.name;
          if (tier === 'legacy' && name === 'computer') { const { action, ...rest } = input; name = String(action); input = rest; }
          req.onBlock({ type: 'tool_use', id: b.id, name, input });
        } else req.onBlock({ type: 'raw', owner, raw: b });
      } else if (ev.type === 'message_delta') {
        usage.output = ev.usage?.output_tokens ?? usage.output;
        const s = ev.delta?.stop_reason;
        if (s) stop = s === 'tool_use' ? 'tools' : s === 'refusal' ? 'refusal' : s === 'max_tokens' ? 'length' : 'end';
      } else if (ev.type === 'error') throw new ApiError(ev.error?.message ?? 'Stream error', 529);
    }
    if (!stop) throw new Error('The connection to the model dropped.');
    rememberTier(this.cfg.model, tier);
    return { stop, usage };
  }
}
