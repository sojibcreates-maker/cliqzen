import { build } from 'esbuild';
const common = { bundle: true, platform: 'node', target: 'node20', format: 'cjs', sourcemap: false, external: ['electron', 'uiohook-napi'], logLevel: 'info' };
await build({ ...common, entryPoints: ['electron/main.ts'], outfile: 'out/main/main.js' });
await build({ ...common, entryPoints: ['electron/preload.ts'], outfile: 'out/main/preload.js' });
await build({ ...common, entryPoints: ['electron/tinyasr-worker.ts'], outfile: 'out/main/tinyasr-worker.js' });
