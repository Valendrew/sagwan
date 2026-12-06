// Remove the lines one save wrote (R-RCP-04, Q129, Q130): the reverse of `appendItems`.
//
// A pure function. Every line must still be there exactly as written, found by its block ID
// wherever it is in the file now; otherwise nothing is removed (LINES_CHANGED). "As written"
// covers what hangs off a line too: an item that gained sub-items or a second paragraph line
// has changed, and removing it would take or re-attach someone's later work.
//
// Headings the save created go too, deepest first, if nothing is left under them.
import { lineMarker } from "../memory/ids.js";
import { definitions, findListItem, itemLine, showPath } from "./append.js";
import { MarkdownError } from "./errors.js";
import { isBlank, joinLines, type Line } from "./lines.js";
import { parseDoc, type Doc, type Format } from "./outline.js";

export interface RemoveRequest {
  readonly receiptId: string;
  /** The items the save wrote, in order: item n carries `^sg-<receiptId>-<n>`. */
  readonly items: readonly { readonly text: string; readonly format: Format }[];
  /** Paths of the headings the save created, top first. */
  readonly created: readonly (readonly string[])[];
}

export interface RemoveResult {
  readonly text: string;
  readonly removedHeadings: readonly (readonly string[])[];
  /** Created headings left in place because something is under them now. */
  readonly keptHeadings: readonly (readonly string[])[];
}

export function removeItems(fileText: string, req: RemoveRequest): RemoveResult {
  const before = parseDoc(fileText);
  const doomed = new Set<number>();
  const problems: string[] = [];
  req.items.forEach((item, i) => {
    const marker = lineMarker(req.receiptId, i + 1);
    const at = before.lines.flatMap((l, index) =>
      l.content.trimEnd().endsWith(` ${marker}`) ? [index] : [],
    );
    const index = at[0];
    if (index === undefined) problems.push(`"${item.text}" is no longer there`);
    else if (at.length > 1) problems.push(`"${item.text}" is there ${String(at.length)} times`);
    else if (
      before.lines[index]?.content !== itemLine(item.text, item.format, marker) ||
      !findListItem(before.root, index + 1)
    )
      problems.push(`"${item.text}" was changed (line ${String(index + 1)})`);
    else doomed.add(index);
  });
  if (problems.length > 0) throw new MarkdownError("LINES_CHANGED", problems.join("; "));

  let lines = before.lines.filter((_, i) => !doomed.has(i));
  const removedHeadings: (readonly string[])[] = [];
  const keptHeadings: (readonly string[])[] = [];
  for (const path of req.created.toReversed()) {
    const doc = parseDoc(joinLines(lines));
    const found = doc.headings.filter((h) => samePath(h.path, path));
    const h = found[0];
    if (!h) continue; // renamed or removed since: not Sagwan's any more
    if (found.length > 1 || !allBlank(lines, h.endLine + 1, h.sectionEnd)) {
      keptHeadings.unshift(path);
      continue;
    }
    // The blank line above came with the heading.
    const from = isBlank(lines[h.startLine - 1]?.content ?? "x") ? h.startLine - 1 : h.startLine;
    lines = [...lines.slice(0, from), ...lines.slice(h.endLine + 1)];
    removedHeadings.unshift(path);
  }

  const text = joinLines(lines);
  verifyRemoval(before, text, removedHeadings);
  return { text, removedHeadings, keptHeadings };
}

function samePath(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((part, i) => part === b[i]);
}

function allBlank(lines: readonly Line[], from: number, to: number): boolean {
  return lines.slice(from, to).every((l) => isBlank(l.content));
}

/**
 * Like the check after an append (Q107): taking lines away must not change what the rest
 * means. A `---` that ends up directly under a paragraph, say, would turn it into a heading.
 */
function verifyRemoval(
  before: Doc,
  afterText: string,
  removed: readonly (readonly string[])[],
): void {
  const after = parseDoc(afterText);
  const shape = (d: Doc): string[] =>
    d.headings.map((h) => JSON.stringify([h.level, h.path])).sort();
  const expected = before.headings
    .filter((h) => !removed.some((r) => samePath(r, h.path)))
    .map((h) => JSON.stringify([h.level, h.path]))
    .sort();
  if (
    JSON.stringify(shape(after)) !== JSON.stringify(expected) ||
    definitions(after.root) !== definitions(before.root)
  )
    throw new MarkdownError(
      "LINES_CHANGED",
      `removing the lines${removed.length ? ` and ${removed.map(showPath).join(", ")}` : ""} would change the text around them`,
    );
}
