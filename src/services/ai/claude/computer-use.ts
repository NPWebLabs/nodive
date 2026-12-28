import type { ToolDef } from '../../../shared/types/index.ts';

/**
 * Which form of the computer tool a Claude model accepts. We start with the newest and step down when
 * the API rejects it, so a new or old model works without a hardcoded model table.
 */
export type ComputerTier = 'toolset' | 'legacy' | 'functions';
const TIERS: ComputerTier[] = ['toolset', 'legacy', 'functions'];
export const LEGACY_BETA = 'computer-use-2025-11-24';
const known = new Map<string, ComputerTier>();

export const tierFor = (model: string): ComputerTier =>
  known.get(model) ?? (/(opus|sonnet)-4-[5-7]\b/.test(model) ? 'legacy' : 'toolset');
export const rememberTier = (model: string, tier: ComputerTier) => known.set(model, tier);

/** Returns the next tier to try when `message` says the tool type is the problem, else null. */
export function stepDown(tier: ComputerTier, status: number, message: string): ComputerTier | null {
  if (status !== 400 || !/computer|toolset|tools\.\d|tool type|anthropic-beta/i.test(message)) return null;
  return TIERS[TIERS.indexOf(tier) + 1] ?? null;
}

const xy = { type: 'array', items: { type: 'number' }, minItems: 2, maxItems: 2, description: '[x, y] on the latest screenshot' };
const mods = { type: 'string', description: 'Modifier keys to hold, e.g. "ctrl" or "ctrl+shift"' };
const obj = (properties: any, required: string[] = []) => ({ type: 'object', properties, required });

/** The same actions as function tools, for models without a built-in computer tool. */
export const COMPUTER_FUNCTIONS: ToolDef[] = [
  { name: 'screenshot', description: 'Take a fresh screenshot. One is attached automatically after your actions, so you rarely need this.', schema: obj({}) },
  { name: 'left_click', description: 'Click at a point.', schema: obj({ coordinate: xy, text: mods }, ['coordinate']) },
  { name: 'double_click', description: 'Double-click at a point.', schema: obj({ coordinate: xy }, ['coordinate']) },
  { name: 'right_click', description: 'Right-click at a point.', schema: obj({ coordinate: xy }, ['coordinate']) },
  { name: 'mouse_move', description: 'Move the pointer to hover.', schema: obj({ coordinate: xy }, ['coordinate']) },
  { name: 'left_click_drag', description: 'Drag from start_coordinate to coordinate.', schema: obj({ start_coordinate: xy, coordinate: xy }, ['start_coordinate', 'coordinate']) },
  { name: 'scroll', description: 'Scroll the wheel at a point.', schema: obj({ coordinate: xy, scroll_direction: { type: 'string', enum: ['up', 'down', 'left', 'right'] }, scroll_amount: { type: 'integer', description: 'Wheel clicks, 1-20' } }, ['scroll_direction', 'scroll_amount']) },
  { name: 'type', description: 'Type text into the focused field.', schema: obj({ text: { type: 'string' } }, ['text']) },
  { name: 'key', description: 'Press a key or shortcut, e.g. "Return", "ctrl+s", "alt+Tab".', schema: obj({ text: { type: 'string' }, repeat: { type: 'integer' } }, ['text']) },
  { name: 'wait', description: 'Wait for the screen to finish loading.', schema: obj({ duration: { type: 'number', description: 'Seconds' } }, ['duration']) },
];
/** Every member of Claude's computer toolset, all handled by the action executor. */
export const COMPUTER_ACTIONS = new Set(['screenshot', 'zoom', 'left_click', 'right_click', 'middle_click', 'double_click', 'triple_click', 'left_click_drag', 'mouse_move', 'left_mouse_down', 'left_mouse_up', 'cursor_position', 'scroll', 'type', 'key', 'hold_key', 'wait']);
