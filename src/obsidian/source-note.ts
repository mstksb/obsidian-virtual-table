import { MarkdownView } from 'obsidian';
import type { App, TFile, WorkspaceLeaf } from 'obsidian';
import type { ColumnFilter, ColumnKey, TableSort } from '../table/display-state';
import { editColumnState } from '../table/parse-table';

export interface SourceNote {
  readonly file: TFile;
  readonly originLeaf?: WorkspaceLeaf;
}

function getEditingView(leaf: WorkspaceLeaf, file: TFile): MarkdownView | undefined {
  const view = leaf.view;
  if (view instanceof MarkdownView && view.file === file && view.getMode() === 'source') {
    return view;
  }
  return undefined;
}

export function normalizeMarkdown(markdown: string): string {
  return markdown.replaceAll('\r\n', '\n');
}

function findEditingView(app: App, note: SourceNote): MarkdownView | undefined {
  const { file, originLeaf } = note;

  // Prefer the editor from which the table was opened when it still shows the source note.
  const markdownLeaves = app.workspace.getLeavesOfType('markdown');
  if (originLeaf && markdownLeaves.includes(originLeaf)) {
    const origin = getEditingView(originLeaf, file);
    if (origin) {
      return origin;
    }
  }

  for (const leaf of markdownLeaves) {
    const view = getEditingView(leaf, file);
    if (view) {
      return view;
    }
  }
  return undefined;
}

export async function readSourceNote(app: App, note: SourceNote): Promise<string> {
  const { file } = note;
  if (app.vault.getFileByPath(file.path) !== file) {
    throw new Error('The source note could not be found.');
  }
  const view = findEditingView(app, note);
  return normalizeMarkdown(view ? view.editor.getValue() : await app.vault.read(file));
}

export async function saveColumnState(
  app: App,
  note: SourceNote,
  title: string,
  widthChanges: ReadonlyMap<ColumnKey, number | null>,
  sortChange: readonly TableSort[] | undefined,
  filterChanges: ReadonlyMap<ColumnKey, ColumnFilter | null>,
): Promise<void> {
  const { file } = note;
  if (app.vault.getFileByPath(file.path) !== file) {
    throw new Error('The source note could not be found.');
  }

  const view = findEditingView(app, note);
  if (view) {
    const { editor } = view;
    const edit = editColumnState(editor.getValue(), title, widthChanges, sortChange, filterChanges);
    if (edit) {
      editor.replaceRange(edit.text, editor.offsetToPos(edit.from), editor.offsetToPos(edit.to));
      view.requestSave();
    }
    return;
  }

  await app.vault.process(file, (markdown) => {
    if (findEditingView(app, note)) {
      throw new Error('The source note was opened for editing. Save the column state again.');
    }
    const edit = editColumnState(markdown, title, widthChanges, sortChange, filterChanges);
    return edit ? markdown.slice(0, edit.from) + edit.text + markdown.slice(edit.to) : markdown;
  });
}
