import { MarkdownRenderer, Menu, Modal } from 'obsidian';
import type { App, Component } from 'obsidian';
import type { SourceSelection } from '../source/position';
import { ITEM_COLUMN, ROW_NUMBER_COLUMN, sameFilters, sameSort } from '../table/display-state';
import type { ColumnKey, TableDisplayState } from '../table/display-state';
import type { TableSnapshot } from '../table/table-data';
import { createColumnControls } from './table-controls';
import type { ColumnHeading } from './table-controls';
import { TableSelection } from './table-selection';
import type { TableLocation } from './table-selection';

export interface RenderedTable {
  readonly element: HTMLElement;
  readonly scroll: HTMLElement;
  readonly selection: TableSelection;
  readonly refreshButton: HTMLButtonElement;
  readonly saveColumnStateButton: HTMLButtonElement;
  readonly refreshStatus: HTMLElement;
  applyDisplayState(state: TableDisplayState): void;
}

interface TableRenderContext {
  readonly snapshot: TableSnapshot;
  readonly sourcePath: string;
  readonly document: Document;
  readonly resources: Component;
  readonly signal: AbortSignal;
}

/** Return a detached table. Check the signal before using resources after an async operation. */
export type RenderTable = (context: TableRenderContext) => Promise<RenderedTable>;

interface TableActions {
  updateDisplayState: (state: TableDisplayState) => void;
  refresh: () => void;
  saveColumnState: () => void;
  jumpToSourceNote: (selection: SourceSelection) => void;
}

export async function renderTable(
  app: App,
  { snapshot, sourcePath, document, resources, signal }: TableRenderContext,
  actions: TableActions,
): Promise<RenderedTable> {
  const { title, columns, rows, columnState, columnStateNeedsRewrite } = snapshot.data;
  const element = document.adoptNode(createDiv('virtual-table-view'));
  const toolbar = element.createDiv('virtual-table-toolbar');
  toolbar.createSpan({ cls: 'virtual-table-title', text: title });
  const refreshStatus = toolbar.createSpan({
    cls: 'virtual-table-status',
    attr: { role: 'status' },
  });
  const buttons = toolbar.createDiv('virtual-table-toolbar-buttons');
  const rowCount = buttons.createSpan({
    cls: ['virtual-table-status', 'virtual-table-row-count'],
    attr: { role: 'status' },
  });
  const refreshButton = buttons.createEl('button', {
    cls: 'virtual-table-refresh',
    text: 'Refresh',
    attr: { type: 'button' },
  });
  resources.registerDomEvent(refreshButton, 'click', () => actions.refresh());
  const saveColumnStateButton = buttons.createEl('button', {
    cls: 'virtual-table-save-column-state',
    text: 'Save state',
    attr: { type: 'button', disabled: '' },
  });
  resources.registerDomEvent(saveColumnStateButton, 'click', () => actions.saveColumnState());
  const clearButtons = toolbar.createDiv({
    cls: ['virtual-table-toolbar-buttons', 'virtual-table-clear-buttons'],
  });
  const clearWidthsButton = clearButtons.createEl('button', {
    text: 'Clear widths',
    attr: { type: 'button', disabled: '' },
  });
  const clearSortButton = clearButtons.createEl('button', {
    text: 'Clear sort',
    attr: { type: 'button', disabled: '' },
  });
  const clearFiltersButton = clearButtons.createEl('button', {
    text: 'Clear filters',
    attr: { type: 'button', disabled: '' },
  });
  const scroll = element.createDiv('virtual-table-scroll');

  const table = scroll.createEl('table', { attr: { 'aria-label': title } });
  const header = table.createEl('thead').createEl('tr');
  const columnTitles: { key: ColumnKey; path: readonly string[] }[] = [
    { key: ROW_NUMBER_COLUMN, path: ['#'] },
    { key: ITEM_COLUMN, path: ['Item'] },
    ...columns,
  ];
  const headings = columnTitles.map<ColumnHeading>(({ key, path }) => {
    const cell = header.createEl('th', { attr: { scope: 'col' } });
    const label = key === ROW_NUMBER_COLUMN ? 'row number' : path.join(' / ');
    const headingActions = cell.createDiv('virtual-table-heading-actions');
    const sortButton = headingActions.createEl('button', {
      cls: 'virtual-table-sort',
      attr: {
        type: 'button',
        'aria-label': `Sort by ${label}`,
        title: 'Shift-click to add a sort column',
      },
    });
    const title = sortButton.createSpan('virtual-table-sort-label');
    for (const segment of path) title.createSpan({ text: segment });
    return { key, label, cell, actions: headingActions, sortButton };
  });

  const body = table.createEl('tbody');
  const locations: TableLocation[] = [];
  for (const [index, row] of rows.entries()) {
    const tr = body.createEl('tr');
    const number = tr.createEl('td', { text: String(index + 1) });
    const heading = row.heading.position;
    const item = tr.createEl('th', {
      text: row.heading.title,
      attr: { scope: 'row' },
    });
    locations.push(
      {
        element: item,
        column: ITEM_COLUMN,
        source: { start: heading, text: row.heading.title },
        heading,
        endLine: heading.line + 1,
      },
      {
        element: number,
        column: ROW_NUMBER_COLUMN,
        source: { start: heading, text: '' },
        heading,
        endLine: heading.line + 1,
      },
    );
    for (const { key: column } of columns) {
      const cell = tr.createEl('td');
      for (const section of row.cells.get(column) ?? []) {
        const element = cell.createDiv('virtual-table-source-section');
        const heading = section.heading.position;
        locations.push({
          element,
          column,
          source: { start: { line: heading.line + 1, ch: 0 }, text: section.markdown },
          heading,
          endLine: section.endLine,
        });
        if (section.markdown.trim()) {
          await MarkdownRenderer.render(app, section.markdown, element, sourcePath, resources);
          signal.throwIfAborted();
        }
      }
    }
  }

  const applyColumnControls = createColumnControls(
    headings,
    body,
    toolbar,
    rowCount,
    scroll,
    resources,
    actions.updateDisplayState,
    columnState?.widths,
  );
  const columnKeys = new Set(headings.map(({ key }) => key));
  const savedSort = columnState?.sort.filter(({ column }) => columnKeys.has(column));
  const savedFilters = new Map(
    [...(columnState?.filters ?? [])].filter(([column]) => columnKeys.has(column)),
  );
  let displayState: TableDisplayState = { filters: new Map() };
  const applyDisplayState = (next: TableDisplayState) => {
    displayState = next;
    applyColumnControls(next);
    const saving = scroll.hasClass('is-saving-column-state');
    saveColumnStateButton.disabled =
      saving ||
      !(
        columnStateNeedsRewrite ||
        next.columnWidthChanges?.size ||
        !sameSort(next.sort, savedSort) ||
        !sameFilters(next.filters, savedFilters)
      );
    clearWidthsButton.disabled =
      saving ||
      !headings.some(({ key }) => {
        const change = next.columnWidthChanges?.get(key);
        return change === undefined ? columnState?.widths.has(key) : change !== null;
      });
    clearSortButton.disabled = saving || !next.sort?.length;
    clearFiltersButton.disabled = saving || !next.filters.size;
  };
  resources.registerDomEvent(clearWidthsButton, 'click', () => {
    const columnWidthChanges = new Map<ColumnKey, null>();
    for (const key of columnKeys) {
      if (columnState?.widths.has(key)) columnWidthChanges.set(key, null);
    }
    actions.updateDisplayState({ ...displayState, columnWidthChanges });
  });
  resources.registerDomEvent(clearSortButton, 'click', () => {
    actions.updateDisplayState({ ...displayState, sort: [] });
  });
  resources.registerDomEvent(clearFiltersButton, 'click', () => {
    actions.updateDisplayState({ ...displayState, filters: new Map() });
  });
  trackRowNumberWidth(table, resources);
  enableImagePreviews(app, body, resources);
  const selection = new TableSelection(scroll, locations, resources);
  resources.registerDomEvent(
    scroll,
    'contextmenu',
    (event) => {
      const source = selection.sourceSelectionAt(event);
      if (!source) return;
      Menu.forEvent(event).addItem((item) =>
        item
          .setTitle('Jump to source note')
          .setIcon('file-text')
          .onClick(() => actions.jumpToSourceNote(source)),
      );
    },
    { capture: true },
  );
  return {
    element,
    scroll,
    selection,
    refreshButton,
    saveColumnStateButton,
    refreshStatus,
    applyDisplayState,
  };
}

