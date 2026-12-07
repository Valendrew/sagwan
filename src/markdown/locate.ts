// Finds what a save wrote by its exact text (Q129, Q174): undo and `receipts` rely on it.
// Lines saved before Q174 end with Sagwan's block ID, which is not part of the text.
import type { Table } from "mdast";
import { findListItem, itemLine } from "./append.js";
import { isBlank } from "./lines.js";
import type { Doc, Format } from "./outline.js";

/** A list item, a table row, or a heading with text. */
export type EntryFormat = Format | "row" | "section";

export interface Written {
  /** item: its text. row: its line. section: its lines, the heading's included. */
  readonly text: string;
  readonly format: EntryFormat;
}

/** 0-based, both included. */
export interface LineRange {
  readonly from: number;
  readonly to: number;
}

const OLD_MARKER = / \^sg-[0-9a-z]{26}-\d+$/;

/** Every place where it is, with nothing added to it. */
export function locate(doc: Doc, { text, format }: Written): LineRange[] {
  if (format === "section") {
    const wanted = text.split("\n");
    return doc.headings.flatMap((h) => {
      let to = h.sectionEnd - 1;
      while (to > h.startLine && isBlank(doc.lines[to]?.content ?? "")) to--;
      const own = doc.lines.slice(h.startLine, to + 1);
      const same =
        own.length === wanted.length && own.every((line, i) => line.content === wanted[i]);
      return same ? [{ from: h.startLine, to }] : [];
    });
  }
  const line = format === "row" ? text : itemLine(text, format);
  return doc.lines.flatMap(({ content }, i) => {
    const same =
      format === "row"
        ? content === line && isRow(doc, i)
        : content.replace(OLD_MARKER, "") === line && findListItem(doc.root, i + 1) !== undefined;
    return same ? [{ from: i, to: i }] : [];
  });
}

function isRow(doc: Doc, index: number): boolean {
  return doc.root.children
    .filter((n): n is Table => n.type === "table")
    .some((t) => t.children.slice(1).some((r) => r.position?.start.line === index + 1));
}

/** The first line, cut if long: enough to recognise an entry by. */
export function shortText(text: string): string {
  const [first = ""] = text.split("\n");
  const chars = Array.from(first);
  return chars.length > 200 ? `${chars.slice(0, 200).join("")}…` : first;
}
