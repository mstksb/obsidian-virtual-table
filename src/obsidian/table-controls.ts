import { setIcon } from 'obsidian';
import type { Component } from 'obsidian';

import { MIN_COLUMN_WIDTH, sameSort } from '../table/display-state';
import type { ColumnFilter, ColumnKey, TableDisplayState, TableSort } from '../table/display-state';

export interface ColumnHeading {
  key: ColumnKey;
  label: string;
  cell: HTMLTableCellElement;
  actions: HTMLElement;
  sortButton: HTMLButtonElement;
}

const columnCollator = new Intl.Collator('ja', { numeric: true });
const filterLabels: Record<ColumnFilter['type'], string> = {
  text: 'Contains text',
  present: 'Has value',
  empty: 'Is empty',
};
const nonTextValue = [
  'img',
  'audio',
  'video',
  'iframe',
  'object',
  'embed',
  'canvas',
  'svg',
  'math',
  'input[type="checkbox"]',
  '.internal-embed[src]',
].join(', ');

function cellText(row: HTMLTableRowElement, column: number): string {
  return row.cells[column]?.textContent?.replace(/\s+/g, ' ').trim() ?? '';
}

function matchesFilter(row: HTMLTableRowElement, column: number, filter: ColumnFilter): boolean {
  const text = cellText(row, column);
  if (filter.type === 'text') return text.toLowerCase().includes(filter.text);

  const present = /[^\s\u200b]/u.test(text) || !!row.cells[column]?.querySelector(nonTextValue);
  return filter.type === 'present' ? present : !present;
}

function sortRows(
  body: HTMLTableSectionElement,
  rows: HTMLTableRowElement[],
  sorts: readonly { index: number; direction: TableSort['direction'] }[],
): void {
  const entries = rows.map((row, index) => ({
    row,
    index,
    values: sorts.map((sort) => cellText(row, sort.index)),
  }));
  entries.sort((left, right) => {
    for (const [index, { direction }] of sorts.entries()) {
      const leftText = left.values[index] ?? '';
      const rightText = right.values[index] ?? '';
      const blankOrder = Number(leftText === '') - Number(rightText === '');
      const order = direction === 'ascending' ? 1 : -1;
      const comparison = blankOrder || order * columnCollator.compare(leftText, rightText);
      if (comparison) return comparison;
    }
    return left.index - right.index;
  });
  for (const { row } of entries) body.append(row);
}

function createFilterButton(
  parent: HTMLElement,
  action: string,
  icon: string,
  label: string,
): HTMLButtonElement {
  const button = parent.createEl('button', {
    cls: ['clickable-icon', 'virtual-table-filter-button', `virtual-table-filter-${action}`],
    attr: { type: 'button', 'aria-label': label, title: label },
  });
  setIcon(button, icon);
  return button;
}

function addColumnResize(
  column: ColumnHeading,
  applyWidth: (width: number | null) => void,
  saveWidth: (width: number | null) => void,
  component: Component,
): (width: number | null) => void {
  const { cell } = column;
  const handle = cell.createSpan({
    cls: 'virtual-table-column-resize',
    attr: {
      'aria-hidden': 'true',
      title: `Resize ${column.label} (double-click for automatic width)`,
    },
  });
  let width: number | null = null;
  let drag: { id: number; x: number; startWidth: number; direction: number } | undefined;
  let pendingWidth: number | null = null;

  component.registerDomEvent(handle, 'pointerdown', (event) => {
    if (event.button !== 0 || drag) return;
    event.preventDefault();
    event.stopPropagation();
    handle.setPointerCapture(event.pointerId);
    handle.addClass('is-resizing');
    drag = {
      id: event.pointerId,
      x: event.clientX,
      startWidth: cell.getBoundingClientRect().width,
      direction: cell.win.getComputedStyle(cell).direction === 'rtl' ? -1 : 1,
    };
    pendingWidth = width;
  });
  component.registerDomEvent(handle, 'pointermove', (event) => {
    if (drag?.id !== event.pointerId) return;
    const delta = (event.clientX - drag.x) * drag.direction;
    pendingWidth = delta ? Math.max(MIN_COLUMN_WIDTH, Math.round(drag.startWidth + delta)) : width;
    applyWidth(pendingWidth);
  });
  component.registerDomEvent(handle, 'pointerup', (event) => {
    if (drag?.id !== event.pointerId) return;
    drag = undefined;
    handle.removeClass('is-resizing');
    if (pendingWidth !== width) saveWidth(pendingWidth);
  });
  component.registerDomEvent(handle, 'lostpointercapture', (event) => {
    if (drag?.id !== event.pointerId) return;
    drag = undefined;
    handle.removeClass('is-resizing');
    applyWidth(width);
  });
  component.registerDomEvent(handle, 'click', (event) => event.stopPropagation());
  component.registerDomEvent(handle, 'dblclick', (event) => {
    event.stopPropagation();
    saveWidth(null);
  });

  return (next) => {
    width = next;
    if (!drag) applyWidth(width);
  };
}

