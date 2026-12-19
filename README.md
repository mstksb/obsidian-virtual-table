# Virtual Table

![A room comparison note on the left and its table on the right. Red boxes and an arrow connect the Cedar room details to the matching cell.](assets/demos/note-and-table.png)

Virtual Table turns Markdown headings and their contents into an interactive table in Obsidian. Use it to compare entries in a note, then jump from a table cell back to the source text.

> **Beta.** Releases may introduce backward-incompatible changes to the Markdown structure and saved Callout settings used by Virtual Table. Existing notes or settings may require manual migration when updating.

## See it in action

### Turn repeated headings into a table

In this note, each `##` heading starts a room row. The repeated `###` headings become the **Details**, **Capacity**, and **Rate** columns. Run **Open table at cursor** to see the same lists, bold text, and internal links inside the cells.

![Repeated room headings become rows and columns, with Markdown formatting preserved in the cells](assets/demos/headings-to-table.gif)

### Jump between the note and the table

Right-click text in the note and choose **Jump to table** to find its cell. In the table, choose **Jump to source note** to return to the matching text. The note and the table can stay open side by side in Obsidian.

![The Whiteboard text is selected in the note and the corresponding table cell is outlined during a round trip](assets/demos/jump-between-note-and-table.gif)

### Sort, filter, and resize columns

Click **Capacity** to sort rooms by size. Open the **Details** filter and enter `projector` to show only matching rooms. Drag the right edge of **Details** to give the text more room.

![Sorting by capacity, filtering for projector, and widening the Details column](assets/demos/sort-filter-resize.gif)

### Save the table settings in the note

Click **Save state** to write the current widths, sort order, and filters into the note's `ColumnState` block. Open the table again to restore those settings.

![Saving settings writes a ColumnState block to the note. Reopening the table restores the width, sort order, and filter.](assets/demos/save-state-in-note.gif)

## Requirements

Desktop Obsidian 1.14.4 or later.

## Installation

To install a local build, place `main.js`, `manifest.json`, and `styles.css` in `<vault>/.obsidian/plugins/virtual-table/`. Enable **Virtual Table** under **Settings → Community plugins**. After replacing an installed build, disable and re-enable the plugin. See [Development](docs/development.md) for local build instructions.

## Quick start

Copy this example into a Markdown note.

```markdown
> [!vt-Room-comparison]-
>
> - ItemHeaderIdentification: easy
>   - HeaderLevel: 2
> - ColumnIdentification: level-glob
>   - 3:*
>   - 4:Price*

## Meeting room

### Details

Whiteboard and projector.

#### Price

$20 per hour

### Capacity

12 people

## Reading room

### Details

Quiet room with individual desks.

### Capacity

8 people
```

In editing mode, place the cursor at or below the `vt-` callout and run **Open table at cursor** from the command palette. The table opens in a separate tab.

## Configure rows and columns

- The first `vt-` callout defines a table for the rest of the note. Use a name without spaces after `vt-`.
- `HeaderLevel` selects the heading level that starts each row. In the example, each level-two heading is an item.
- `ColumnIdentification: level-glob` selects headings by level and title. Each rule has the form `level:pattern`, where `*` matches any number of characters. Matching is case-sensitive, and a heading qualifies if it matches any of the rules. To include every heading one level below an item, omit `ColumnIdentification`.
- A column is identified by its full heading path within an item. The example has a **Details → Price** column because **Price** is nested under **Details**. The corresponding cell is empty for the reading room.

## Use the table

- Click a column title to cycle through ascending, descending, and unsorted. Shift-click to add a lower-priority sort column. Drag the right edge of a column heading to change its width, or double-click the edge to restore automatic width.
- Use the filter button in a column heading to choose **Contains text**, **Has value**, or **Is empty**. When multiple filters are active, rows must match all of them.
- Click **Refresh** to read the source note again, including unsaved edits when the note is open in editing mode. Click **Save state** to write column widths, sort order, and filters back to the source callout under `ColumnState`. The table restores those settings when opened again. The clear buttons reset the table view. Click **Save state** afterward to persist the reset.
- Right-click a source location and choose **Jump to table**, or right-click a table cell and choose **Jump to source note**. The **Jump between note and table** command is also available.
- Click a cell image to open a larger preview. Press Esc to close it. Remote images embedded in a note may be loaded when Obsidian displays them in the table or preview.

## Support development

If you find this plugin useful, you can [support its development on GitHub Sponsors](https://github.com/sponsors/mstksb).

## License

Virtual Table is licensed under `GPL-3.0-only`. See [LICENSE](LICENSE) for the full terms. Release builds carry the license text and a link to the tagged source in `main.js`.

## Documentation and updates

Before changing the project, check the documents below that relate to the change. Find the relevant sections by their headings instead of reading each document in full, and widen the scope when a review or an impact check needs more context.

| Document                           | Purpose and when to update it                                                                             |
| ---------------------------------- | --------------------------------------------------------------------------------------------------------- |
| [README.md](README.md)             | Installation, quick start, and usage. Update when plugin behavior or setup changes.                       |
| [Development](docs/development.md) | Build, verification, and release procedures. Update when commands, output paths, or release steps change. |
| [Changelog](CHANGELOG.md)          | User-visible changes and release notes. Update before preparing a release.                                |
| [AGENTS.md](AGENTS.md)             | Project-specific contributor instructions. Update when development practices change.                      |
