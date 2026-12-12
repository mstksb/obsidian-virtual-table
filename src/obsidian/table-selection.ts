import type { Component } from 'obsidian';
import { ITEM_COLUMN, ROW_NUMBER_COLUMN } from '../table/display-state';
import type { ColumnKey } from '../table/display-state';
import type { SourcePosition, SourceSelection } from '../source/position';
import {
  centerRenderedRange,
  comparePositions,
  endOfSource,
  positionFromSelection,
  readTextSelection,
  selectSourceRange,
  sourceSelection,
} from '../source/rendered-selection';
import type { SelectionPoint, SourceText, TextSelection } from '../source/rendered-selection';

export interface TableLocation {
  readonly element: HTMLElement;
  readonly column: ColumnKey;
  readonly source: SourceText;
  readonly heading: SourcePosition;
  readonly endLine: number;
}

interface TableJumpTarget {
  location: TableLocation;
  selection: SourceSelection;
}

export class TableSelection {
  private jumpTarget?: TableJumpTarget;

  constructor(
    private readonly scroll: HTMLElement,
    private readonly locations: readonly TableLocation[],
    resources: Component,
  ) {
    resources.registerDomEvent(scroll.ownerDocument, 'selectionchange', () => {
      const selection = readTextSelection(scroll);
      const target = selection && this.jumpTargetFromSelection(selection);
      if (target) this.setJumpTarget(target);
    });
    resources.registerDomEvent(scroll, 'click', (event) => this.selectCellAtClick(event));
  }

  jumpTo({ from, to }: SourceSelection): void {
    const location = this.locations.find(
      ({ heading, endLine }) => from.line >= heading.line && from.line < endLine,
    );
    if (!location) throw new Error('The selection is outside the table data.');
    if (location.element.closest('tr')?.hidden)
      throw new Error('The matching row is hidden by a filter.');

    const limit = endOfSource(location.source);
    const selection = sourceSelection(from, to && comparePositions(to, limit) > 0 ? limit : to);
    this.setJumpTarget({ location, selection });
    location.element.setAttribute('tabindex', '-1');
    location.element.focus({ preventScroll: true });
    const range = selectSourceRange(location.element, location.source, selection);
    const inline = location.column !== ROW_NUMBER_COLUMN && location.column !== ITEM_COLUMN;
    centerRenderedRange(this.scroll, range ?? location.element, inline);
  }

  sourceSelection(): SourceSelection {
    const selection = readTextSelection(this.scroll);
    if (selection) {
      const target = this.jumpTargetFromSelection(selection);
      if (!target) throw new Error('The selection starts outside the table cells.');
      this.setJumpTarget(target);
    }
    if (!this.jumpTarget) throw new Error('Click a table cell or select text in the table.');
    if (this.jumpTarget.location.element.closest('tr')?.hidden) {
      throw new Error('The selected row is hidden by a filter.');
    }
    return this.jumpTarget.selection;
  }

  sourceSelectionAt(event: MouseEvent): SourceSelection | undefined {
    const hit = this.cellAtClick(event);
    if (!hit) return;
    const clicked = this.jumpTargetFromClick(event, hit);
    if (!clicked) return;

    const selection = readTextSelection(this.scroll, event);
    const target = (selection && this.jumpTargetFromSelection(selection)) ?? clicked;
    if (target.location.element.closest('tr')?.hidden) return;
    return target.selection;
  }

  private jumpTargetFromSelection({ start, end }: TextSelection): TableJumpTarget | undefined {
    const target = this.jumpTargetFromPoint(start, 'start');
    if (!target) return;
    const {
      location,
      selection: { from },
    } = target;
    const last = this.jumpTargetFromPoint(end, 'end');
    const limit = endOfSource(location.source);
    const to = last?.selection.from ?? limit;
    const selection = sourceSelection(
      from,
      last?.location !== location && comparePositions(to, from) <= 0 ? limit : to,
    );
    return { location, selection };
  }

  private jumpTargetFromPoint(
    point: SelectionPoint,
    edge: 'start' | 'end',
  ): TableJumpTarget | undefined {
    const location = this.locations.find(({ element }) => element.contains(point.node));
    if (!location) return;
    const position =
      positionFromSelection(location.element, point, location.source, edge) ??
      (edge === 'end' ? endOfSource(location.source) : location.heading);
    return { location, selection: { from: position } };
  }

  private setJumpTarget(target?: TableJumpTarget): void {
    const previousCell = this.jumpTarget?.location.element.closest('th, td');
    const nextCell = target?.location.element.closest('th, td');
    if (previousCell !== nextCell) {
      previousCell?.classList.remove('virtual-table-jump-target');
      nextCell?.classList.add('virtual-table-jump-target');
    }
    this.jumpTarget = target;
  }

  private selectCellAtClick(event: MouseEvent): void {
    const selection = readTextSelection(this.scroll);
    if (selection) {
      this.setJumpTarget(this.jumpTargetFromSelection(selection));
      return;
    }

    const hit = this.cellAtClick(event);
    if (hit) this.setJumpTarget(this.jumpTargetFromClick(event, hit));
  }

  private cellAtClick(event: MouseEvent): { element: Element; cell: Element } | undefined {
    const node = event.targetNode;
    const element = node?.nodeType === Node.ELEMENT_NODE ? (node as Element) : node?.parentElement;
    const cell = element?.closest('td, th[scope="row"]');
    if (!cell || !element) return;
    return { element, cell };
  }

  private jumpTargetFromClick(
    event: MouseEvent,
    { element, cell }: { element: Element; cell: Element },
  ): TableJumpTarget | undefined {
    const location =
      this.locations.find((item) => item.element.contains(element)) ??
      this.locations.find((item) => cell.contains(item.element));
    if (!location) return;

    const range = this.scroll.ownerDocument.caretRangeFromPoint(event.clientX, event.clientY);
    const pointAtClick =
      range && location.element.contains(range.startContainer)
        ? { node: range.startContainer, offset: range.startOffset }
        : undefined;
    const target = pointAtClick && this.jumpTargetFromPoint(pointAtClick, 'start');
    return target ?? { location, selection: { from: location.heading } };
  }
}
