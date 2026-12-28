import type { VoiceFocus } from './voice-focus.ts';
import { InstantCommands } from '../agent/instant.ts';
import { RISKY_HINGLISH, RISKY_PLAIN } from '../safety/risk-words.ts';

export interface Recognizer {
  detected(frame: Float32Array): boolean;
  begin(): void;
  feed(frame: Float32Array): string;
  end(): string;
}
export type VoiceEvent = { type: 'partial'; text: string } | { type: 'utterance'; text: string; more: boolean; audio?: Float32Array } | { type: 'speech'; on: boolean } | { type: 'learning'; share: number } | { type: 'learned'; audio: Float32Array };

const HANGING = /\b(and|or|then|to|the|a|an|of|in|on|at|for|with|into|from|by|my|your|this|that|some|please|also|but|so|if|when|is|are|called|named|um|uh)$/i;
const HIGH_IMPACT = /\b(send|submit|post|publish|pay|buy|purchase|order|delete|remove|erase|empty|share|transfer|book|install|uninstall|format|cancel|confirm|sign|close|quit|shut|restart|email|message|reply|forward)\b/i;

/** May we act on this while the user might still be talking? Only on a complete, low-stakes phrase. */
export function canStartEarly(text: string): boolean {
  const t = text.trim().replace(/[.,!?…]+$/, '');
  // "scroll down" is complete as it stands. Typed text may go on, so it waits.
  const quick = !/^type\b/i.test(t) && !!new InstantCommands().match(t, { platform: 'win32', app: 'chrome' });
  return (quick || t.split(/\s+/).length >= 3) && ![HANGING, HIGH_IMPACT, RISKY_HINGLISH, RISKY_PLAIN].some(r => r.test(t));
}

const PREROLL = 14, SETTLE_MS = 1000, FIRST_CHECK = 25, CHECK_EVERY = 16, WINDOW = 38; // counted in 32 ms frames
export interface SegmenterOptions {
  early(): boolean; keepAudio(): boolean;
  /** A task is running. Then "stop" counts from anyone, at any distance. */
  busy?(): boolean;
  focus?: VoiceFocus;
}
/**
 * Turns microphone frames into utterances. Silence never reaches the recognizer. With a focus set, only the person in
 * focus is written down: another voice is dropped, and one that begins or ends in the middle is cut away.
 */
export class Segmenter {
  private pre: Heard[] = [];
  private on = false;
  private held = '';
  private audio: Float32Array[] = [];
  private last = '';
  private quiet = 0;
  /** Frames of the current phrase that belong to it. */
  private phrase: Heard[] = [];
  /** How many of them came before speech was noticed. They help the recognizer, but may hold the end of someone else's words. */
  private lead = 0;
  private mine: 'yes' | 'no' | 'checking' = 'yes';
  private since = 0;
  private misses = 0;
  private lesson?: { parts: Float32Array[]; need: number };
  constructor(private r: Recognizer, private emit: (e: VoiceEvent) => void, private opts: SegmenterOptions) {}

  /** Collect `seconds` of speech to learn a voice from. Nothing is written down meanwhile. */
  learn(seconds = 6) { this.reset(); this.lesson = { parts: [], need: seconds * 16_000 }; }
  get talking() { return this.on; }
  get learning() { return !!this.lesson; }

