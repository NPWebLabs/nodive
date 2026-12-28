/**
 * Runs in its own process so loading or running the speech model never blocks the app.
 * Audio arrives over a loopback WebSocket that needs a one-time token; results go to the main process.
 */
import { randomBytes, timingSafeEqual } from 'node:crypto';
import { existsSync } from 'node:fs';
import path from 'node:path';
import { WebSocketServer } from 'ws';
import { NoiseCleaner, VoiceFocus, type Denoiser } from './voice-focus.ts';
import { Segmenter, type Recognizer, type VoiceEvent } from './voice-activity.ts';

const port = (process as any).parentPort as { postMessage(m: any): void; on(e: 'message', f: (e: { data: any }) => void): void };
const dir = process.argv[2];
const opts = { early: true, cloud: false, threshold: 0.5, focus: 'near' as 'off' | 'near' | 'me', print: null as number[] | null, clean: true, busy: false };

function load(): Recognizer {
  const sherpa = require('sherpa-onnx-node');
  const f = (n: string) => path.join(dir, n);
  const listen = () => new sherpa.Vad({ sileroVad: { model: f('silero_vad.onnx'), threshold: opts.threshold, minSpeechDuration: 0.12, minSilenceDuration: 0.45, windowSize: 512, maxSpeechDuration: 30 }, sampleRate: 16000, numThreads: 1, provider: 'cpu', debug: 0 }, 40);
  let vad = listen(), set = opts.threshold;
  const asr = new sherpa.OnlineRecognizer({
    featConfig: { sampleRate: 16000, featureDim: 80 },
    modelConfig: { transducer: { encoder: f('encoder.onnx'), decoder: f('decoder.onnx'), joiner: f('joiner.onnx') }, tokens: f('tokens.txt'), numThreads: 2, provider: 'cpu', debug: 0 },
  });
  let stream: any;
  const feed = (samples: Float32Array) => { stream.acceptWaveform({ samples, sampleRate: 16000 }); while (asr.isReady(stream)) asr.decode(stream); return asr.getResult(stream).text as string; };
  return {
    detected: s => { if (set !== opts.threshold) { set = opts.threshold; vad = listen(); } vad.acceptWaveform(s); while (!vad.isEmpty()) vad.pop(); return vad.isDetected(); },
    begin: () => { stream = asr.createStream(); },
    feed,
    // The model looks ahead, so the last word only appears after a second of silence.
    end: () => { const t = feed(new Float32Array(16000)); stream = undefined; return t; },
  };
}

const token = randomBytes(24).toString('hex');
/** Optional parts: without their model files, speech still works, only without voice focus or noise removal. */
function optional<T>(make: () => T): T | null { try { return make(); } catch (e) { console.error((e as Error).message); return null; } }
const model = (n: string) => { const f = path.join(dir, n); if (!existsSync(f)) throw new Error(`${n} is missing`); return f; };
const extractor = optional(() => new (require('sherpa-onnx-node').SpeakerEmbeddingExtractor)({ model: model('speaker.onnx'), numThreads: 1, debug: 0, provider: 'cpu' }));
const print = (samples: Float32Array) => { if (!extractor) return null; const s = extractor.createStream(); s.acceptWaveform({ samples, sampleRate: 16000 }); s.inputFinished(); return extractor.isReady(s) ? new Float32Array(extractor.compute(s, false)) : null; };
const denoiser = optional((): Denoiser => { const make = () => new (require('sherpa-onnx-node').OnlineSpeechDenoiser)({ model: { gtcrn: { model: model('denoise.onnx') }, numThreads: 1, debug: 0, provider: 'cpu' } }); let d = make(); return { run: samples => d.run({ samples, sampleRate: 16000, enableExternalBuffer: false })?.samples ?? new Float32Array(0), reset: () => { d = make(); } }; });
const focus = new VoiceFocus(print), cleaner = new NoiseCleaner(denoiser);
let recognizer: Recognizer, segmenter: Segmenter;
try { recognizer = load(); } catch (e) { port.postMessage({ type: 'error', message: `Speech recognition could not start: ${(e as Error).message}` }); process.exit(1); }
segmenter = new Segmenter(recognizer, (e: VoiceEvent) => {
  if (e.type === 'learned') { const p = print(e.audio); port.postMessage(p ? { type: 'voiceprint', print: [...p] } : { type: 'voiceprint', print: null }); } else port.postMessage(e);
}, { focus, busy: () => opts.busy, early: () => opts.early && !opts.cloud, keepAudio: () => opts.cloud });

const good = (url = '') => { const t = new URL(url, 'ws://x').searchParams.get('token') ?? ''; return t.length === token.length && timingSafeEqual(Buffer.from(t), Buffer.from(token)); };
const wss = new WebSocketServer({ host: '127.0.0.1', port: 0, maxPayload: 64 * 1024, verifyClient: (i: any) => good(i.req.url) });
wss.on('listening', () => port.postMessage({ type: 'ready', port: (wss.address() as any).port, token }));
wss.on('connection', ws => {
  segmenter.reset();
  let rest = new Float32Array(0);
  ws.on('message', (data: Buffer, binary: boolean) => {
    if (!binary) { if (String(data) === 'finish') segmenter.finish(); return; }
    const n = data.length >> 1, all = new Float32Array(rest.length + n);
    all.set(rest);
    for (let i = 0; i < n; i++) all[rest.length + i] = data.readInt16LE(i * 2) / 32768;
    let o = 0;
    for (; o + 512 <= all.length; o += 512) for (const f of cleaner.push(all.slice(o, o + 512), segmenter.talking)) { focus.blurred = cleaner.active; segmenter.push(f.sound, f.raw); }
    rest = all.slice(o);
  });
  ws.on('close', () => segmenter.reset());
});
port.on('message', e => {
  if (e.data.learn) return segmenter.learn();
  Object.assign(opts, e.data);
  if (focus.mode !== opts.focus) focus.forget();
  focus.mode = opts.focus; focus.mine = opts.print ? Float32Array.from(opts.print) : null; cleaner.enabled = opts.clean;
});
