import { build } from 'esbuild';
import { cp, mkdir, rm } from 'node:fs/promises';

await rm('dist', { recursive: true, force: true });
await mkdir('dist/renderer', { recursive: true });
const node = { bundle: true, platform: 'node', format: 'cjs', target: 'node24', external: ['electron', 'uiohook-napi', 'sherpa-onnx-node', 'tesseract.js', 'electron-updater', '@nut-tree-fork/*', 'bufferutil', 'utf-8-validate'], logLevel: 'warning' };
await Promise.all([
  build({ ...node, entryPoints: { main: 'src/main/main.ts', 'voice-process': 'src/services/voice/voice-process.ts' }, outdir: 'dist' }),
  build({ ...node, entryPoints: { preload: 'src/preload/preload.ts' }, outdir: 'dist' }),
  build({ entryPoints: { app: 'src/renderer/scripts/app.js', overlay: 'src/renderer/scripts/overlay.js', microphone: 'src/renderer/scripts/microphone.js', control: 'src/renderer/scripts/control.js', 'control-style': 'src/renderer/styles/control.css', style: 'src/renderer/styles/app.css' }, outdir: 'dist/renderer', bundle: true, format: 'esm', target: 'chrome140', loader: { '.woff2': 'file' }, logLevel: 'warning' }),
  cp('src/renderer/index.html', 'dist/renderer/index.html'),
  cp('src/renderer/control.html', 'dist/renderer/control.html'),
  cp('src/renderer/overlay.html', 'dist/renderer/overlay.html'),
]);
