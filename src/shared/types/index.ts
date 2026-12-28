export type Block =
  | { type: 'text'; text: string }
  | { type: 'image'; mime: string; data: string }
  | { type: 'tool_use'; id: string; name: string; input: Record<string, any>; extra?: any }
  | { type: 'tool_result'; id: string; name: string; content: Block[]; isError?: boolean }
  /** Provider-specific block (thinking, encrypted reasoning) echoed back only to the model that made it. */
  | { type: 'raw'; owner: string; raw: any };
export type ToolUse = Extract<Block, { type: 'tool_use' }>;
export type ToolResult = Extract<Block, { type: 'tool_result' }>;
export interface Message { role: 'user' | 'assistant'; content: Block[] }
export interface ToolDef { name: string; description: string; schema: Record<string, any> }
export interface Usage { input: number; output: number; cached: number }

export interface TurnRequest {
  system: string;
  messages: Message[];
  tools: ToolDef[];
  screen: { width: number; height: number };
  signal: AbortSignal;
  onText(delta: string): void;
  /** Called for each block as soon as it is complete, so actions can start before the reply ends. */
  onBlock(block: Block): void;
}
export interface TurnResult { stop: 'end' | 'tools' | 'length' | 'refusal'; usage: Usage }
export interface Provider {
  turn(req: TurnRequest): Promise<TurnResult>;
  listModels(): Promise<string[]>;
}

export type Mode = 'preview' | 'guide' | 'background' | 'drive';
export interface Settings {
  mode: Mode;
  theme: 'auto' | 'light' | 'dark';
  provider: string;
  baseUrl: string;
  model: string;
  effort: '' | 'low' | 'medium' | 'high';
  vision: boolean;
  coordinates: 'auto' | 'pixels' | 'thousand';
  maxSteps: number;
  instructions: string;
  appNotes: string;
  suggest: boolean;
  speed: 'safe' | 'normal' | 'fast' | 'custom';
  folders: string;
  startup: boolean;
  wakeWord: boolean;
  cancelShortcut: string;
  openShortcut: string;
  place: string;
  micId: string;
  focusVoice: 'off' | 'near' | 'me';
  removeNoise: boolean;
  micSensitivity: 'low' | 'normal' | 'high';
  view: 'screen' | 'window';
  shareWindows: boolean;
  clickPause: number;
  approval: 'sensitive' | 'every';
  blockedApps: string;
  mouseSpeed: number;
  monitor: string;
  shortcut: string;
  overlay: boolean;
  follow: boolean;
  captionText: string;
  captionBg: string;
  speakReplies: boolean;
  voice: string;
  voiceRate: number;
  earlyStart: boolean;
  stt: 'offline' | 'cloud';
  sttUrl: string;
  sttModel: string;
  sttLanguage: string;
  saveHistory: boolean;
  learn: boolean;
  saveTypedText: boolean;
  onboarded: boolean;
}
/** Milliseconds, measured on this computer. */
export interface Timing { first: number; look: number; act: number; actions: number; total: number; recovered: number }
export interface PlanStep { title: string; status: 'pending' | 'active' | 'done' | 'failed' }
export type AgentStatus = 'idle' | 'working' | 'approval' | 'paused';
export interface Rect { x: number; y: number; width: number; height: number }
export type Shape = { kind: 'circle' | 'rect' | 'highlight' | 'arrow' | 'text'; x: number; y: number; x2?: number; y2?: number; text?: string };
