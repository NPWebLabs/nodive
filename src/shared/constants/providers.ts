export type Protocol = 'claude' | 'responses' | 'chat';
export interface ProviderPreset { id: string; label: string; protocol: Protocol; baseUrl: string; needsKey: boolean; keyUrl?: string; model: string; env?: string }

/** `model` is only the first suggestion. The settings page loads the live list from the provider. */
export const PROVIDERS: ProviderPreset[] = [
  { id: 'claude', label: 'Claude (Anthropic)', protocol: 'claude', baseUrl: 'https://api.anthropic.com', needsKey: true, keyUrl: 'https://platform.claude.com/settings/keys', model: 'claude-sonnet-5-6', env: 'ANTHROPIC_API_KEY' },
  { id: 'openai', label: 'OpenAI', protocol: 'responses', baseUrl: 'https://api.openai.com/v1', needsKey: true, keyUrl: 'https://platform.openai.com/api-keys', model: '', env: 'OPENAI_API_KEY' },
  { id: 'gemini', label: 'Google Gemini', protocol: 'chat', baseUrl: 'https://generativelanguage.googleapis.com/v1beta/openai', needsKey: true, keyUrl: 'https://aistudio.google.com/apikey', model: '', env: 'GEMINI_API_KEY' },
  { id: 'openrouter', label: 'OpenRouter (hundreds of models)', protocol: 'chat', baseUrl: 'https://openrouter.ai/api/v1', needsKey: true, keyUrl: 'https://openrouter.ai/keys', model: '', env: 'OPENROUTER_API_KEY' },
  { id: 'groq', label: 'Groq', protocol: 'chat', baseUrl: 'https://api.groq.com/openai/v1', needsKey: true, keyUrl: 'https://console.groq.com/keys', model: '', env: 'GROQ_API_KEY' },
  { id: 'huggingface', label: 'Hugging Face (Qwen4 and other open models)', protocol: 'chat', baseUrl: 'https://router.huggingface.co/v1', needsKey: true, keyUrl: 'https://huggingface.co/settings/tokens', model: 'Qwen/Qwen4-35B-A3B', env: 'HF_TOKEN' },
  { id: 'ollama', label: 'Ollama (on this computer)', protocol: 'chat', baseUrl: 'http://127.0.0.1:11434/v1', needsKey: false, model: '' },
  { id: 'lmstudio', label: 'LM Studio (on this computer)', protocol: 'chat', baseUrl: 'http://127.0.0.1:1234/v1', needsKey: false, model: '' },
  { id: 'custom', label: 'Custom (OpenAI-compatible)', protocol: 'chat', baseUrl: '', needsKey: false, model: '' },
];
export const providerById = (id: string) => PROVIDERS.find(p => p.id === id) ?? PROVIDERS[0];
