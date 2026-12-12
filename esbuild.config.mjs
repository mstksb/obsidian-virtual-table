import { copyFile, mkdir, readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import manifest from './manifest.json' with { type: 'json' };
import packageMetadata from './package.json' with { type: 'json' };

const outputDir = `dist/${manifest.id}`;
const repository = packageMetadata.repository.url.replace(/\.git$/, '');
const license = await readFile(new URL('./LICENSE', import.meta.url), 'utf8');
const notice = [
  `/*! ${manifest.name} ${manifest.version}`,
  `Copyright (C) 2026 ${packageMetadata.author}`,
  `SPDX-License-Identifier: ${packageMetadata.license}`,
  `Corresponding source: ${repository}/tree/${manifest.version}`,
  '',
  `${license.endsWith('\n') ? license : `${license}\n`}*/`,
].join('\n');
const options = {
  entryPoints: ['src/main.ts'],
  outfile: `${outputDir}/main.js`,
  bundle: true,
  format: 'cjs',
  target: 'es2022',
  external: ['obsidian'],
  banner: { js: notice },
  minify: true,
  logLevel: 'info',
};

await mkdir(outputDir, { recursive: true });
await copyFile('manifest.json', `${outputDir}/manifest.json`);
await copyFile('styles.css', `${outputDir}/styles.css`);

await build(options);
