const { call } = window.dive;

/** Microphone capture. Audio goes straight to the local speech process. */
export class Microphone {
  level = 0; on = false;
  constructor(onChange, onError, device = () => '', focus = () => true) { this.focus = focus; this.onChange = onChange; this.onError = onError; this.device = device; }
  async start() {
    if (this.on || this.starting) return;
    this.starting = true;
    try {
      // Automatic gain would make a far voice as loud as a near one, so it is off while one person is followed.
      this.media = await navigator.mediaDevices.getUserMedia({ audio: { ...(this.device() && { deviceId: { ideal: this.device() } }), channelCount: 1, echoCancellation: true, noiseSuppression: true, autoGainControl: !this.focus() } });
      this.ctx = new AudioContext({ sampleRate: 16000 });
      await this.ctx.audioWorklet.addModule('microphone.js');
      const node = new AudioWorkletNode(this.ctx, 'microphone', { numberOfOutputs: 0 });
      // The speech engine takes a few seconds to load the first time, so keep what is said meanwhile.
      const waiting = [];
      node.port.onmessage = e => { this.level = Math.max(e.data.peak, this.level * 0.85); if (this.ws?.readyState === 1 && this.ws.bufferedAmount < 512e3) { for (const f of waiting.splice(0)) this.ws.send(f); this.ws.send(e.data.pcm); } else if (waiting.length < 1000) waiting.push(e.data.pcm); };
      this.ctx.createMediaStreamSource(this.media).connect(node);
      const { port, token } = await call('mic');
      this.ws = new WebSocket(`ws://127.0.0.1:${port}/?token=${token}`);
      await new Promise((ok, no) => { this.ws.onopen = ok; this.ws.onerror = () => no(new Error('The speech engine did not answer.')); });
      this.ws.onclose = () => this.stop();
      this.media.getTracks()[0].onended = () => { this.stop(); setTimeout(() => this.start(), 500); }; // unplugged: carry on with the system's next microphone
      this.on = true; this.onChange(true);
    } catch (e) {
      this.stop();
      this.onError(e.name === 'NotAllowedError' ? 'The microphone is blocked. Allow it in the system privacy settings, then try again.' : e.name === 'NotFoundError' ? 'No microphone was found.' : e.message);
    } finally { this.starting = false; }
  }
  stop() {
    const ws = this.ws; this.ws = undefined; if (ws) { ws.onclose = null; ws.close(); }
    this.media?.getTracks().forEach(t => { t.onended = null; t.stop(); }); this.ctx?.close().catch(() => {}); this.media = this.ctx = undefined;
    this.level = 0; if (this.on) { this.on = false; this.onChange(false); }
  }
  /** Hold to talk: act on what was said as soon as the key is let go. */
  async release() {
    for (let i = 0; i < 100 && this.starting; i++) await new Promise(r => setTimeout(r, 60)); // the first start loads the speech model
    await new Promise(r => setTimeout(r, 180)); // the last word is still in the audio pipeline
    if (this.ws?.readyState === 1) { this.ws.send('finish'); await new Promise(r => setTimeout(r, 60)); }
    this.stop();
  }
  toggle() { return this.on ? this.stop() : this.start(); }
}

/** Reads replies aloud sentence by sentence as they stream in, using the system voices. */
export class Speaker {
  buf = ''; said = '';
  /** `hooks`: start, word and end of real speech. */
  constructor(options, hooks = {}) { this.options = options; this.hooks = hooks; }
  add(delta) {
    this.buf += delta;
    const m = this.buf.match(/^[\s\S]*[.!?…](?=\s)/);
    if (m) { this.buf = this.buf.slice(m[0].length); this.say(m[0]); }
  }
  end() { if (this.buf.trim()) this.say(this.buf); this.buf = ''; }
  say(text) {
    const o = this.options();
    if (!o.enabled || !/[\p{L}\p{N}]/u.test(text)) return;
    const u = new SpeechSynthesisUtterance(text.trim());
    u.voice = speechSynthesis.getVoices().find(v => v.name === o.voice) ?? null; u.rate = o.rate;
    this.said += ` ${text}`; void call('speaking', this.said);
    let words = 0; clearInterval(this.talk);
    u.onboundary = e => { if (e.name !== 'sentence') { words++; this.hooks.word?.(); } };
    u.onstart = () => { this.hooks.start?.(); clearInterval(this.talk); this.talk = setInterval(() => { if (!speechSynthesis.speaking) clearInterval(this.talk); else if (!words) this.hooks.word?.(); }, 190); }; // some voices do not report words
    u.onend = u.onerror = () => { clearInterval(this.talk); if (!speechSynthesis.pending) this.hooks.end?.(); if (!speechSynthesis.speaking && !speechSynthesis.pending) { this.said = ''; void call('speaking', ''); } };
    speechSynthesis.speak(u);
  }
  silence() { this.buf = ''; this.said = ''; speechSynthesis.cancel(); void call('speaking', ''); }
}
