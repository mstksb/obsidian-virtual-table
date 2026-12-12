export const ROW_NUMBER_COLUMN = Symbol('row-number');
export const ITEM_COLUMN = Symbol('item');
export const MIN_COLUMN_WIDTH = 64;

export type ColumnKey = typeof ROW_NUMBER_COLUMN | typeof ITEM_COLUMN | string;

export interface TableSort {
  readonly column: ColumnKey;
  readonly direction: 'ascending' | 'descending';
}

export interface SavedColumnState {
  readonly widths: ReadonlyMap<ColumnKey, number>;
  readonly sort: readonly TableSort[];
  readonly filters: ReadonlyMap<ColumnKey, ColumnFilter>;
}

export function sameSort(
  left: readonly TableSort[] = [],
  right: readonly TableSort[] = [],
): boolean {
  return (
    left.length === right.length &&
    left.every(
      ({ column, direction }, index) =>
        column === right[index]?.column && direction === right[index].direction,
    )
  );
}

export type ColumnFilter =
  | { readonly type: 'text'; readonly text: string; readonly enabled: boolean }
  | { readonly type: 'present' | 'empty'; readonly enabled: boolean };

export function sameFilter(
  left: ColumnFilter | undefined,
  right: ColumnFilter | undefined,
): boolean {
  if (left?.type !== right?.type || left?.enabled !== right?.enabled) return false;
  return left?.type !== 'text' || (right?.type === 'text' && left.text === right.text);
}

export function sameFilters(
  left: ReadonlyMap<ColumnKey, ColumnFilter> = new Map(),
  right: ReadonlyMap<ColumnKey, ColumnFilter> = new Map(),
): boolean {
  if (left.size !== right.size) return false;
  for (const [key, value] of left) {
    if (!sameFilter(value, right.get(key))) return false;
  }
  return true;
}

export interface TableDisplayState {
  readonly sort?: readonly TableSort[];
  readonly filters: ReadonlyMap<ColumnKey, ColumnFilter>;
  readonly columnWidthChanges?: ReadonlyMap<ColumnKey, number | null>;
}

export function retainDisplayState(
  current: TableDisplayState | undefined,
  columns: readonly string[],
): TableDisplayState {
  const available = new Set<ColumnKey>([ROW_NUMBER_COLUMN, ITEM_COLUMN, ...columns]);
  const sort = current?.sort?.filter(({ column }) => available.has(column));
  return {
    sort: sort?.length ? sort : undefined,
    filters: new Map([...(current?.filters ?? [])].filter(([column]) => available.has(column))),
    ...(current?.columnWidthChanges && {
      columnWidthChanges: new Map(
        [...current.columnWidthChanges].filter(([column]) => available.has(column)),
      ),
    }),
  };
}