type FilterPopupColumn = Pick<ColumnHeading, 'key' | 'label'> & { open: HTMLButtonElement };

function createFilterPopup(
  host: HTMLElement,
  scroll: HTMLElement,
  component: Component,
  getFilter: (key: ColumnKey) => ColumnFilter | undefined,
  setFilter: (key: ColumnKey, filter?: ColumnFilter) => void,
) {
  const popup = host.createDiv({
    cls: 'virtual-table-filter-popup',
    attr: { popover: 'auto', role: 'dialog', 'aria-label': 'Column filter' },
  });
  const title = popup.createDiv();
  const label = popup.createEl('label');
  label.createSpan({ text: 'Condition' });
  const mode = label.createEl('select');
  for (const [value, text] of Object.entries(filterLabels)) {
    mode.createEl('option', { value, text });
  }
  const search = popup.createEl('input', {
    attr: {
      type: 'text',
      inputmode: 'search',
      'aria-label': 'Enter text to match',
      placeholder: 'Enter text to match',
    },
  });

  let editing: FilterPopupColumn | undefined;
  let editingEnabled = true;

  const positionPopup = () => {
    if (!editing || !popup.matches(':popover-open')) return;
    const anchor = editing.open.getBoundingClientRect();
    const viewport = popup.ownerDocument.documentElement;
    const left = Math.max(8, Math.min(anchor.left, viewport.clientWidth - popup.offsetWidth - 8));
    const below = anchor.bottom + 6;
    const above = anchor.top - popup.offsetHeight - 6;
    const top =
      below + popup.offsetHeight <= viewport.clientHeight - 8 ? below : Math.max(8, above);
    popup.style.left = `${left}px`;
    popup.style.top = `${top}px`;
  };

  const toggleFor = (heading: FilterPopupColumn) => {
    const alreadyOpen = popup.matches(':popover-open');
    if (alreadyOpen && editing === heading) {
      popup.hidePopover();
      return;
    }

    editing?.open.setAttribute('aria-expanded', 'false');
    editing = heading;
    title.setText(`Filter ${heading.label}`);
    const filter = getFilter(heading.key);
    editingEnabled = filter?.enabled ?? true;
    mode.value = filter?.type ?? 'text';
    search.value = filter?.type === 'text' ? filter.text : '';
    search.hidden = mode.value !== 'text';
    if (!alreadyOpen) popup.showPopover();
    heading.open.setAttribute('aria-expanded', 'true');
    positionPopup();
    if (search.hidden) {
      mode.focus();
    } else {
      search.focus();
      search.select();
    }
  };

  const applyEditingFilter = () => {
    if (!editing) return;
    const type = mode.value;
    const enabled = getFilter(editing.key)?.enabled ?? editingEnabled;
    editingEnabled = enabled;
    if (type === 'present' || type === 'empty') {
      setFilter(editing.key, { type, enabled });
    } else {
      const text = search.value.trim();
      setFilter(editing.key, text ? { type: 'text', text, enabled } : undefined);
    }
  };
  component.registerDomEvent(mode, 'change', () => {
    search.hidden = mode.value !== 'text';
    applyEditingFilter();
    if (!search.hidden) search.focus();
  });
  component.registerDomEvent(search, 'input', applyEditingFilter);
  component.registerDomEvent(popup, 'keydown', (event) => {
    if (event.key !== 'Escape' || event.isComposing) return;
    event.preventDefault();
    event.stopPropagation();
    popup.hidePopover();
    editing?.open.focus();
  });
  component.registerDomEvent(search, 'keydown', (event) => {
    if (event.key !== 'Enter' || event.isComposing) return;
    event.preventDefault();
    popup.hidePopover();
    editing?.open.focus();
  });
  component.registerDomEvent(popup, 'toggle', () => {
    if (popup.matches(':popover-open')) return;
    editing?.open.setAttribute('aria-expanded', 'false');
    editing = undefined;
  });
  component.registerDomEvent(scroll, 'scroll', positionPopup);
  component.registerDomEvent(scroll.win, 'resize', positionPopup);

  return {
    toggleFor,
    position: positionPopup,
    closeFor(heading: FilterPopupColumn) {
      if (editing === heading) popup.hidePopover();
    },
    setDisabled(disabled: boolean) {
      mode.disabled = disabled;
      search.disabled = disabled;
      if (disabled && popup.matches(':popover-open')) popup.hidePopover();
    },
  };
}

