import { ITEM_COLUMN, MIN_COLUMN_WIDTH, ROW_NUMBER_COLUMN } from './display-state.ts';
import type { ColumnFilter, ColumnKey, SavedColumnState, TableSort } from './display-state';

interface SavedBlock {
  readonly index: number;
  readonly end: number;
  readonly state: SavedColumnState;
  readonly needsRewrite: boolean;
}

interface Entry {
  readonly indent: number;
  readonly key?: ColumnKey;
}

function readList(line: string) {
  const match = /^([ \t]*)[-*+][ \t]+([\s\S]+)$/.exec(line);
  return match?.[1] !== undefined && match[2] !== undefined
    ? { indent: match[1].replaceAll('\t', '    ').length, content: match[2].trimEnd() }
    : undefined;
}

export function columnKey(path: readonly string[]): string {
  return JSON.stringify(path);
}

function parseJson(text: string, invalid: Error): unknown {
  try {
    return JSON.parse(text);
  } catch {
    throw invalid;
  }
}

function readReference(text: string, invalid: Error): ColumnKey {
  if (text === 'RowNumber' || text === '通し番号') return ROW_NUMBER_COLUMN;
  if (text === 'Item' || text === 'アイテム') return ITEM_COLUMN;
  const path = parseJson(text, invalid);
  if (
    !Array.isArray(path) ||
    !path.length ||
    !path.every((part: unknown) => typeof part === 'string')
  ) {
    throw invalid;
  }
  return columnKey(path);
}

function writeReference(key: ColumnKey): string {
  if (key === ROW_NUMBER_COLUMN) return 'RowNumber';
  if (key === ITEM_COLUMN) return 'Item';
  return key;
}

function readFilter(text: string, invalid: Error): { filter: ColumnFilter; legacy: boolean } {
  const value = parseJson(text, invalid);
  if (
    typeof value !== 'object' ||
    value === null ||
    !('enabled' in value) ||
    typeof value.enabled !== 'boolean'
  ) {
    throw invalid;
  }
  const legacy = !('type' in value);
  const type = 'type' in value ? value.type : 'text';
  if (type === 'present' || type === 'empty') {
    return { filter: { type, enabled: value.enabled }, legacy };
  }
  if (type === 'text' && 'text' in value && typeof value.text === 'string' && value.text.trim()) {
    return { filter: { type, text: value.text, enabled: value.enabled }, legacy };
  }
  throw invalid;
}

export function readColumnState(lines: readonly string[]): SavedBlock | undefined {
  const list = lines.map(readList);
  const index = list.findIndex(
    (entry) => entry?.content === 'ColumnState' || entry?.content === '列状態',
  );
  const root = list[index];
  if (!root) return;

  const invalid = new Error('Check the ColumnState format in the callout.');
  const widths = new Map<ColumnKey, number>();
  const filters = new Map<ColumnKey, ColumnFilter>();
  const priorities = new Map<number, TableSort>();
  const sortKeys = new Set<ColumnKey>();
  let entry: Entry | undefined;
  let end = index + 1;
  let needsRewrite = root.content !== 'ColumnState';
  const readKey = (reference: string) => {
    if (reference === '通し番号' || reference === 'アイテム') needsRewrite = true;
    return readReference(reference, invalid);
  };
  for (let position = index + 1; position < lines.length; position++) {
    const line = lines[position];
    if (!line?.trim()) continue;
    const setting = list[position];
    if (!setting || setting.indent <= root.indent) break;

    end = position + 1;
    if (!entry || setting.indent <= entry.indent) {
      const column = /^(Column|列):[ \t]*([\s\S]+)$/.exec(setting.content);
      if (!column?.[2] && setting.content !== 'Sort' && setting.content !== 'ソート') {
        throw invalid;
      }
      if (column?.[1] === '列' || setting.content === 'ソート') needsRewrite = true;
      entry = {
        indent: setting.indent,
        key: column?.[2] ? readKey(column[2]) : undefined,
      };
    } else if (entry.key === undefined) {
      const match = /^(\d+):[ \t]*(asc|desc),[ \t]*([\s\S]+)$/.exec(setting.content);
      if (!match?.[1] || !match[3]) throw invalid;
      const priority = Number(match[1]);
      const column = readKey(match[3]);
      if (
        !Number.isSafeInteger(priority) ||
        priority < 1 ||
        priorities.has(priority) ||
        sortKeys.has(column)
      ) {
        throw invalid;
      }
      sortKeys.add(column);
      priorities.set(priority, {
        column,
        direction: match[2] === 'desc' ? 'descending' : 'ascending',
      });
    } else {
      const width = /^(Width|幅):[ \t]*(\d+)$/.exec(setting.content);
      const filter = /^(Filter|フィルター):[ \t]*([\s\S]+)$/.exec(setting.content);
      if (width?.[2]) {
        const px = Number(width[2]);
        if (!Number.isSafeInteger(px) || px < MIN_COLUMN_WIDTH || widths.has(entry.key))
          throw invalid;
        widths.set(entry.key, px);
        if (width[1] === '幅') needsRewrite = true;
      } else if (filter?.[2] && !filters.has(entry.key)) {
        const parsed = readFilter(filter[2], invalid);
        filters.set(entry.key, parsed.filter);
        if (filter[1] === 'フィルター' || parsed.legacy) needsRewrite = true;
      } else {
        throw invalid;
      }
    }
  }
  const sort = [...priorities].sort(([left], [right]) => left - right).map(([, value]) => value);
  return { index, end, state: { widths, sort, filters }, needsRewrite };
}

export function writeColumnState({ widths, sort, filters }: SavedColumnState): string[] {
  if (!widths.size && !sort.length && !filters.size) return [];

  const lines = ['- ColumnState'];
  for (const key of new Set([...widths.keys(), ...filters.keys()])) {
    lines.push('  - Column: ' + writeReference(key));
    const width = widths.get(key);
    const filter = filters.get(key);
    if (width !== undefined) lines.push('    - Width: ' + width.toString());
    if (filter) lines.push('    - Filter: ' + JSON.stringify(filter));
  }
  if (sort.length) {
    lines.push('  - Sort');
    for (const [index, { column, direction }] of sort.entries()) {
      const order = direction === 'ascending' ? 'asc' : 'desc';
      lines.push('    - ' + (index + 1).toString() + ': ' + order + ', ' + writeReference(column));
    }
  }
  return lines;
}
