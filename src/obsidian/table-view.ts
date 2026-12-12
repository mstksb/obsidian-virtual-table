import { Component, ItemView, Notice } from 'obsidian';
import type { WorkspaceLeaf } from 'obsidian';
import type { SourceSelection } from '../source/position';
import { retainDisplayState, sameFilter, sameFilters, sameSort } from '../table/display-state';
import type { ColumnFilter, ColumnKey, TableDisplayState } from '../table/display-state';
import { parseTable } from '../table/parse-table';
import type { ParseTable, TableSnapshot } from '../table/table-data';
import { readSourceNote, saveColumnState } from './source-note';
import type { SourceNote } from './source-note';
import { renderTable } from './table-renderer';
import type { RenderedTable, RenderTable } from './table-renderer';

export interface DisplayedTable {
  readonly source: SourceNote;
  readonly snapshot: TableSnapshot;
  readonly displayState: TableDisplayState;
  readonly rendered: RenderedTable;
}

interface TableUpdate {
  readonly abort: AbortController;
  resources?: Component;
}

interface AttachedTable {
  current: DisplayedTable;
  readonly resources: Component;
}

export class VirtualTableView extends ItemView {
  private isOpen = false;
  private renderedTable?: AttachedTable;
  private pendingUpdate?: TableUpdate;
  private clearStatusTimer?: () => void;
  private savingColumnState = false;
  private readonly render: RenderTable = (context) =>
    renderTable(this.app, context, {
      updateDisplayState: (state) => this.updateDisplayState(state),
      refresh: () => void this.refreshFromToolbar(),
      saveColumnState: () => void this.saveColumnStateFromToolbar(),
      jumpToSourceNote: (selection) => this.jumpToSourceNote(this, context.snapshot, selection),
    });

  constructor(
    leaf: WorkspaceLeaf,
    private readonly viewType: string,
    private readonly jumpToSourceNote: (
      view: VirtualTableView,
      snapshot: TableSnapshot,
      selection: SourceSelection,
    ) => void,
  ) {
    super(leaf);
  }

  override getViewType(): string {
    return this.viewType;
  }

  override getDisplayText(): string {
    return 'Virtual Table';
  }

  override getIcon(): string {
    return 'table';
  }

  get displayedTable(): DisplayedTable | undefined {
    return this.renderedTable?.current;
  }

  /** Read the source for checks that do not replace the displayed table. */
  readCurrentSource(): Promise<string | undefined> {
    const source = this.displayedTable?.source;
    return source ? readSourceNote(this.app, source) : Promise.resolve(undefined);
  }

  updateDisplayState(state: TableDisplayState): void {
    const table = this.renderedTable;
    if (!table) {
      return;
    }

    const displayState = retainDisplayState(
      state,
      table.current.snapshot.data.columns.map(({ key }) => key),
    );
    table.current.rendered.applyDisplayState(displayState);
    table.current = { ...table.current, displayState };
  }

  /** Read and render the source as one update. Return false when the update is cancelled. */
  refreshTable(
    parse: ParseTable = parseTable,
    render: RenderTable = this.render,
  ): Promise<boolean> {
    const source = this.displayedTable?.source;
    if (!source) {
      return Promise.resolve(false);
    }

    return this.loadTable(
      source,
      async (signal) => {
        const markdown = await readSourceNote(this.app, source);
        signal.throwIfAborted();
        const data = parse(markdown);
        if (!data) {
          throw new Error('The source note has no Virtual Table settings.');
        }
        return { markdown, data };
      },
      render,
    );
  }

  /** Open the table using the snapshot captured at the starting position. */
  replaceTable(
    source: SourceNote,
    snapshot: TableSnapshot,
    render: RenderTable = this.render,
  ): Promise<boolean> {
    return this.loadTable(source, () => snapshot, render);
  }

  syncSource(source: SourceNote, snapshot: TableSnapshot): Promise<boolean> {
    const rendered = this.renderedTable;
    if (
      rendered?.current.source.file === source.file &&
      rendered.current.snapshot.markdown === snapshot.markdown
    ) {
      rendered.current = { ...rendered.current, source };
      return Promise.resolve(true);
    }
    return this.replaceTable(source, snapshot);
  }