export function createColumnControls(
  columns: ColumnHeading[],
  body: HTMLTableSectionElement,
  host: HTMLElement,
  result: HTMLElement,
  scroll: HTMLElement,
  component: Component,
  updateState: (state: TableDisplayState) => void,
  savedWidths: ReadonlyMap<ColumnKey, number> | undefined,
): (state: TableDisplayState, saving: boolean) => void {
  const rows = Array.from(body.rows);
  let state: TableDisplayState = { filters: new Map() };
  let saving = false;
  const setFilter = (key: ColumnKey, filter?: ColumnFilter) => {
    const filters = new Map(state.filters);
    if (filter) filters.set(key, filter);
    else filters.delete(key);
    updateState({ ...state, filters });
  };

  const filterPopup = createFilterPopup(
    host,
    scroll,
    component,
    (key) => state.filters.get(key),
    setFilter,
  );

  const headings = columns.map((column, index) => {
    const property = `--virtual-table-width-${index}`;
    for (const cell of [column.cell, ...rows.map((row) => row.cells[index])]) {
      cell?.style.setProperty('--virtual-table-column-width', `var(${property})`);
    }
    const applyWidth = addColumnResize(
      column,
      (width) => {
        if (width === null) scroll.style.removeProperty(property);
        else scroll.style.setProperty(property, `${width}px`);
      },
      (width) => {
        if (saving) return;
        const columnWidthChanges = new Map(state.columnWidthChanges);
        if (width === (savedWidths?.get(column.key) ?? null)) columnWidthChanges.delete(column.key);
        else columnWidthChanges.set(column.key, width);
        updateState({ ...state, columnWidthChanges });
      },
      component,
    );
    const open = createFilterButton(
      column.actions,
      'open',
      'list-filter',
      `Filter ${column.label}`,
    );
    open.setAttribute('aria-haspopup', 'dialog');
    open.setAttribute('aria-expanded', 'false');
    const filterState = column.cell.createDiv('virtual-table-filter-state');
    const value = filterState.createSpan('virtual-table-filter-value');
    const toggle = createFilterButton(
      filterState,
      'toggle',
      'pause',
      `Pause filter for ${column.label}`,
    );
    const clear = createFilterButton(filterState, 'clear', 'x', `Clear filter for ${column.label}`);
    return { ...column, applyWidth, open, state: filterState, value, toggle, clear };
  });
  const applyFilters = () => {
    const active: { index: number; filter: ColumnFilter }[] = [];
    for (const [index, heading] of headings.entries()) {
      const filter = state.filters.get(heading.key);
      heading.state.hidden = !filter;
      heading.open.toggleClass('is-filtering', filter?.enabled ?? false);
      if (!filter) {
        heading.value.setText('');
        continue;
      }

      const value = filter.type === 'text' ? filter.text : filterLabels[filter.type];
      const text = filter.enabled ? value : `OFF · ${value}`;
      heading.state.toggleClass('is-paused', !filter.enabled);
      heading.value.setText(text);
      heading.value.setAttribute('title', text);
      const action = filter.enabled ? 'Pause' : 'Resume';
      const description = `${action} filter for ${heading.label}`;
      heading.toggle.setAttribute('aria-label', description);
      heading.toggle.setAttribute('title', description);
      heading.toggle.empty();
      setIcon(heading.toggle, filter.enabled ? 'pause' : 'play');
      if (filter.enabled) {
        active.push({
          index,
          filter: filter.type === 'text' ? { ...filter, text: filter.text.toLowerCase() } : filter,
        });
      }
    }

    let visible = 0;
    for (const row of rows) {
      const matches = active.every(({ index, filter }) => matchesFilter(row, index, filter));
      row.hidden = !matches;
      visible += Number(matches);
    }
    result.setText(active.length ? `${visible} / ${rows.length} rows` : `${rows.length} rows`);
    filterPopup.position();
  };

  for (const heading of headings) {
    component.registerDomEvent(heading.sortButton, 'click', (event) => {
      if (saving) return;
      const sort = [...(state.sort ?? [])];
      const index = sort.findIndex(({ column }) => column === heading.key);
      const direction = sort[index]?.direction;
      const next: TableSort = {
        column: heading.key,
        direction: direction === 'ascending' ? 'descending' : 'ascending',
      };
      if (!event.shiftKey) {
        updateState({ ...state, sort: direction === 'descending' ? [] : [next] });
        return;
      }
      if (index === -1) sort.push(next);
      else if (direction === 'descending') sort.splice(index, 1);
      else sort[index] = next;
      updateState({ ...state, sort });
    });
    component.registerDomEvent(heading.open, 'click', () => filterPopup.toggleFor(heading));
    component.registerDomEvent(heading.toggle, 'click', () => {
      const filter = state.filters.get(heading.key);
      if (!filter) return;
      setFilter(heading.key, { ...filter, enabled: !filter.enabled });
    });
    component.registerDomEvent(heading.clear, 'click', () => {
      setFilter(heading.key);
      filterPopup.closeFor(heading);
      heading.open.focus();
    });
  }

  return (next, isSaving) => {
    const previousSort = state.sort;
    state = next;
    saving = isSaving;
    filterPopup.setDisabled(saving);
    for (const heading of headings) {
      const change = state.columnWidthChanges?.get(heading.key);
      heading.applyWidth(change === undefined ? (savedWidths?.get(heading.key) ?? null) : change);
      heading.sortButton.disabled = saving;
      heading.open.disabled = saving;
      heading.toggle.disabled = saving;
      heading.clear.disabled = saving;
    }
    if (!sameSort(state.sort, previousSort)) {
      const ordering = state.sort ?? [];
      for (const heading of headings) {
        heading.cell.removeAttribute('aria-sort');
        heading.sortButton.removeAttribute('data-sort-indicator');
        heading.sortButton.removeAttribute('aria-description');
      }

      const sorts = ordering.flatMap(({ column, direction }, priority) => {
        const index = headings.findIndex(({ key }) => key === column);
        const heading = headings[index];
        if (!heading) return [];

        if (priority === 0) heading.cell.setAttribute('aria-sort', direction);
        const ascending = direction === 'ascending';
        const arrow = ascending ? '↑' : '↓';
        const description = ascending ? 'Ascending' : 'Descending';
        const multiple = ordering.length > 1;
        heading.sortButton.setAttribute(
          'data-sort-indicator',
          multiple ? `${arrow}${priority + 1}` : arrow,
        );
        heading.sortButton.setAttribute(
          'aria-description',
          multiple ? `${description} (priority ${priority + 1})` : description,
        );
        return [{ index, direction }];
      });
      if (sorts.length) sortRows(body, rows, sorts);
      else body.append(...rows);
    }
    applyFilters();
  };
}
