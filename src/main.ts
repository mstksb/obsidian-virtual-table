import { Component, MarkdownView, Menu, Notice, Plugin } from 'obsidian';
import type { Editor } from 'obsidian';
import { NoteNavigation } from './obsidian/note-navigation';
import { normalizeMarkdown } from './obsidian/source-note';
import type { SourceNote } from './obsidian/source-note';
import { VirtualTableView } from './obsidian/table-view';
import type { SourceSelection } from './source/position';
import { sourceSelection } from './source/rendered-selection';
import { includesSourceLine, parseTable } from './table/parse-table';
import type { TableSnapshot } from './table/table-data';

export default class VirtualTablePlugin extends Plugin {
  private get tableViewType(): string {
    return `${this.manifest.id}-table`;
  }

  override onload(): void {
    const viewType = this.tableViewType;
    const navigation = new NoteNavigation(this.app);
    this.registerView(
      viewType,
      (leaf) =>
        new VirtualTableView(leaf, viewType, (table, snapshot, selection) => {
          this.runJump(this.jumpToNote(table, navigation, { snapshot, selection }));
        }),
    );
    this.registerJumpMenus(navigation);

    this.addCommand({
      id: 'open-table',
      name: 'Open table at cursor',
      editorCallback: (editor, context) => {
        if (!context.file) return;
        const note: SourceNote = {
          file: context.file,
          originLeaf: context instanceof MarkdownView ? context.leaf : undefined,
        };
        void this.openTable(note, editor.getValue(), editor.getCursor('from').line).catch(
          (error: unknown) => {
            new Notice(error instanceof Error ? error.message : 'Could not open Virtual Table.');
          },
        );
      },
    });

    this.addCommand({
      id: 'jump-between-note-and-table',
      name: 'Jump between note and table',
      checkCallback: (checking) => {
        const workspace = this.app.workspace;
        const view =
          workspace.getActiveViewOfType(VirtualTableView) ??
          workspace.getActiveViewOfType(MarkdownView);
        if (!view) return false;
        if (!checking) {
          const jump =
            view instanceof VirtualTableView
              ? this.jumpToNote(view, navigation)
              : this.jumpToTable(view, navigation);
          this.runJump(jump);
        }
        return true;
      },
    });
  }

  private registerJumpMenus(navigation: NoteNavigation): void {
    const { workspace } = this.app;
    const clickedPositions = new WeakMap<Editor, SourceSelection>();
    this.registerNoteContextMenus(navigation, clickedPositions);
    this.registerEvent(
      workspace.on('editor-menu', (menu, editor, context) => {
        const note =
          context instanceof MarkdownView ? context : workspace.getActiveViewOfType(MarkdownView);
        if (
          !note?.file ||
          note.file !== context.file ||
          note.editor !== editor ||
          note.getMode() !== 'source'
        ) {
          return;
        }
        const clicked = clickedPositions.get(editor);
        clickedPositions.delete(editor);
        const selection =
          clicked ?? sourceSelection(editor.getCursor('from'), editor.getCursor('to'));
        this.addJumpToTableItem(() => menu, note, selection);
      }),
    );

    this.registerMarkdownPostProcessor((element, context) => {
      navigation.registerPreviewSection(element, context);
    });
  }

  private registerNoteContextMenus(
    navigation: NoteNavigation,
    clickedPositions: WeakMap<Editor, SourceSelection>,
  ): void {
    const { workspace } = this.app;
    const windows = new Map<Document, Component>();
    const watch = (doc: Document) => {
      if (windows.has(doc)) return;
      const resources = this.addChild(new Component());
      windows.set(doc, resources);
      resources.registerDomEvent(
        doc,
        'contextmenu',
        (event) => {
          const node = event.targetNode;
          const target =
            node?.nodeType === Node.ELEMENT_NODE ? (node as Element) : node?.parentElement;
          if (!target?.closest('.cm-editor, .markdown-preview-view')) return;
          const note = workspace
            .getLeavesOfType('markdown')
            .map(({ view }) => view)
            .find(
              (view): view is MarkdownView =>
                view instanceof MarkdownView && view.contentEl.contains(target),
            );
          if (!note?.file) return;
          if (note.getMode() === 'preview') {
            if (!note.previewMode.containerEl.contains(target)) return;
            const selection = navigation.contextSelectionInPreview(note, note.file, event);
            if (selection) this.addJumpToTableItem(() => Menu.forEvent(event), note, selection);
            return;
          }

          if (!target.closest('.cm-editor')) return;
          const { editor } = note;
          const selection = navigation.contextSelectionInEditor(editor, event);
          if (!selection) return;
          clickedPositions.set(editor, selection);
          doc.defaultView?.setTimeout(() => {
            if (clickedPositions.get(editor) === selection) clickedPositions.delete(editor);
          }, 0);
        },
        { capture: true },
      );
    };
    watch(activeDocument);
    workspace.iterateAllLeaves((leaf) => watch(leaf.getContainer().doc));
    this.registerEvent(workspace.on('window-open', (_container, win) => watch(win.document)));
    this.registerEvent(
      workspace.on('window-close', (_container, win) => {
        const resources = windows.get(win.document);
        if (!resources) return;
        this.removeChild(resources);
        windows.delete(win.document);
      }),
    );
  }