  rememberOrigin(source: SourceNote): void {
    const rendered = this.renderedTable;
    if (rendered?.current.source.file === source.file) {
      rendered.current = { ...rendered.current, source };
    }
  }

  protected override onOpen(): Promise<void> {
    this.isOpen = true;
    this.contentEl.setText('Run "Open table at cursor" in the source note.');
    return super.onOpen();
  }

  protected override onClose(): Promise<void> {
    this.isOpen = false;
    this.clearStatusTimer?.();
    this.clearStatusTimer = undefined;
    const update = this.pendingUpdate;
    const table = this.renderedTable;
    this.pendingUpdate = undefined;
    this.renderedTable = undefined;
    this.contentEl.replaceChildren();
    this.cancelUpdate(update);
    if (table) {
      this.removeChild(table.resources);
    }
    return super.onClose();
  }

  private async refreshFromToolbar(): Promise<void> {
    const rendered = this.displayedTable?.rendered;
    if (!rendered || rendered.refreshButton.disabled) return;

    this.clearStatusTimer?.();
    this.clearStatusTimer = undefined;
    const { refreshButton, refreshStatus } = rendered;
    refreshButton.disabled = true;
    refreshStatus.setText('Refreshing…');
    try {
      if (await this.refreshTable()) {
        const status = this.displayedTable?.rendered.refreshStatus;
        if (status?.isConnected) {
          status.setText('Table refreshed.');
          const window = status.win;
          const timer = window.setTimeout(() => {
            status.setText('');
            this.clearStatusTimer = undefined;
          }, 1500);
          this.clearStatusTimer = () => window.clearTimeout(timer);
        }
      }
    } catch (error) {
      if (this.isOpen && refreshStatus.isConnected) {
        new Notice(error instanceof Error ? error.message : 'Could not refresh Virtual Table.');
      }
    } finally {
      refreshButton.disabled = false;
      refreshStatus.setText('');
    }
  }

  private async saveColumnStateFromToolbar(): Promise<void> {
    const current = this.displayedTable;
    if (!current || this.savingColumnState) return;

    const { saveColumnStateButton, refreshButton, scroll } = current.rendered;
    if (saveColumnStateButton.disabled || refreshButton.disabled) return;

    const { data } = current.snapshot;
    const baseline = retainDisplayState(
      data.columnState,
      data.columns.map(({ key }) => key),
    );
    const { filters, sort, columnWidthChanges } = current.displayState;
    const widthChanges = columnWidthChanges ?? new Map<ColumnKey, number | null>();
    const sortChange = sameSort(sort, baseline.sort) ? undefined : (sort ?? []);
    const filterChanges = new Map<ColumnKey, ColumnFilter | null>();
    for (const key of new Set([...filters.keys(), ...baseline.filters.keys()])) {
      const value = filters.get(key);
      if (!sameFilter(value, baseline.filters.get(key))) filterChanges.set(key, value ?? null);
    }

    this.savingColumnState = true;
    refreshButton.disabled = true;
    scroll.addClass('is-saving-column-state');
    let saved = false;
    try {
      current.rendered.applyDisplayState(current.displayState);
      await saveColumnState(
        this.app,
        current.source,
        data.title,
        widthChanges,
        sortChange,
        filterChanges,
      );
      saved = true;
      if (this.displayedTable?.source.file !== current.source.file) return;

      if (await this.refreshTable()) {
        const displayed = this.displayedTable;
        if (displayed?.source.file === current.source.file) {
          const remainingWidths = new Map(displayed.displayState.columnWidthChanges);
          for (const [column, width] of widthChanges) {
            if (remainingWidths.get(column) === width) remainingWidths.delete(column);
          }
          this.updateDisplayState({
            ...displayed.displayState,
            columnWidthChanges: remainingWidths,
          });
        }
      }
      if (this.isOpen) new Notice('Column state saved.');
    } catch (error) {
      if (this.isOpen) {
        const message = saved
          ? 'Column state saved, but the table could not be refreshed.'
          : 'Could not save the column state.';
        new Notice(error instanceof Error ? `${message}\n${error.message}` : message);
      }
    } finally {
      this.savingColumnState = false;
      scroll.removeClass('is-saving-column-state');
      refreshButton.disabled = false;
      const displayed = this.displayedTable;
      if (displayed?.rendered === current.rendered) {
        displayed.rendered.applyDisplayState(displayed.displayState);
      }
    }
  }

