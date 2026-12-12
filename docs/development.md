# Development

## Local build

Run the commands in this directory with Node.js 24 and npm.

```sh
npm ci --ignore-scripts
npm run check
```

`npm run check` checks formatting, validates release metadata, runs lint and automated tests, and builds the plugin. After the build, `npm run test:distribution` checks that all three runtime files are present, the manifest matches its source, and `main.js` contains the complete GPL license and tagged source link. Use `npm run build` to run type checking and bundling by themselves.

`npm run lint` applies Obsidian's ESLint rules to `src`, `package.json`, `manifest.json`, and `LICENSE`. The [GPL-3.0-only license](../LICENSE) is required for the check.

## Local installation

Copy `main.js`, `manifest.json`, and `styles.css` from `dist/virtual-table/` into `.obsidian/plugins/virtual-table/` in a test vault. Open the vault in Obsidian and enable **Virtual Table** in **Settings → Community plugins**. See the [Obsidian plugin development guide](https://docs.obsidian.md/plugins/build).

## Version metadata

Keep `package.json`, `package-lock.json`, and `manifest.json` aligned when updating the plugin version. If the minimum Obsidian version changes, add a matching entry to `versions.json`. See the [Obsidian compatibility guidance](https://docs.obsidian.md/versions).

## Release preparation

Use the source intended for release and record user-visible changes in the matching version section of [CHANGELOG.md](../CHANGELOG.md). Run the checks and generate the release notes.

```sh
npm run check
npm run release:check -- 0.1.0
npm run release:notes -- 0.1.0 dist/release-notes.md
```

Install the candidate build in a test vault. Use the [README example](../README.md#quick-start) to open a table, check sorting and filtering, save the table state, and jump between the table and the source note. Edit the note and use **Refresh** to check that the table updates. Inspect the changes to the source callout after using **Save state**.

## Release draft

GitHub Actions checks the public project. A pushed SemVer tag, such as `0.1.0`, starts the release workflow. The tag must match `manifest.json` and point to a commit reachable from `main`. The workflow checks and builds the tagged source, generates build provenance attestations for `main.js`, `manifest.json`, and `styles.css`, and creates a draft GitHub release with those three files.

Before publishing, download the draft attachments and compare their hashes to a verified build of the tagged source. Check that the draft notes match the corresponding changelog entry and that `main.js` includes the full GPL-3.0-only license text and the tagged source link. Obsidian installs the three runtime files, so `main.js` carries the license text to those installations.
