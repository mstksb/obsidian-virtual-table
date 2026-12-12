/** Zero-based line and character offsets in the source note. */
export interface SourcePosition {
  readonly line: number;
  readonly ch: number;
}

/** For a caret, omit `to`. For a range, `to` follows `from`. */
export interface SourceSelection {
  readonly from: SourcePosition;
  readonly to?: SourcePosition;
}
