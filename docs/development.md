# Development

## Local build

Run the commands in this directory with Node.js 24 and npm.

```sh
npm ci --ignore-scripts
npm run check
```

`npm run check` checks formatting, lint, and types, then builds the plugin. Use `npm run build` to run only type checking and bundling.

## Local installation

Copy `main.js`, `manifest.json`, and `styles.css` from `dist/virtual-table/` into `.obsidian/plugins/virtual-table/` in a test vault. Open the vault in Obsidian and enable **Virtual Table** in **Settings → Community plugins**. See the [Obsidian plugin development guide](https://docs.obsidian.md/plugins/build).

## Version metadata

Keep `package.json`, `package-lock.json`, and `manifest.json` aligned when updating the plugin version. If the minimum Obsidian version changes, add a matching entry to `versions.json`. See the [Obsidian compatibility guidance](https://docs.obsidian.md/versions).
