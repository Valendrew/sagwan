// The changed region of a write (R-RCP-03, Q125): the lines the change replaced and the
// lines that replaced them, found by trimming the lines the file kept at both ends.
//
// Lines keep their own line ending, so a last line that gained a newline ("x" → "x\n",
// when Sagwan appends below a note saved without a final newline) is part of the region,
// and putting `before` back where `after` is restores the file byte for byte.

export interface Region {
  /** 1-based line in the file before the change where the region starts. */
  readonly startLine: number;
  /** The region's text before the change; "" for a pure insertion. */
  readonly before: string;
  /** The region's text after the change. */
  readonly after: string;
}

/** Splits into lines, each keeping its own "\n" or "\r\n"; a final line may have none. */
export function splitKeepingEnds(text: string): string[] {
  return text.match(/[^\n]*\n|[^\n]+$/g) ?? [];
}

export function changedRegion(before: string, after: string): Region {
  const a = splitKeepingEnds(before);
  const b = splitKeepingEnds(after);
  let start = 0;
  while (start < a.length && start < b.length && a[start] === b[start]) start++;
  let endA = a.length;
  let endB = b.length;
  while (endA > start && endB > start && a[endA - 1] === b[endB - 1]) {
    endA--;
    endB--;
  }
  return {
    startLine: start + 1,
    before: a.slice(start, endA).join(""),
    after: b.slice(start, endB).join(""),
  };
}
