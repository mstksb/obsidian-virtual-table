# Project instructions

## Maintaining this file

- Keep instructions specific to Virtual Table and update them when established project practices change.

## Project overview

- This directory contains the public source of Virtual Table, an Obsidian plugin in early development.

## Layout and documentation

- `src/main.ts` is the Obsidian entry point. Use the [README's document index](README.md#documentation-and-updates) to find and update the documents relevant to a change.

## Development conventions

- Use Node.js 24, the npm lockfile, and the TypeScript, ESLint, and Prettier settings in this directory.
- Write public documentation and user-facing text in English. Keep private project information and AI metadata out of published files.

## Build and validation

- Run `npm ci --ignore-scripts` to install dependencies and `npm run check` to check formatting, lint, types, and the build.
- The build writes to `dist/virtual-table/`. See [Development](docs/development.md) for local installation.

## Versions

- Keep `manifest.json`, `package.json`, the npm lockfile, and `versions.json` consistent when updating version or compatibility metadata.
