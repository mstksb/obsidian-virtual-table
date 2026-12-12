import type { SourcePosition } from '../source/position';
import type { SavedColumnState } from './display-state';

export interface SourceHeading {
  readonly title: string;
  readonly position: SourcePosition;
}

export interface CellSection {
  readonly heading: SourceHeading;
  /** Source text from the line after the heading up to, but excluding, endLine. */
  readonly markdown: string;
  readonly endLine: number;
}

export interface TableRow {
  readonly heading: SourceHeading;
  /** Sections with the same heading share one cell and retain source order. */
  readonly cells: ReadonlyMap<string, readonly CellSection[]>;
}

export interface TableColumn {
  readonly key: string;
  readonly path: readonly string[];
}

export interface TableData {
  readonly title: string;
  readonly columnState?: SavedColumnState;
  readonly columnStateNeedsRewrite?: boolean;
  /** Data columns in the order their headings first appear in the note. */
  readonly columns: readonly TableColumn[];
  /** Rows in source order. The displayed row number is the array index plus one. */
  readonly rows: readonly TableRow[];
}

export interface TableSnapshot {
  /** Full note text used for parsing, with line endings normalized to LF. */
  readonly markdown: string;
  readonly data: TableData;
}

/** Return undefined if no settings apply at the starting position. Throw for invalid settings or no items. */
export type ParseTable = (markdown: string, cursorLine?: number) => TableData | undefined;
