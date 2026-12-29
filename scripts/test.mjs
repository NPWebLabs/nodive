import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
const names = ['unit', 'takeover', 'access'];
await build({ entryPoints: names.map(n => `src/tests/${n}.test.ts`), bundle: true, platform: 'node', format: 'esm', target: 'node22', packages: 'external', outdir: 'dist-test', outExtension: { '.js': '.mjs' }, logLevel: 'warning' });
process.exit(spawnSync(process.execPath, ['--test', '--test-timeout=20000', ...names.map(n => `dist-test/${n}.test.mjs`)], { stdio: 'inherit' }).status ?? 1);
