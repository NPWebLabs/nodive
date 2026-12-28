import { build } from 'esbuild';
import { spawnSync } from 'node:child_process';
await build({ entryPoints: ['src/tests/unit.test.ts'], bundle: true, platform: 'node', format: 'esm', target: 'node22', packages: 'external', outfile: 'dist-test/unit.test.mjs', logLevel: 'warning' });
process.exit(spawnSync(process.execPath, ['--test', '--test-timeout=20000', 'dist-test/unit.test.mjs'], { stdio: 'inherit' }).status ?? 1);
