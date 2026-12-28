import { utilityProcess, type UtilityProcess } from 'electron';
import type { Settings } from '../../shared/types/index.ts';
import { distFile, modelsDir } from '../../shared/paths.ts';
import { checkBaseUrl } from '../ai/index.ts';
import { readError } from '../ai/streaming.ts';
import { afterWakeWord, isEcho, localCommand, type VoiceEvent } from './voice-activity.ts';

export interface SpeechHandlers {
  partial(text: string): void;
  utterance(text: string): void;
  command(c: 'stop' | 'pause' | 'resume' | 'mute'): void;
  /** The user started talking over a spoken reply. */
  barge(): void;
  /** The user started or stopped speaking. */
  speech(on: boolean): void;
  /** The wake word was said on its own. */
  awake(): void;
  /** Share of the voice sample heard so far, 0 to 1. */
  learning(share: number): void;
  learned(print: number[] | null): void;
  error(message: string): void;
}
export function toWav(samples: Float32Array): Buffer {
  const b = Buffer.alloc(44 + samples.length * 2);
  b.write('RIFF', 0); b.writeUInt32LE(36 + samples.length * 2, 4); b.write('WAVEfmt ', 8); b.writeUInt32LE(16, 16); b.writeUInt16LE(1, 20); b.writeUInt16LE(1, 22);
  b.writeUInt32LE(16000, 24); b.writeUInt32LE(32000, 28); b.writeUInt16LE(2, 32); b.writeUInt16LE(16, 34); b.write('data', 36); b.writeUInt32LE(samples.length * 2, 40);
  samples.forEach((s, i) => b.writeInt16LE(Math.round(Math.max(-1, Math.min(1, s)) * 32767), 44 + i * 2));
  return b;
}

/** Offline streaming recognition, with an optional cloud pass on each finished phrase for other languages. */
export class SpeechRecognition {
  private proc?: UtilityProcess;
  private address?: Promise<{ port: number; token: string }>;
  private commanded = false;
  /** Reply currently being read aloud, or ''. */
  speaking = '';
  /** While the talk key is held, no wake word is needed. */
  held = false;
  private awakeUntil = 0;
  /** Keep listening for a follow-up without the wake word. */
  stayAwake(ms = 12_000) { this.awakeUntil = Date.now() + ms; }
  constructor(private settings: () => Settings, private key: () => string, private on: SpeechHandlers, private voiceprint: () => number[] | null = () => null) {}
  private busy = false;
  /** While a task runs, "stop" counts from anyone. */
  setBusy(on: boolean) { if (on !== this.busy) { this.busy = on; this.proc?.postMessage({ busy: on }); } }
  async learn() { await this.connect(); this.proc?.postMessage({ learn: true }); }

  configure() { const s = this.settings(); this.proc?.postMessage({ early: s.earlyStart, cloud: s.stt === 'cloud', threshold: { low: 0.68, normal: 0.5, high: 0.32 }[s.micSensitivity], focus: s.focusVoice, print: s.focusVoice === 'me' ? this.voiceprint() : null, clean: s.removeNoise, busy: this.busy }); }
  /** Where the renderer sends microphone audio. Starts the engine on first use. */
  connect() {
    this.address ??= new Promise((resolve, reject) => {
      const p = this.proc = utilityProcess.fork(distFile('voice-process.js'), [modelsDir()], { serviceName: 'NoDive speech' });
      const gone = (message: string) => { this.proc = undefined; this.address = undefined; reject(new Error(message)); };
      p.on('message', (m: any) => {
        if (m.type === 'ready') { this.configure(); resolve({ port: m.port, token: m.token }); }
        else if (m.type === 'error') gone(m.message);
        else if (m.type === 'voiceprint') this.on.learned(m.print);
        else void this.handle(m);
      });
      p.on('exit', code => { if (this.proc === p) { gone('Speech recognition stopped.'); if (code) this.on.error('Speech recognition stopped. Turn the microphone on again to restart it.'); } });
    });
    return this.address;
  }
  stop() { const p = this.proc; this.proc = undefined; this.address = undefined; p?.kill(); }

  private async handle(e: VoiceEvent) {
    if (e.type === 'learning') return this.on.learning(e.share);
    if (e.type === 'learned') return;
    if (e.type === 'speech') { if (e.on) this.commanded = false; if (!this.speaking && !this.asleep()) this.on.speech(e.on); return; }
    if (this.speaking) {
      if (isEcho(e.text, this.speaking)) return;
      if (e.type === 'partial' && e.text.split(/\s+/).length < 2 && !localCommand(e.text)) return;
      this.speaking = ''; this.on.barge();
    }
    const c = localCommand(e.text);
    // "stop" acts on the first word heard. The rest wait for the whole phrase, so "wait for it to load" is not a pause.
    if (c && (e.type === 'utterance' || c === 'stop') && !this.commanded) { this.commanded = c === 'stop' && e.type === 'partial'; this.on.command(c); return; }
    if (this.asleep()) { // decided offline, so audio that is not meant for us never leaves the computer
      const rest = afterWakeWord(e.text);
      if (rest === null) return; // not for us: shown nowhere, sent nowhere
      if (e.type === 'utterance') { this.stayAwake(); if (!rest) return this.on.awake(); e = { ...e, text: rest }; } else return this.on.partial(rest);
    }
    if (e.type === 'partial') return this.on.partial(e.text);
    if (this.commanded) { this.commanded = false; if (c) return; }
    let text = e.text;
    if (e.audio && this.settings().stt === 'cloud') try { text = await this.cloud(e.audio); } catch (err) { this.on.error(`Cloud speech recognition failed, so the offline text was used. ${(err as Error).message}`); }
    const late = e.audio ? localCommand(text) : null; // "रुको" is only understood by the cloud pass
    if (late) return this.on.command(late);
    if (text.trim()) { if (this.settings().wakeWord) this.stayAwake(); this.on.utterance((afterWakeWord(text) || text).trim()); }
  }
  get dozing() { return this.asleep(); }
  private asleep() { return this.settings().wakeWord && !this.held && Date.now() > this.awakeUntil; }
  private async cloud(audio: Float32Array): Promise<string> {
    const s = this.settings(), form = new FormData();
    checkBaseUrl(s.sttUrl);
    form.append('file', new Blob([new Uint8Array(toWav(audio))], { type: 'audio/wav' }), 'speech.wav');
    form.append('model', s.sttModel);
    if (s.sttLanguage) form.append('language', s.sttLanguage);
    const res = await fetch(`${s.sttUrl.replace(/\/+$/, '')}/audio/transcriptions`, { method: 'POST', headers: { authorization: `Bearer ${this.key()}` }, body: form, signal: AbortSignal.timeout(20_000) });
    if (!res.ok) throw await readError(res);
    return ((await res.json()) as any).text ?? '';
  }
}
