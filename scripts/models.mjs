// Downloads the offline speech models once.
import { execFileSync } from 'node:child_process';
import { copyFileSync, existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';

const base = 'https://github.com/k2-fsa/sherpa-onnx/releases/download/asr-models', name = 'sherpa-onnx-streaming-zipformer-en-kroko-2025-08-06', dir = 'models';
const files = ['encoder.onnx', 'decoder.onnx', 'joiner.onnx', 'tokens.txt'];
const get = async (url, to) => { const r = await fetch(url); if (!r.ok) throw new Error(`${url}: ${r.status}`); writeFileSync(to, Buffer.from(await r.arrayBuffer())); };
mkdirSync(dir, { recursive: true });
if (!existsSync(`${dir}/silero_vad.onnx`)) await get(`${base}/silero_vad.onnx`, `${dir}/silero_vad.onnx`);
if (!files.every(f => existsSync(`${dir}/${f}`))) {
  const tmp = mkdtempSync(path.join(tmpdir(), 'dive-'));
  console.log('Downloading the speech model (55 MB)…');
  await get(`${base}/${name}.tar.bz2`, path.join(tmp, 'm.tar.bz2'));
  execFileSync('tar', ['-xjf', 'm.tar.bz2'], { cwd: tmp }); // Windows 10+ includes tar
  for (const f of files) copyFileSync(path.join(tmp, name, f), `${dir}/${f}`);
  rmSync(tmp, { recursive: true });
}

// Who is speaking (3D-Speaker CAM++, 29 MB) and noise removal (GTCRN, 0.5 MB).
for (const [to, url] of [['speaker.onnx', 'speaker-recongition-models/3dspeaker_speech_campplus_sv_en_voxceleb_16k.onnx'], ['denoise.onnx', 'speech-enhancement-models/gtcrn_simple.onnx']])
  if (!existsSync(`${dir}/${to}`)) { console.log(`Downloading ${to}…`); await get(`https://github.com/k2-fsa/sherpa-onnx/releases/download/${url}`, `${dir}/${to}`); }