  private async loadTable(
    source: SourceNote,
    loadSnapshot: (signal: AbortSignal) => TableSnapshot | Promise<TableSnapshot>,
    render: RenderTable,
  ): Promise<boolean> {
    if (!this.isOpen) {
      return false;
    }

    const previousUpdate = this.pendingUpdate;
    const update: TableUpdate = { abort: new AbortController() };
    const { signal } = update.abort;
    // An abort handler can start another update synchronously. Keep the newest update.
    this.pendingUpdate = update;

    try {
      this.cancelUpdate(previousUpdate);
      if (this.pendingUpdate !== update) {
        return false;
      }

      const snapshot = await loadSnapshot(signal);
      if (this.pendingUpdate !== update) {
        return false;
      }

      const resources = this.addChild(new Component());
      update.resources = resources;
      const rendered = await render({
        snapshot,
        sourcePath: source.file.path,
        document: this.contentEl.ownerDocument,
        resources,
        signal,
      });
      if (this.pendingUpdate !== update || !this.contentEl.isConnected) {
        return false;
      }

      const previous = this.renderedTable;
      const columnKeys = snapshot.data.columns.map(({ key }) => key);
      const baseline = retainDisplayState(snapshot.data.columnState, columnKeys);
      const last = previous?.current.source.file === source.file ? previous.current : undefined;
      const lastState = last?.displayState;
      const lastBaseline = retainDisplayState(
        last?.snapshot.data.columnState,
        last?.snapshot.data.columns.map(({ key }) => key) ?? [],
      );
      const displayState = retainDisplayState(
        {
          ...lastState,
          sort: sameSort(lastState?.sort, lastBaseline.sort) ? baseline.sort : lastState?.sort,
          filters:
            lastState && !sameFilters(lastState.filters, lastBaseline.filters)
              ? lastState.filters
              : baseline.filters,
        },
        columnKeys,
      );
      rendered.applyDisplayState(displayState);
      if (this.pendingUpdate !== update || !this.contentEl.isConnected) {
        return false;
      }

      // Transfer ownership first so connection callbacks can close and dispose of the new table.
      update.resources = undefined;
      this.attachTable({ current: { source, snapshot, displayState, rendered }, resources });
      return this.pendingUpdate === update;
    } catch (error) {
      if (this.pendingUpdate === update) {
        this.cancelUpdate(update);
      }
      if (this.pendingUpdate !== update) {
        return false;
      }
      throw error;
    } finally {
      if (this.pendingUpdate === update) {
        this.pendingUpdate = undefined;
        if (update.resources) {
          this.cancelUpdate(update);
        }
      }
    }
  }

  private attachTable(table: AttachedTable): void {
    const previous = this.renderedTable;
    const previousScroll =
      previous?.current.source.file === table.current.source.file
        ? previous.current.rendered.scroll
        : undefined;
    const top = previousScroll?.scrollTop;
    const left = previousScroll?.scrollLeft;
    this.renderedTable = table;
    try {
      this.contentEl.replaceChildren(table.current.rendered.element);
    } catch (error) {
      if (this.renderedTable === table) {
        this.renderedTable = previous;
        this.removeChild(table.resources);
      } else if (previous) {
        this.removeChild(previous.resources);
      }
      throw error;
    }
    if (previous) {
      this.removeChild(previous.resources);
    }
    if (this.renderedTable === table && top !== undefined && left !== undefined) {
      table.current.rendered.scroll.scrollTo({ top, left, behavior: 'instant' });
    }
  }

  private cancelUpdate(update: TableUpdate | undefined): void {
    if (!update) {
      return;
    }

    const { resources } = update;
    update.resources = undefined;
    update.abort.abort();
    if (resources) {
      this.removeChild(resources);
    }
  }
}
