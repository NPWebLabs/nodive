import type { Provider, Settings } from '../../shared/types/index.ts';
import { providerById } from '../../shared/constants/providers.ts';
import { ClaudeClient } from './claude/claude-client.ts';
import { ChatClient } from './openai/chat-client.ts';
import { ResponsesClient } from './openai/responses-client.ts';

const LOCAL = /^(localhost|127\.0\.0\.1|\[::1\]|10\.\d+\.\d+\.\d+|192\.168\.\d+\.\d+|172\.(1[6-9]|2\d|3[01])\.\d+\.\d+)$/;

/** Screenshots and keys must not travel unencrypted beyond the local network. */
export function checkBaseUrl(url: string) {
  let u: URL;
  try { u = new URL(url); } catch { throw new Error('Enter the server address in Settings, for example https://host/v1.'); }
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && LOCAL.test(u.hostname))) throw new Error('Use an https:// address. Plain http:// only works for this computer or your local network.');
}

export function createProvider(s: Settings, apiKey: string): Provider {
  const preset = providerById(s.provider);
  const baseUrl = s.baseUrl || preset.baseUrl;
  checkBaseUrl(baseUrl);
  if (preset.needsKey && !apiKey) throw new Error(`Add your ${preset.label} API key in Settings.`);
  const cfg = { apiKey, baseUrl, model: s.model, effort: s.effort, vision: s.vision };
  if (preset.protocol === 'claude') return new ClaudeClient(cfg);
  return preset.protocol === 'responses' ? new ResponsesClient(cfg) : new ChatClient(cfg);
}

/** Models that give coordinates on a 0-1000 grid rather than in pixels. */
export const usesThousandGrid = (s: Settings) =>
  s.coordinates === 'auto' ? /gemini|qwen-?[34]|glm-4\.\d*v|glm-5v/i.test(s.model) : s.coordinates === 'thousand';