  private addJumpToTableItem(
    getMenu: () => Menu,
    note: MarkdownView,
    selection: SourceSelection,
  ): void {
    const file = note.file;
    if (!file) return;
    let snapshot: TableSnapshot | undefined;
    try {
      snapshot = this.tableAtSelection(note, selection);
    } catch {
      return;
    }
    if (!snapshot) return;
    const origin = snapshot;
    getMenu().addItem((item) =>
      item
        .setTitle('Jump to table')
        .setIcon('table')
        .onClick(() => {
          if (note.file !== file || this.readNoteMarkdown(note) !== origin.markdown) {
            new Notice('The note changed. Select a position again before jumping.');
            return;
          }
          this.runJump(
            this.revealTablePosition({ file, originLeaf: note.leaf }, origin, selection),
          );
        }),
    );
  }

  private runJump(jump: Promise<void>): void {
    void jump.catch((error: unknown) => {
      new Notice(
        error instanceof Error ? error.message : 'Could not jump between the note and table.',
      );
    });
  }

  private async openTable(source: SourceNote, text: string, line: number): Promise<void> {
    const markdown = normalizeMarkdown(text);
    const data = parseTable(markdown, line);
    if (!data) throw new Error('Place the cursor at or below the Virtual Table settings callout.');
    await this.createTable(source, { markdown, data });
  }

  private async createTable(
    source: SourceNote,
    snapshot: TableSnapshot,
  ): Promise<VirtualTableView> {
    const workspace = this.app.workspace;
    const leaf = workspace.getLeaf('tab');
    try {
      await leaf.setViewState({ type: this.tableViewType, active: true });
      await workspace.revealLeaf(leaf);
      const view = leaf.view;
      if (!(view instanceof VirtualTableView) || !(await view.replaceTable(source, snapshot))) {
        throw new Error('Could not open Virtual Table.');
      }
      return view;
    } catch (error) {
      leaf.detach();
      throw error;
    }
  }

  private async jumpToTable(note: MarkdownView, navigation: NoteNavigation): Promise<void> {
    if (!note.file) throw new Error('The source note could not be found.');
    const source: SourceNote = { file: note.file, originLeaf: note.leaf };
    const selection = navigation.selectionInNote(note, source.file);
    const snapshot = this.tableAtSelection(note, selection);
    if (!snapshot) throw new Error('The selection is outside the table data.');
    await this.revealTablePosition(source, snapshot, selection);
  }

  private readNoteMarkdown(note: MarkdownView): string {
    return normalizeMarkdown(
      note.getMode() === 'source' ? note.editor.getValue() : note.getViewData(),
    );
  }

  private tableAtSelection(
    note: MarkdownView,
    selection: SourceSelection,
  ): TableSnapshot | undefined {
    const markdown = this.readNoteMarkdown(note);
    const data = parseTable(markdown, selection.from.line);
    return data && includesSourceLine(data, selection.from.line) ? { markdown, data } : undefined;
  }

  private async revealTablePosition(
    source: SourceNote,
    snapshot: TableSnapshot,
    selection: SourceSelection,
  ): Promise<void> {
    const workspace = this.app.workspace;
    const existing = workspace
      .getLeavesOfType(this.tableViewType)
      .map((leaf) => leaf.view)
      .find(
        (view): view is VirtualTableView =>
          view instanceof VirtualTableView && view.displayedTable?.source.file === source.file,
      );
    const table = existing ?? (await this.createTable(source, snapshot));
    await workspace.revealLeaf(table.leaf);
    if (existing && !(await table.syncSource(source, snapshot))) return;
    const rendered = table.displayedTable;
    if (!rendered) return;
    if (rendered.snapshot.markdown !== snapshot.markdown) {
      throw new Error('The table was refreshed. Select a position again before jumping.');
    }
    workspace.setActiveLeaf(table.leaf, { focus: true });
    rendered.rendered.selection.jumpTo(selection);
  }

  private async jumpToNote(
    table: VirtualTableView,
    navigation: NoteNavigation,
    target?: { snapshot: TableSnapshot; selection: SourceSelection },
  ): Promise<void> {
    const displayed = table.displayedTable;
    if (!displayed) throw new Error('The source note could not be found.');
    if (target && displayed.snapshot !== target.snapshot) {
      throw new Error('The table was refreshed. Select a position again before jumping.');
    }
    const selection = target?.selection ?? displayed.rendered.selection.sourceSelection();
    const markdown = await table.readCurrentSource();
    if (table.displayedTable?.snapshot !== displayed.snapshot) {
      throw new Error('The table was refreshed. Select a position again before jumping.');
    }
    if (markdown !== displayed.snapshot.markdown) {
      if (await table.refreshTable()) {
        throw new Error(
          'The table reflects changes to the source note. Select a position again before jumping.',
        );
      }
      return;
    }

    const originLeaf = await navigation.jumpToNote(displayed.source, selection);
    table.rememberOrigin({ file: displayed.source.file, originLeaf });
  }
}
