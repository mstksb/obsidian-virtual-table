import { copyFile, mkdir } from 'node:fs/promises';
import { build } from 'esbuild';
import manifest from './manifest.json' with { type: 'json' };

const outputDir = `dist/${manifest.id}`;
const options = {
  entryPoints: ['src/main.ts'],
  outfile: `${outputDir}/main.js`,
  bundle: true,
  format: 'cjs',
  target: 'es2022',
  external: ['obsidian'],
  minify: true,
  logLevel: 'info',
};

await mkdir(outputDir, { recursive: true });
await copyFile('manifest.json', `${outputDir}/manifest.json`);
await copyFile('styles.css', `${outputDir}/styles.css`);

await build(options);