function enableImagePreviews(app: App, body: HTMLTableSectionElement, resources: Component): void {
  let preview: Modal | undefined;
  const imageSelector = '.virtual-table-source-section img';
  const imageType = body.ownerDocument.defaultView?.window.HTMLImageElement;

  const imageFromEvent = (event: Event): HTMLImageElement | undefined => {
    const target = event.target;
    return imageType && target instanceof imageType && target.matches(imageSelector)
      ? target
      : undefined;
  };
  const makeFocusable = (image: HTMLImageElement) => {
    image.tabIndex = 0;
    image.setAttribute('role', 'button');
    image.setAttribute('aria-label', image.alt ? `Enlarge ${image.alt}` : 'Enlarge image');
  };
  for (const image of body.querySelectorAll<HTMLImageElement>(imageSelector)) {
    makeFocusable(image);
  }
  resources.registerDomEvent(
    body,
    'load',
    (event) => {
      const image = imageFromEvent(event);
      if (image) makeFocusable(image);
    },
    { capture: true },
  );

  const openPreview = (event: MouseEvent | KeyboardEvent) => {
    const image = imageFromEvent(event);
    const src = image?.currentSrc || image?.src;
    if (!image || !src) return;
    event.preventDefault();
    event.stopPropagation();
    preview?.close();
    const modal = new Modal(app);
    preview = modal;
    modal.setTitle('Image preview');
    modal.modalEl.addClass('virtual-table-image-preview');
    modal.contentEl.createEl('img', { attr: { src, alt: image.alt } });
    modal.setCloseCallback(() => {
      modal.contentEl.empty();
      if (preview === modal) preview = undefined;
    });
    modal.open();
  };
  resources.registerDomEvent(body, 'click', openPreview, { capture: true });
  resources.registerDomEvent(body, 'keydown', (event) => {
    if (event.key === 'Enter' || event.key === ' ') openPreview(event);
  });
  resources.register(() => preview?.close());
}

function trackRowNumberWidth(table: HTMLTableElement, resources: Component): void {
  const numberHeader = table.tHead?.rows[0]?.cells[0];
  if (!numberHeader) return;

  const measure = () => {
    const width = numberHeader.getBoundingClientRect().width;
    table.style.setProperty('--virtual-table-number-width', `${width}px`);
  };
  const observer = new ResizeObserver(measure);
  observer.observe(numberHeader, { box: 'border-box' });
  resources.register(() => observer.disconnect());
}
