export type FocusMode = 'off' | 'near' | 'me';
/** Gives a fingerprint of a voice. Null when the model is missing. */
export type Fingerprint = (samples: Float32Array) => Float32Array | null;
export const loudness = (s: Float32Array) => { let n = 0; for (const v of s) n += v * v; return 10 * Math.log10(n / Math.max(1, s.length) + 1e-10); };
export function likeness(a: Float32Array, b: Float32Array): number { let d = 0, x = 0, y = 0; for (let i = 0; i < a.length; i++) { d += a[i] * b[i]; x += a[i] * a[i]; y += b[i] * b[i]; } return d / (Math.sqrt(x * y) || 1); }

/** Background level: the quietest moment of the last second and a half, so speech itself does not count. */
class Room {
  private recent: number[] = []; private lows: number[] = [];
  level = -60;
  add(db: number) {
    this.recent.push(db); if (this.recent.length > 5) this.recent.shift();
    if (this.recent.length < 5) return;
    this.lows.push(this.recent.reduce((n, v) => n + v, 0) / 5); if (this.lows.length > 48) this.lows.shift();
    this.level = Math.min(...this.lows);
  }
}
const SAME = 0.32, SAME_SHORT = 0.25, REACH = 11, CLOSER = 7, FORGET_MS = 45_000;

/**
 * Follows one person: the one nearest to the microphone, or the one whose voice was learned.
 * Nearness is loudness against the room and against that person's own usual level. Identity is the voice fingerprint.
 */
export class VoiceFocus {
  mode: FocusMode = 'near';
  /** The learned voice, for mode "me". */
  mine: Float32Array | null = null;
  private voice: Float32Array | null = null;
  private usual: number | null = null;
  private room = new Room();
  private smooth = -90;
  private idle = 0;
  private peak = -90;
  /** The room is loud, which blurs fingerprints, so accept a weaker match. */
  blurred = false;
  constructor(private print: Fingerprint) {}

  /** Call for every frame. True when the sound comes from close enough to be the person in focus. */
  near(frame: Float32Array, speech: boolean): boolean {
    const db = loudness(frame), ms = frame.length / 16;
    this.smooth = Math.max(db, this.smooth - ms * 0.03); this.peak = Math.max(this.peak, db); // holds through the short gaps inside words
    if (!speech) this.room.add(db);
    if ((this.idle += ms) > FORGET_MS && (this.voice || this.usual !== null)) this.forget(); // that person has left, so anyone near may start
    if (this.mode === 'off') return true;
    return this.smooth > (this.usual !== null ? this.usual - REACH : Math.max(-58, this.room.level + 2.5));
  }
  get following() { return this.mode === 'me' ? this.mine : this.mode === 'near' ? this.voice : null; }
  /** `raw` is the original sound, which identifies a voice better than cleaned sound does. Is this the person in focus? True as well when nobody is in focus yet. */
  same(samples: Float32Array, raw = samples): boolean {
    const who = this.following;
    if (!who) return true;
    if (samples.length < 6400) return this.usual === null ? this.mode !== 'me' : loudness(samples) > this.usual - 6; // under 0.4 s there is too little to tell a voice, so loudness decides
    const p = this.print(raw); if (!p) return true;
    if (likeness(who, p) >= (samples.length < 14_400 ? SAME_SHORT : SAME) - (this.blurred ? 0.1 : 0)) return true;
    // Someone clearly nearer takes over, so a television that spoke first cannot keep the focus.
    if (this.mode === 'near' && this.usual !== null && loudness(samples) > this.usual + CLOSER) { this.forget(); return true; }
    return false;
  }
  /** A phrase was accepted: remember how this person sounds and how loud they are. */
  accept(samples: Float32Array, raw = samples) {
    if (samples.length < 6400) return;
    const db = loudness(samples); this.idle = 0;
    this.usual = this.usual === null ? db : this.usual * 0.7 + db * 0.3;
    if (this.mode !== 'near' || samples.length < 16_000) return;
    const p = this.print(raw); if (!p) return;
    this.voice = this.voice ? this.voice.map((v, i) => v * 0.75 + p[i] * 0.25) : p;
  }
  forget() { this.voice = null; this.usual = null; }
  /** Quiet microphones are brought up to a level the recognizer likes, judged by the loudest moment of this phrase. */
  get gain() { return Math.min(8, Math.max(1, 10 ** ((-14 - this.peak) / 20))); }
  /** A new phrase starts, with these frames already heard. */
  begin(frames: Float32Array[]) { this.peak = Math.max(-90, ...frames.map(loudness)); }
}

export interface Denoiser { run(samples: Float32Array): Float32Array; reset(): void }
/** Removes noise only in loud rooms. In a quiet one the original sound is recognized just as well and voices are easier to tell apart. */
export class NoiseCleaner {
  private room = new Room();
  private rest = new Float32Array(0);
  active = false;
  enabled = true;
  constructor(private d: Denoiser | null) {}
  /** Frames in, frames of the same size out. The cleaner holds back a few milliseconds, so one call may return none or two. */
  push(frame: Float32Array, talking = false): { sound: Float32Array; raw: Float32Array }[] {
    const db = loudness(frame);
    this.room.add(db);
    // Never switches in the middle of a sentence.
    const want = talking ? this.active : this.enabled && !!this.d && this.room.level > (this.active ? -36 : -31);
    if (want !== this.active) { this.active = want; this.rest = new Float32Array(0); this.d?.reset(); }
    if (!this.active) return [{ sound: frame, raw: frame }];
    const more = this.d!.run(frame), all = new Float32Array(this.rest.length + more.length), out: { sound: Float32Array; raw: Float32Array }[] = [];
    all.set(this.rest); all.set(more, this.rest.length);
    let o = 0; for (; o + frame.length <= all.length; o += frame.length) out.push({ sound: all.slice(o, o + frame.length), raw: frame });
    this.rest = all.slice(o); return out;
  }
}
