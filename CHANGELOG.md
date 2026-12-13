# Changelog

## [Unreleased]

## [0.1.2]

### Added

- Link to GitHub Sponsors from the README and Obsidian's plugin details.

## [0.1.1]

### Added

- Add an annotated screenshot and four animated walkthroughs to the README covering table creation, navigation, column controls, and saving settings.

### Changed

- Reuse text matching when restoring a selection in a table cell, and skip heading parsing when saving column settings.
- Simplify column controls and the way the table tracks a save in progress. Existing Callouts, saved settings, and command IDs still work.

### Fixed

- Use the standard caret-position API to locate clicks in Reading View and table cells.
- Keep the sticky headings and columns tinted while declaring each background color once per CSS rule.

## [0.1.0]

### Added

- Generate tables from Markdown heading hierarchies and select columns by heading level and title pattern.
- Sort and filter rows, resize columns, and save table settings to the source note.
- Refresh a table from its source note, jump between table cells and note text, and preview images in cells.
