/* global console */
import { copyFileSync, mkdirSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'esbuild';

const __dirname = dirname(fileURLToPath(import.meta.url));
const rootDir = resolve(__dirname, '..');
const distDir = resolve(rootDir, 'dist');

mkdirSync(distDir, { recursive: true });

await build({
  entryPoints: [resolve(rootDir, 'src/main.ts')],
  outfile: resolve(distDir, 'main.cjs'),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  sourcemap: true,
  external: ['electron'],
});

await build({
  entryPoints: [resolve(rootDir, 'src/preload.ts')],
  outfile: resolve(distDir, 'preload.cjs'),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  sourcemap: true,
  external: ['electron'],
});

copyFileSync(resolve(rootDir, 'src/settings-ui.html'), resolve(distDir, 'settings-ui.html'));

console.log('[wall-desktop] Build concluído em dist/main.cjs, dist/preload.cjs e dist/settings-ui.html');
