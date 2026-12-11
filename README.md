# Virtual Table

Virtual Table is an Obsidian plugin in early development. The current source builds an installable plugin shell. The scope of table functionality is still being defined.

## Build

Use Node.js 24 and npm:

```sh
npm ci --ignore-scripts
npm run check
```

The plugin has an initial compatibility setting of Obsidian 1.14.4 or later on desktop. Build output is written to `dist/virtual-table/`. See [Development](docs/development.md) for local installation.

## Documentation and updates

| Document                           | Purpose and when to update it                                                                                          |
| ---------------------------------- | ---------------------------------------------------------------------------------------------------------------------- |
| [README.md](README.md)             | Project overview and build entry point. Update when project status, build instructions, or documentation links change. |
| [Development](docs/development.md) | Build and local installation instructions. Update when commands or output paths change.                                |
| [Changelog](CHANGELOG.md)          | Public release history. Update when preparing a release.                                                               |
| [AGENTS.md](AGENTS.md)             | Project-specific contributor instructions. Update when development practices change.                                   |
