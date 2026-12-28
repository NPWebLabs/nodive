// Runs on the audio thread: 16 kHz mono samples to 16-bit PCM, 32 ms at a time.
registerProcessor('microphone', class extends AudioWorkletProcessor {
  buf = new Int16Array(512); n = 0; peak = 0;
  process([[ch]]) {
    if (ch) for (const s of ch) {
      this.peak = Math.max(this.peak, Math.abs(s));
      this.buf[this.n++] = Math.max(-1, Math.min(1, s)) * 32767;
      if (this.n === 512) { this.port.postMessage({ pcm: this.buf, peak: this.peak }); this.n = 0; this.peak = 0; }
    }
    return true;
  }
});
