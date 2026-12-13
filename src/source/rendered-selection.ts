import type { SourcePosition, SourceSelection } from './position';

export interface SourceText {
  start: SourcePosition;
  text: string;
}

export interface SelectionPoint {
  node: Node;
  offset: number;
}

export interface TextSelection {
  start: SelectionPoint;
  end: SelectionPoint;
}

type Edge = 'start' | 'end';

interface TextMatch {
  node: Text;
  renderedOffset: number;
  sourceOffset: number;
  length: number;
}

function selectionPoint(container: Node, offset: number, edge: Edge): SelectionPoint {
  if (container.nodeType === Node.TEXT_NODE) return { node: container, offset };

  const child = container.childNodes[edge === 'start' ? offset : offset - 1];
  if (!child) return { node: container, offset };
  const walker = container.ownerDocument?.createTreeWalker(child, NodeFilter.SHOW_TEXT);
  const node =
    child.nodeType === Node.TEXT_NODE
      ? child
      : ((edge === 'start' ? walker?.nextNode() : walker?.lastChild()) ?? child);
  return {
    node,
    offset: edge === 'end' && node.nodeType === Node.TEXT_NODE ? (node as Text).length : 0,
  };
}

export function caretPointAt(root: HTMLElement, event: MouseEvent): SelectionPoint | undefined {
  const caret = root.ownerDocument.caretPositionFromPoint?.(event.clientX, event.clientY);
  if (!caret || !root.contains(caret.offsetNode)) return;
  return { node: caret.offsetNode, offset: caret.offset };
}

export function readTextSelection(root: HTMLElement, at?: MouseEvent): TextSelection | undefined {
  const selection = root.ownerDocument.getSelection();
  if (!selection?.rangeCount || selection.isCollapsed) return;
  const range = selection.getRangeAt(0);
  if (!root.contains(range.startContainer)) return;
  if (
    at &&
    !Array.from(range.getClientRects()).some(
      ({ left, right, top, bottom }) =>
        at.clientX >= left && at.clientX <= right && at.clientY >= top && at.clientY <= bottom,
    )
  ) {
    return;
  }
  const end = root.contains(range.endContainer)
    ? selectionPoint(range.endContainer, range.endOffset, 'end')
    : selectionPoint(root, root.childNodes.length, 'end');
  return { start: selectionPoint(range.startContainer, range.startOffset, 'start'), end };
}

function matchText(root: HTMLElement, source: string): TextMatch[] {
  const walker = root.ownerDocument.createTreeWalker(root, NodeFilter.SHOW_TEXT);
  const matches: TextMatch[] = [];
  let nextSourceOffset = 0;
  for (let node = walker.nextNode(); node; node = walker.nextNode()) {
    const text = node as Text;
    for (const word of text.data.matchAll(/\S+/g)) {
      const sourceOffset = source.indexOf(word[0], nextSourceOffset);
      if (sourceOffset === -1) continue;
      matches.push({
        node: text,
        renderedOffset: word.index,
        sourceOffset,
        length: word[0].length,
      });
      nextSourceOffset = sourceOffset + word[0].length;
    }
  }
  return matches;
}

export function positionFromSelection(
  root: HTMLElement,
  point: SelectionPoint,
  source: SourceText,
  edge: Edge = 'start',
): SourcePosition | undefined {
  const matches = matchText(root, source.text).filter(({ node }) => node === point.node);
  const match =
    edge === 'start'
      ? (matches.find(({ renderedOffset, length }) => point.offset <= renderedOffset + length) ??
        matches.at(-1))
      : (matches.filter(({ renderedOffset }) => point.offset >= renderedOffset).at(-1) ??
        matches[0]);
  if (!match) return;

  const inside = Math.max(0, Math.min(match.length, point.offset - match.renderedOffset));
  return positionAtOffset(source, match.sourceOffset + inside);
}

function positionAtOffset(source: SourceText, offset: number): SourcePosition {
  const preceding = source.text.slice(0, offset).split('\n');
  return {
    line: source.start.line + preceding.length - 1,
    ch: (preceding.at(-1)?.length ?? 0) + (preceding.length === 1 ? source.start.ch : 0),
  };
}

export function endOfSource(source: SourceText): SourcePosition {
  return positionAtOffset(source, source.text.length);
}

export function sourceSelection(from: SourcePosition, to?: SourcePosition): SourceSelection {
  return to && comparePositions(from, to) < 0 ? { from, to } : { from };
}

export function comparePositions(left: SourcePosition, right: SourcePosition): number {
  return left.line - right.line || left.ch - right.ch;
}

export function renderedPointAt(
  root: HTMLElement,
  source: SourceText,
  point: SourcePosition,
  edge: Edge,
): SelectionPoint | undefined {
  return renderedPointFromMatches(matchText(root, source.text), source, point, edge);
}

function renderedPointFromMatches(
  matches: readonly TextMatch[],
  source: SourceText,
  point: SourcePosition,
  edge: Edge,
): SelectionPoint | undefined {
  const lines = source.text.split('\n');
  const line = point.line - source.start.line;
  let offset = line < 0 ? 0 : Math.max(0, point.ch - (line === 0 ? source.start.ch : 0));
  for (const previous of lines.slice(0, Math.max(0, line))) offset += previous.length + 1;
  offset = Math.min(offset, source.text.length);

  const match =
    edge === 'start'
      ? (matches.find(({ sourceOffset, length }) => offset < sourceOffset + length) ??
        matches.at(-1))
      : (matches.filter(({ sourceOffset }) => offset > sourceOffset).at(-1) ?? matches[0]);
  if (!match) return;
  const inside = Math.max(0, Math.min(match.length, offset - match.sourceOffset));
  return { node: match.node, offset: match.renderedOffset + inside };
}

export function setRenderedSelection(
  start: SelectionPoint,
  end: SelectionPoint,
): Range | undefined {
  const doc = start.node.ownerDocument;
  const selection = doc?.getSelection();
  if (!doc || !selection) return;
  const range = doc.createRange();
  range.setStart(start.node, start.offset);
  range.setEnd(end.node, end.offset);
  selection.removeAllRanges();
  selection.addRange(range);
  return range;
}

export function selectSourceRange(
  root: HTMLElement,
  source: SourceText,
  range: SourceSelection,
): Range | undefined {
  const matches = matchText(root, source.text);
  const start = renderedPointFromMatches(matches, source, range.from, 'start');
  if (!start) return;
  const end = range.to
    ? (renderedPointFromMatches(matches, source, range.to, 'end') ?? start)
    : start;
  return setRenderedSelection(start, end);
}

export function centerRenderedRange(
  scroll: HTMLElement,
  target: Range | HTMLElement,
  inline: boolean,
): void {
  const bounds = target.getBoundingClientRect();
  const first = target.getClientRects()[0] ?? bounds;
  const vertical = bounds.height > scroll.clientHeight ? first : bounds;
  const horizontal = bounds.width > scroll.clientWidth ? first : bounds;
  const viewport = scroll.getBoundingClientRect();
  scroll.scrollBy({
    top:
      vertical.top +
      vertical.height / 2 -
      (viewport.top + scroll.clientTop + scroll.clientHeight / 2),
    left: inline
      ? horizontal.left +
        horizontal.width / 2 -
        (viewport.left + scroll.clientLeft + scroll.clientWidth / 2)
      : 0,
    behavior: 'instant',
  });
}
