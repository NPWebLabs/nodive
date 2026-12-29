import type { Block, Provider } from '../../shared/types/index.ts';
import { DESKTOP_TOOLS, systemPrompt } from '../agent/tools.ts';

/** `ms` is the middle value of the answers that came, `all` every one of them in order, 0 where none came in time. */
export interface SpeedResult { effort: string; ms: number; runs: number; right: number; all: number[]; error?: string }
/**
 * How long the chosen model takes to decide on a click, with the same instructions and tools as a real task but a drawn
 * picture instead of the user's screen. Nothing it answers is carried out. The levels take turns, so a slow moment hits all of them.
 */
export async function speedTest(make: (effort: string) => Provider, image: Block, spot: [number, number], thousand: boolean, limit = 14_000, efforts = ['minimal', 'low'], rounds = 3): Promise<SpeedResult[]> {
  const shot = { width: 1280, height: 720 }, times = efforts.map(() => [] as number[]), right = efforts.map(() => 0), errors: string[] = [];
  const system = systemPrompt({ platform: process.platform, vision: true, thousand, shot, instructions: '', mode: 'drive', suggest: false });
  for (let r = 0; r < rounds; r++) for (const [i, effort] of efforts.entries()) {
    const from = performance.now(), stop = new AbortController(), late = setTimeout(() => stop.abort(new Error('No answer in time.')), limit); let ms = 0;
    await make(effort).turn({ system, messages: [{ role: 'user', content: [{ type: 'text', text: 'Click the blue button. Do nothing else.' }, image] }], tools: DESKTOP_TOOLS, screen: shot, signal: stop.signal, onText() {}, onBlock: b => {
      if (b.type !== 'tool_use' || ms) return;
      ms = performance.now() - from; const [x, y] = Array.isArray(b.input.coordinate) ? b.input.coordinate.map(Number) : [NaN, NaN], k = thousand ? [1000, 1000] : [shot.width, shot.height];
      if (Math.abs(x / k[0] - spot[0]) < 0.06 && Math.abs(y / k[1] - spot[1]) < 0.05) right[i]++;
      stop.abort(new Error('Decided')); // the rest of the answer is not needed
    } }).catch(e => { if (!ms) errors[i] = (e as Error).message; }).finally(() => clearTimeout(late));
    times[i].push(Math.round(ms));
  }
  if (times.flat().every(ms => !ms)) throw new Error(errors.find(Boolean) ?? 'The model chose no action.');
  return efforts.map((effort, i) => { const came = times[i].filter(Boolean).sort((a, b) => a - b); return { effort, ms: came[came.length >> 1] ?? 0, runs: came.length, right: right[i], all: times[i], ...(errors[i] && { error: errors[i] }) }; });
}
