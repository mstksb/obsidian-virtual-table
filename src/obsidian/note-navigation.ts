import { MarkdownView } from 'obsidian';
import type { App, Editor, MarkdownPostProcessorContext, TFile, WorkspaceLeaf } from 'obsidian';
import type { SourcePosition, SourceSelection } from '../source/position';
import {
  centerRenderedRange,
  comparePositions,
  endOfSource,
  positionFromSelection,
  readTextSelection,
  renderedPointAt,
  setRenderedSelection,
  sourceSelection,
} from '../source/rendered-selection';
import type { SelectionPoint, SourceText, TextSelection } from '../source/rendered-selection';
import type { SourceNote } from './source-note';

interface EditorWithCodeMirror extends Editor {
  readonly cm?: { posAtCoords?: (coords: { x: number; y: number }) => number | null };
}

export class NoteNavigation {
  private readonly previewSections = new WeakMap<HTMLElement, MarkdownPostProcessorContext>();

  constructor(private readonly app: App) {}

  registerPreviewSection(element: HTMLElement, context: MarkdownPostProcessorContext): void {
    this.previewSections.set(element, context);
  }

  async jumpToNote(
    { file, originLeaf }: SourceNote,
    { from, to }: SourceSelection,
  ): Promise<WorkspaceLeaf> {
    const workspace = this.app.workspace;
    const matchingLeaves = workspace
      .getLeavesOfType('markdown')
      .filter((leaf) => leaf.view instanceof MarkdownView && leaf.view.file === file);
    const existing =
      originLeaf && matchingLeaves.includes(originLeaf) ? originLeaf : matchingLeaves[0];
    const leaf = existing ?? workspace.getLeaf('tab');
    if (!existing) await leaf.openFile(file, { active: true, state: { mode: 'source' } });
    await workspace.revealLeaf(leaf);
    workspace.setActiveLeaf(leaf, { focus: true });
    const view = leaf.view;
    if (!(view instanceof MarkdownView) || view.file !== file) {
      throw new Error('Could not open the source note.');
    }

    if (view.getMode() === 'preview') {
      leaf.setEphemeralState({ focus: true });
      await this.selectInPreview(view, file, from, to);
    } else {
      if (to) view.editor.setSelection(from, to);
      else view.editor.setCursor(from);
      view.editor.focus();
      view.editor.scrollIntoView({ from, to: to ?? from }, true);
    }
    return leaf;
  }

  selectionInNote(view: MarkdownView, file: TFile): SourceSelection {
    if (view.getMode() === 'source') {
      return sourceSelection(view.editor.getCursor('from'), view.editor.getCursor('to'));
    }

    const preview = view.previewMode.containerEl;
    const selection = readTextSelection(preview);
    if (!selection) throw new Error('Select text in the note before jumping to the table.');
    const source = this.previewSelection(preview, file, selection);
    if (!source) throw new Error('The selection starts outside the table data.');
    return source;
  }

  contextSelectionInEditor(editor: Editor, event: MouseEvent): SourceSelection | undefined {
    const cm = (editor as EditorWithCodeMirror).cm;
    const offset = cm?.posAtCoords?.({ x: event.clientX, y: event.clientY });
    if (offset === null || offset === undefined) return;
    const point = editor.offsetToPos(offset);
    const from = editor.getCursor('from');
    const to = editor.getCursor('to');
    return comparePositions(from, point) <= 0 && comparePositions(point, to) <= 0
      ? sourceSelection(from, to)
      : { from: point };
  }

  contextSelectionInPreview(
    view: MarkdownView,
    file: TFile,
    event: MouseEvent,
  ): SourceSelection | undefined {
    const preview = view.previewMode.containerEl;
    const selection = readTextSelection(preview, event);
    if (selection) return this.previewSelection(preview, file, selection);

    const range = preview.ownerDocument.caretRangeFromPoint(event.clientX, event.clientY);
    if (!range || !preview.contains(range.startContainer)) return;
    const from = this.previewSourcePosition(
      preview,
      file,
      { node: range.startContainer, offset: range.startOffset },
      'start',
    );
    return from && { from };
  }

  private previewSelection(
    preview: HTMLElement,
    file: TFile,
    selection: TextSelection,
  ): SourceSelection | undefined {
    const from = this.previewSourcePosition(preview, file, selection.start, 'start');
    return (
      from && sourceSelection(from, this.previewSourcePosition(preview, file, selection.end, 'end'))
    );
  }

  private previewSource(element: HTMLElement, file: TFile, line?: number): SourceText | undefined {
    const context = this.previewSections.get(element);
    if (context?.sourcePath !== file.path) return;
    const section = context.getSectionInfo(element);
    if (!section || (line !== undefined && (line < section.lineStart || line > section.lineEnd)))
      return;
    const start = { line: section.lineStart, ch: 0 };
    const text = section.text
      .split(/\r?\n/)
      .slice(section.lineStart, section.lineEnd + 1)
      .join('\n');
    return { start, text };
  }

  private previewSourcePosition(
    preview: HTMLElement,
    file: TFile,
    point: SelectionPoint,
    edge: 'start' | 'end',
  ): SourcePosition | undefined {
    for (
      let element = point.node.parentElement;
      element && preview.contains(element);
      element = element.parentElement
    ) {
      const source = this.previewSource(element, file);
      if (!source) continue;
      return (
        positionFromSelection(element, point, source, edge) ??
        (edge === 'end' ? endOfSource(source) : source.start)
      );
    }
    return undefined;
  }

  private async selectInPreview(
    view: MarkdownView,
    file: TFile,
    from: SourcePosition,
    to?: SourcePosition,
  ): Promise<void> {
    const preview = view.previewMode.containerEl;
    const scroll = preview.querySelector<HTMLElement>('.markdown-preview-view') ?? preview;
    const nextFrame = () =>
      new Promise<void>((resolve) => preview.win.requestAnimationFrame(() => resolve()));

    let deadline = performance.now() + 1500;
    let startPlaced = false;
    while (performance.now() < deadline) {
      await nextFrame();
      if (
        this.app.workspace.getActiveViewOfType(MarkdownView) !== view ||
        view.getMode() !== 'preview' ||
        view.file !== file
      )
        return;
      let start: SelectionPoint | undefined;
      let end: SelectionPoint | undefined;
      let section: HTMLElement | undefined;
      for (const element of preview.querySelectorAll<HTMLElement>('*')) {
        if (!start) {
          const source = this.previewSource(element, file, from.line);
          if (source) {
            section = element;
            start = renderedPointAt(element, source, from, 'start');
          }
        }
        if (!end && to) {
          const source = this.previewSource(element, file, to.line);
          if (source) end = renderedPointAt(element, source, to, 'end');
        }
        if (start && (end || !to)) break;
      }

      if (!section) {
        view.previewMode.applyScroll(from.line);
        continue;
      }
      if (!start) {
        centerRenderedRange(scroll, section, false);
        return;
      }
      if (end || !to || !startPlaced) {
        const range = setRenderedSelection(start, end ?? start);
        const target = range ?? section;
        centerRenderedRange(scroll, target, false);
        await nextFrame();
        const rect = target.getClientRects()[0] ?? target.getBoundingClientRect();
        const viewport = scroll.getBoundingClientRect();
        if (!start.node.isConnected || rect.bottom <= viewport.top || rect.top >= viewport.bottom) {
          continue;
        }
        if (end || !to) return;
        startPlaced = true;
        deadline = performance.now() + 250;
      }
    }
    if (!startPlaced) throw new Error('Could not show the target line in Reading view.');
  }
}
