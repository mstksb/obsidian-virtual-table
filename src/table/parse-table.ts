import { columnKey, readColumnState, writeColumnState } from './column-state.ts';
import type { ColumnFilter, ColumnKey, TableSort } from './display-state';
import type { CellSection, SourceHeading, TableColumn, TableData, TableRow } from './table-data';

interface Heading extends SourceHeading {
  level: number;
}

interface ParsedRow extends TableRow {
  cells: Map<string, CellSection[]>;
}

interface Definition {
  name: string;
  line: number;
  lines: string[];
}

export function editColumnState(
  markdown: string,
  tableTitle: string,
  widthChanges: ReadonlyMap<ColumnKey, number | null>,
  sortChange?: readonly TableSort[],
  filterChanges?: ReadonlyMap<ColumnKey, ColumnFilter | null>,
): { from: number; to: number; text: string } | undefined {
  const lines = markdown.split(/\r?\n/);
  const definition = findTableCallout(lines);
  if (definition?.name !== tableTitle)
    throw new Error('The source callout has changed. Refresh the table.');

  const block = readColumnState(definition.lines);
  const widths = new Map(block?.state.widths);
  const filters = new Map(block?.state.filters);
  for (const [column, width] of widthChanges) {
    if (width === null) widths.delete(column);
    else widths.set(column, width);
  }
  for (const [column, filter] of filterChanges ?? []) {
    if (filter === null) filters.delete(column);
    else filters.set(column, filter);
  }
  const settings = writeColumnState({
    widths,
    filters,
    sort: sortChange ?? block?.state.sort ?? [],
  });
  if (!settings.length && !block) return;

  const breaks = [...markdown.matchAll(/\r?\n/g)];
  const newline = breaks[definition.line]?.[0] ?? '\n';
  const endOfLine = (line: number) => breaks[line]?.index ?? markdown.length;
  const from = endOfLine(definition.line + (block?.index ?? definition.lines.length));
  const to = block ? endOfLine(definition.line + block.end) : from;
  const prefix = /^ {0,3}>/.exec(lines[definition.line] ?? '')?.[0] ?? '>';
  const indent = block ? (/^[ \t]*/.exec(definition.lines[block.index] ?? '')?.[0] ?? '') : '';
  const text = settings.map((line) => newline + prefix + ' ' + indent + line).join('');
  return markdown.slice(from, to) === text ? undefined : { from, to, text };
}

export function parseTable(markdown: string, cursorLine?: number): TableData | undefined {
  const lines = markdown.split(/\r?\n/);
  const definition = findTableCallout(lines, cursorLine);
  if (!definition) return;

  const headings = readHeadings(lines, definition.line + definition.lines.length + 1);
  const { itemLevel, columnGlobs } = readDefinition(definition.lines);
  const columns = new Map<string, TableColumn>();
  const rows: TableRow[] = [];
  const parents: Heading[] = [];
  let row: ParsedRow | undefined;

  for (const [index, heading] of headings.entries()) {
    if (heading.level === itemLevel) {
      row = { heading, cells: new Map() };
      rows.push(row);
      parents.length = 0;
      continue;
    }
    if (heading.level < itemLevel) row = undefined;
    if (!row) continue;
    while ((parents.at(-1)?.level ?? 0) >= heading.level) parents.pop();

    if (
      columnGlobs.some(
        ({ level, pattern }) => level === heading.level && matchesGlob(heading.title, pattern),
      )
    ) {
      const endLine = headings[index + 1]?.position.line ?? lines.length;
      const markdown = lines.slice(heading.position.line + 1, endLine).join('\n');
      const path = [...parents.map((parent) => parent.title), heading.title];
      const key = columnKey(path);
      const sections = row.cells.get(key) ?? [];
      columns.set(key, { key, path });
      sections.push({ heading, markdown, endLine });
      row.cells.set(key, sections);
    }
    parents.push(heading);
  }

  if (!rows.length)
    throw new Error(`No H${itemLevel} items were found below the settings callout.`);
  const saved = readColumnState(definition.lines);
  return {
    title: definition.name,
    columns: [...columns.values()],
    rows,
    ...(saved && { columnState: saved.state }),
    ...(saved?.needsRewrite && { columnStateNeedsRewrite: true }),
  };
}

export function includesSourceLine(table: TableData, line: number): boolean {
  return table.rows.some((row) => {
    if (row.heading.position.line === line) return true;
    for (const sections of row.cells.values()) {
      if (sections.some(({ heading, endLine }) => line >= heading.position.line && line < endLine))
        return true;
    }
    return false;
  });
}

function matchesGlob(title: string, pattern: string): boolean {
  if (pattern === '*') return true;
  if (!pattern.includes('*')) return title === pattern;

  const [prefix = '', ...parts] = pattern.split('*');
  const suffix = parts.pop() ?? '';
  if (!title.startsWith(prefix) || !title.endsWith(suffix)) return false;

  let offset = prefix.length;
  for (const part of parts) {
    const start = title.indexOf(part, offset);
    if (start === -1) return false;
    offset = start + part.length;
  }
  return offset <= title.length - suffix.length;
}

