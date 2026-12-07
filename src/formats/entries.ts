// The entries a file already has, and where each one is.
import type { List, ListItem, Table } from "mdast";
import { listItems, type Doc, type Heading } from "../markdown/index.js";
import type { FileFormat, Values } from "./schema.js";
import { matchEntry, type EntryText } from "./template.js";

export interface Entry extends EntryText {
  /** The entry as it is in the file. */
  readonly source: string;
  /** 0-based lines, both included. */
  readonly start: number;
  readonly end: number;
  /** The heading it is under; a section's own heading doesn't count. */
  readonly group: Heading | undefined;
  readonly checkbox: boolean;
}

export function findEntries(doc: Doc, format: FileFormat): Entry[] {
  if (format.kind === "item") return findItems(doc);
  if (format.kind === "section")
    return doc.headings
      .filter((h) => h.level === format.level)
      .map((h) => {
        const lines = doc.lines.slice(h.startLine, h.sectionEnd).map((l) => l.content);
        const own = trimBlank(lines);
        return {
          title: h.title,
          body: trimBlank(lines.slice(h.endLine - h.startLine + 1)),
          source: own.join("\n"),
          start: h.startLine,
          end: h.startLine + own.length - 1,
          group: h.parent,
          checkbox: false,
        };
      });
  return findTables(doc, format).flatMap(({ table, group }) =>
    table.children.slice(1).map((row) => ({
      title: "",
      body: cells(doc, row),
      source: doc.text.slice(row.position?.start.offset, row.position?.end.offset),
      start: (row.position?.start.line ?? 1) - 1,
      end: (row.position?.end.line ?? 1) - 1,
      group,
      checkbox: false,
    })),
  );
}

/** The tables with the format's columns; they may have no rows yet. */
export function findTables(
  doc: Doc,
  format: FileFormat,
): { table: Table; group: Heading | undefined }[] {
  return doc.root.children
    .filter((n): n is Table => n.type === "table")
    .filter((table) => {
      const [header] = table.children;
      return (header ? cells(doc, header) : []).join("\n") === format.columns.join("\n");
    })
    .map((table) => ({ table, group: above(doc, (table.position?.start.line ?? 1) - 1) }));
}

/** The headings entries are under, in file order; undefined: before any heading. */
export function groupsOf(doc: Doc, format: FileFormat): (Heading | undefined)[] {
  const places = format.kind === "row" ? findTables(doc, format) : findEntries(doc, format);
  return [...new Set(places.map((p) => p.group))];
}

const EXAMPLES = 3;

/**
 * A few entries in their fields, for an agent to see how they are written (Q171). Spread over
 * the file, so that they are about different things.
 */
export function exampleEntries(doc: Doc, format: FileFormat): Values[] {
  const all = findEntries(doc, format)
    .map((e) => matchEntry(format, e))
    .filter((v) => v !== undefined);
  if (all.length <= EXAMPLES) return all;
  const step = (all.length - 1) / (EXAMPLES - 1);
  return all.filter((_, i) =>
    Array.from({ length: EXAMPLES }, (_, n) => Math.round(n * step)).includes(i),
  );
}

export function cells(doc: Doc, row: Table["children"][number]): string[] {
  return row.children.map((cell) => {
    const start = cell.children[0]?.position?.start.offset;
    const end = cell.children.at(-1)?.position?.end.offset;
    return start === undefined ? "" : doc.text.slice(start, end);
  });
}

function findItems(doc: Doc): Entry[] {
  const nodes = new Map<number, ListItem>();
  for (const list of doc.root.children.filter((n): n is List => n.type === "list"))
    for (const li of list.children) if (li.position) nodes.set(li.position.start.line, li);
  return listItems(doc.text).items.flatMap((item) => {
    const end = nodes.get(item.line)?.position?.end.line;
    if (end === undefined || item.depth > 0) return [];
    const start = item.line - 1;
    const [title, body, source] = [item.text, [], item.text];
    const checkbox = item.state !== "bullet";
    return [{ title, body, source, start, end: end - 1, group: above(doc, start), checkbox }];
  });
}

function above(doc: Doc, line: number): Heading | undefined {
  return doc.headings.findLast((h) => h.startLine < line);
}

function trimBlank(lines: readonly string[]): string[] {
  const from = lines.findIndex((l) => l.trim() !== "");
  const to = lines.findLastIndex((l) => l.trim() !== "");
  return from < 0 ? [] : lines.slice(from, to + 1);
}