  /** `raw` is the same sound before noise removal. */
  push(frame: Float32Array, raw = frame) {
    const { focus } = this.opts, heard = this.r.detected(frame), near = focus?.near(frame, heard) ?? true;
    if (this.lesson) return this.study(raw, heard && near);
    const speech = heard && (near || !!this.opts.busy?.());
    if (speech && !this.on) this.open([...this.pre], focus?.following ? 'checking' : 'yes');
    if (this.on) { this.feed({ sound: frame, raw }); if (focus?.following) this.check(focus); }
    this.pre.push({ sound: frame, raw }); if (this.pre.length > PREROLL) this.pre.shift();
    if (!speech && this.on) this.close();
    else if (!this.on && (this.held || this.audio.length) && (this.quiet += frame.length / 16) >= SETTLE_MS) this.flush(false);
  }
  private open(frames: Heard[], mine: 'yes' | 'checking') {
    this.on = true; this.last = ''; this.phrase = []; this.mine = mine; this.since = 0; this.misses = 0;
    this.r.begin(); this.opts.focus?.begin(frames.map(f => f.sound));
    if (mine === 'yes') this.emit({ type: 'speech', on: true });
    for (const f of frames) this.feed(f);
    this.lead = mine === 'checking' ? frames.length : 0;
  }
  /** Compare the last second or so with the voice in focus, about twice a second. */
  private check(focus: VoiceFocus) {
    if (++this.since < (this.mine === 'checking' ? FIRST_CHECK : CHECK_EVERY)) return;
    this.since = 0;
    const recent = this.phrase.slice(-WINDOW), part = this.phrase.slice(Math.max(0, this.lead - 6, this.phrase.length - WINDOW)), same = focus.same(...both(part));
    if (same) {
      this.misses = 0;
      if (this.mine === 'checking') { this.mine = 'yes'; this.emit({ type: 'speech', on: true }); if (this.last) this.partial(); }
      else if (this.mine === 'no') { this.r.end(); this.open(recent, 'yes'); } // the person in focus began to speak over someone else
    } else if (this.mine === 'checking') this.mine = 'no';
    else if (this.mine === 'yes' && ++this.misses >= 2) { this.close(); this.open(recent, 'checking'); this.mine = 'no'; } // someone else took over
  }
  private close() {
    this.on = false; this.quiet = 0;
    const { focus } = this.opts, text = this.r.end().trim(), said = both(this.phrase.slice(this.lead));
    if (this.mine === 'checking' && focus && !focus.same(...said)) this.mine = 'no';
    if (this.mine === 'no') { if (this.opts.busy?.() && localCommand(text) === 'stop') this.emit({ type: 'utterance', text, more: false }); this.phrase = []; return; }
    if (text) focus?.accept(...said);
    if (this.opts.keepAudio()) this.audio.push(...this.phrase.map(f => f.sound));
    this.phrase = [];
    this.emit({ type: 'speech', on: false });
    this.held = `${this.held} ${text}`.trim();
    if (this.held && this.opts.early() && canStartEarly(this.held)) this.flush(true);
  }
  private feed(h: Heard) {
    this.phrase.push(h);
    const f = h.sound, g = this.opts.focus?.gain ?? 1, text = this.r.feed(g > 1.05 ? f.map(v => Math.max(-1, Math.min(1, v * g))) : f).trim();
    if (!text || text === this.last) return;
    this.last = text;
    if (this.mine === 'yes') this.partial(); else if (this.opts.busy?.() && localCommand(text) === 'stop') this.emit({ type: 'partial', text });
  }
  private partial() { this.emit({ type: 'partial', text: `${this.held} ${this.last}`.trim() }); }
  private flush(more: boolean) {
    const audio = this.audio.length ? concat(this.audio) : undefined, text = this.held;
    this.held = ''; this.audio = [];
    if (text || audio) this.emit({ type: 'utterance', text, more, audio });
  }
  private study(frame: Float32Array, speech: boolean) {
    const l = this.lesson!; if (speech) l.parts.push(frame);
    const have = l.parts.length * frame.length;
    if (speech && l.parts.length % 15 === 0) this.emit({ type: 'learning', share: Math.min(1, have / l.need) });
    if (have >= l.need) { this.lesson = undefined; this.emit({ type: 'learned', audio: concat(l.parts) }); }
  }
  /** The user let go of the talk key: finish now instead of waiting for silence. */
  finish() { if (this.on) this.close(); if (this.held || this.audio.length) this.flush(false); }
  reset() { if (this.on) this.r.end(); this.on = false; this.held = ''; this.audio = []; this.pre = []; this.phrase = []; this.lesson = undefined; }
}
interface Heard { sound: Float32Array; raw: Float32Array }
const both = (h: Heard[]): [Float32Array, Float32Array] => [concat(h.map(f => f.sound)), concat(h.map(f => f.raw))];
function concat(parts: Float32Array[]) {
  const out = new Float32Array(parts.reduce((n, p) => n + p.length, 0));
  let o = 0; for (const p of parts) { out.set(p, o); o += p.length; }
  return out;
}

/** Commands handled on the spot, without waiting for a model. */
export function localCommand(text: string): 'stop' | 'pause' | 'resume' | 'mute' | null {
  const t = text.toLowerCase().replace(/[^\p{L}\p{M} ]/gu, '').trim().replace(/^(hey |ok(ay)? )?((no|know|new|node) ?(dive|dives|ive)|dive) /, '');
  if (/^((please |no )?(stop|cancel)( stop)*( it| now| that| this| everything| the task)?( please)?|abort|never ?mind|ruko|ruk jao|bas|band karo|रुको|रुक जाओ|बस|बंद करो|थांब|थांबा)$/.test(t)) return 'stop';
  if (/^(pause|wait|hold on|hang on|wait a (second|minute|moment)|one (second|moment)|ek minute)$/.test(t)) return 'pause';
  if (/^(resume|continue|carry on|go on|keep going)$/.test(t)) return 'resume';
  return /^(mute|mute yourself|stop listening)$/.test(t) ? 'mute' : null;
}
/**
 * "NoDive, open Chrome" gives "open Chrome". Speech recognition often hears "know dive", so near misses count. Null when the name was not said.
 * "No" starts many ordinary sentences, so the looser spellings count only after "hey" or "ok".
 */
export function afterWakeWord(text: string): string | null {
  const m = text.match(/^\W*(?:(?:(?:hey|hi|ok|okay|hello)\W+)?(?:(?:no|know|noe|nor|gno)[ -]?(?:dive|dives|dived|dyve)|node[ -]?(?:ive|dive)|nodi[fv]e?)|(?:hey|hi|ok|okay|hello)\W+(?:no|know|now|new|note|node|nor|nodd?)\W?(?:dive|dives|dived|drive|died|five|tive|divide))\b[\s,.!?:;-]*/i);
  return m ? text.slice(m[0].length).trim() : null;
}
/** Is this just our own spoken reply picked up by the microphone? */
export function isEcho(heard: string, spoken: string): boolean {
  const words = (s: string) => s.toLowerCase().match(/[\p{L}\p{N}']+/gu) ?? [];
  const said = new Set(words(spoken)), h = words(heard);
  return said.size > 0 && h.filter(w => said.has(w)).length >= h.length * 0.7;
}