function readDefinition(lines: string[]) {
  const settings = lines.map((line) => line.replace(/&#x20;/gi, ' '));
  const itemIdentification = settings.findIndex((line) =>
    /^[ \t]*[-*+][ \t]+ItemHeaderIdentification:/.test(line),
  );
  const itemDeclaration = settings[itemIdentification];
  if (
    itemDeclaration === undefined ||
    !/^[ \t]*[-*+][ \t]+ItemHeaderIdentification:[ \t]*easy[ \t]*$/.test(itemDeclaration)
  ) {
    throw new Error('Set ItemHeaderIdentification to easy.');
  }

  const itemHeading = childSettings(settings, itemIdentification)
    .map((line) => /^[ \t]*[-*+][ \t]+HeaderLevel:[ \t]*([1-6])[ \t]*$/.exec(line)?.[1])
    .find((level) => level !== undefined);
  if (!itemHeading) {
    throw new Error('Set HeaderLevel to a number from 1 to 6 under ItemHeaderIdentification.');
  }

  const itemLevel = Number(itemHeading);
  const columnIdentification = settings.findIndex((line) =>
    /^[ \t]*[-*+][ \t]+ColumnIdentification:/.test(line),
  );
  const declaration = settings[columnIdentification];
  if (declaration === undefined) {
    return {
      itemLevel,
      columnGlobs: itemLevel < 6 ? [{ level: itemLevel + 1, pattern: '*' }] : [],
    };
  }
  if (!/^[ \t]*[-*+][ \t]+ColumnIdentification:[ \t]*level-glob[ \t]*$/.test(declaration)) {
    throw new Error('Set ColumnIdentification to level-glob.');
  }

  const columnGlobs: { level: number; pattern: string }[] = [];
  for (const line of childSettings(settings, columnIdentification)) {
    const globMatch = /^[ \t]*[-*+][ \t]+([1-6])[ \t]*:[ \t]*(.+)$/.exec(line.trimEnd());
    if (!globMatch?.[1] || !globMatch[2]) {
      throw new Error('Add rules like "3:*" or "4:Price" under ColumnIdentification.');
    }
    columnGlobs.push({ level: Number(globMatch[1]), pattern: globMatch[2].replaceAll('\\*', '*') });
  }

  return { itemLevel, columnGlobs };
}

function childSettings(lines: string[], parent: number): string[] {
  const indentation = lines[parent]?.replaceAll('\t', '    ').search(/\S/) ?? 0;
  const children: string[] = [];
  for (const line of lines.slice(parent + 1)) {
    if (!line.trim()) continue;
    if (line.replaceAll('\t', '    ').search(/\S/) <= indentation) break;
    children.push(line);
  }
  return children;
}

function* markdownLines(
  lines: readonly string[],
  startLine: number,
): Generator<[line: number, text: string]> {
  let fence: string | undefined;
  let inComment = false;

  for (let line = startLine; line < lines.length; line++) {
    const text = lines[line] ?? '';
    if (fence) {
      const closing = /^ {0,3}(`{3,}|~{3,})[ \t]*$/.exec(text)?.[1];
      if (closing && closing[0] === fence[0] && closing.length >= fence.length) fence = undefined;
      continue;
    }

    if (inComment) {
      if (text.includes('%%')) inComment = false;
      continue;
    }

    const opening = /^ {0,3}(?:(`{3,})(?!`)[^`]*$|(~{3,}))/.exec(text);
    fence = opening?.[1] ?? opening?.[2];
    if (fence) continue;

    if (/^ {0,3}%%/.test(text)) {
      inComment = text.indexOf('%%', text.indexOf('%%') + 2) === -1;
      continue;
    }

    yield [line, text];
  }
}

function findTableCallout(lines: readonly string[], cursorLine?: number): Definition | undefined {
  for (const [line, text] of markdownLines(lines, 0)) {
    if (cursorLine !== undefined && line > cursorLine) return;
    const name = /^ {0,3}>[ \t]*\[!vt-([^\]\s]+)\][+-]?(?:[ \t].*)?$/i.exec(text)?.[1];
    if (!name) continue;

    const settings: string[] = [];
    for (let next = line + 1; next < lines.length; next++) {
      const quoted = /^ {0,3}>[ \t]?(.*)$/.exec(lines[next] ?? '')?.[1];
      if (quoted === undefined) break;
      settings.push(quoted);
    }
    return { name, line, lines: settings };
  }
  return undefined;
}

function readHeadings(lines: readonly string[], startLine: number): Heading[] {
  const headings: Heading[] = [];
  for (const [line, text] of markdownLines(lines, startLine)) {
    const atx = /^ {0,3}(#{1,6})(?:[ \t]+|$)(.*)$/.exec(text);
    if (atx?.[1] !== undefined) {
      const title = (atx[2] ?? '').replace(/(?:^|[ \t])#+[ \t]*$/, '').trim();
      headings.push({
        position: { line, ch: text.length - (atx[2]?.length ?? 0) },
        level: atx[1].length,
        title,
      });
    }
  }

  return headings;
}
