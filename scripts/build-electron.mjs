import esbuild from 'esbuild';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const __dirname = path.dirname(fileURLToPath(import.meta.url));
const rootDir = path.resolve(__dirname, '..');
const outDir = path.join(rootDir, 'dist-electron');

fs.mkdirSync(outDir, { recursive: true });

const sharedConfig = {
  bundle: true,
  platform: 'node',
  target: 'node20',
  format: 'cjs',
  sourcemap: true,
  external: [
    'electron',
    'electron-store',
    'electron-updater',
    'playwright-core',
    '@google/genai',
  ],
  alias: {
    '@shared': path.join(rootDir, 'src', 'shared'),
  },
  logLevel: 'info',
};

await Promise.all([
  esbuild.build({
    ...sharedConfig,
    entryPoints: [path.join(rootDir, 'electron', 'main.ts')],
    outfile: path.join(outDir, 'main.cjs'),
  }),
  esbuild.build({
    ...sharedConfig,
    entryPoints: [path.join(rootDir, 'electron', 'preload.ts')],
    outfile: path.join(outDir, 'preload.cjs'),
  }),
]);

console.log('[build:electron] Built main.cjs and preload.cjs');
