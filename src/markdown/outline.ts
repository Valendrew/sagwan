// A file's heading outline (R-CFG-03, Q79, Q103, Q104).
//
// Only headings at the top level of the document count: a `#` line inside a code block,
// a list item or a quote is not part of the outline. Each heading knows its parent (the
// nearest heading above it with a smaller level), so a path always starts at a top-level
// heading (Q103), and the line ranges an append needs:
//   - own content: from below the heading to its first sub-heading (where items go);
//   - section: down to the next heading of the same or a higher level.
import type { List, Root, RootContent } from "mdast";
import { MarkdownError } from "./errors.js";
import { splitLines, type Line } from "./lines.js";
import { parseMarkdown } from "./parse.js";

export type Format = "bullet" | "checkbox";

/** A heading path has at most this many parts (Q104). */
export const MAX_PATH_PARTS = 3;

export interface Heading {
  /** The heading's text as written, without `#`s, e.g. `CI/CD` or `**Work**`. */
  readonly title: string;
  readonly level: number;
  /** Titles from the top-level heading down to this one. */
  readonly path: readonly string[];
  readonly parent: Heading | undefined;
  readonly children: Heading[];
  /** 0-based line of the heading's first line. */
  readonly startLine: number;
  /** 0-based line of the heading's last line (a setext heading has two). */
  readonly endLine: number;
  /** 0-based, exclusive: where its own content ends (its first sub-heading, or the next heading). */
  readonly ownEnd: number;
  /** 0-based, exclusive: where its section ends (next heading of the same or a higher level). */
  readonly sectionEnd: number;
}

export interface Doc {
  readonly text: string;
  readonly lines: readonly Line[];
  readonly root: Root;
  /** Every heading, in file order. */
  readonly headings: readonly Heading[];
  /** Headings with no parent. */
  readonly top: readonly Heading[];
}

export function parseDoc(text: string): Doc {
  const lines = splitLines(text);
  const root = parseMarkdown(text);
  const headings: Heading[] = [];
  const stack: Heading[] = [];
  for (const node of root.children) {
    if (node.type !== "heading" || !node.position) continue;
    while (stack.length > 0 && (stack.at(-1)?.level ?? 0) >= node.depth) stack.pop();
    const parent = stack.at(-1);
    const title = headingTitle(text, node);
    const heading: Heading = {
      title,
      level: node.depth,
      path: [...(parent?.path ?? []), title],
      parent,
      children: [],
      startLine: node.position.start.line - 1,
      endLine: node.position.end.line - 1,
      ownEnd: lines.length,
      sectionEnd: lines.length,
    };
    parent?.children.push(heading);
    headings.push(heading);
    stack.push(heading);
  }
  // Fill in the ranges now that every heading is known.
  headings.forEach((h, i) => {
    const next = headings[i + 1];
    const end = headings.slice(i + 1).find((n) => n.level <= h.level);
    Object.assign(h, {
      ownEnd: next ? next.startLine : lines.length,
      sectionEnd: end ? end.startLine : lines.length,
    });
  });
  return { text, lines, root, headings, top: headings.filter((h) => !h.parent) };
}

function headingTitle(text: string, node: Extract<RootContent, { type: "heading" }>): string {
  const first = node.children[0]?.position;
  const last = node.children.at(-1)?.position;
  if (!first || !last) return "";
  return text.slice(first.start.offset, last.end.offset).trim();
}

/** Top-level nodes that lie entirely inside lines [from, to). */
export function nodesIn(doc: Doc, from: number, to: number): RootContent[] {
  return doc.root.children.filter((n) => {
    const p = n.position;
    return p !== undefined && p.start.line - 1 >= from && p.end.line - 1 < to;
  });
}

function listFormat(list: List): Format {
  return list.children.at(-1)?.checked != null ? "checkbox" : "bullet";
}

/** The format of the last list in lines [from, to), if there is one: what the map shows. */
export function sectionFormat(doc: Doc, from: number, to: number): Format | undefined {
  const lists = nodesIn(doc, from, to).filter((n): n is List => n.type === "list");
  const last = lists.at(-1);
  return last ? listFormat(last) : undefined;
}

/** The format of the item directly above the insertion point, if the last node is a list. */
export function formatAbove(doc: Doc, from: number, to: number): Format | undefined {
  const last = nodesIn(doc, from, to).at(-1);
  return last?.type === "list" ? listFormat(last) : undefined;
}

/** One heading in the map (R-TOOL-04): no item text, only structure. */
export interface OutlineEntry {
  readonly title: string;
  readonly level: number;
  /** 1-based line. */
  readonly line: number;
  readonly format: Format | "none";
  readonly children: readonly OutlineEntry[];
}

export interface Outline {
  /** Format of the item at the end of the file, where items go when no heading is given. */
  readonly endFormat: Format | "none";
  /** Headings down to MAX_PATH_PARTS levels of the path (Q104). */
  readonly headings: readonly OutlineEntry[];
}

export function outline(doc: Doc): Outline {
  const entry = (h: Heading): OutlineEntry => ({
    title: h.title,
    level: h.level,
    line: h.startLine + 1,
    format: sectionFormat(doc, h.endLine + 1, h.ownEnd) ?? "none",
    children: h.path.length < MAX_PATH_PARTS ? h.children.map(entry) : [],
  });
  return {
    endFormat: formatAbove(doc, 0, doc.lines.length) ?? "none",
    headings: doc.top.map(entry),
  };
}

/** The outline as indented text, for error messages such as HEADING_NOT_FOUND. */
export function outlineText(o: Outline): string {
  const out: string[] = [];
  const walk = (entries: readonly OutlineEntry[], depth: number): void => {
    for (const e of entries) {
      out.push(`${"  ".repeat(depth)}${"#".repeat(e.level)} ${e.title}`);
      walk(e.children, depth + 1);
    }
  };
  walk(o.headings, 0);
  return out.length > 0 ? out.join("\n") : "(no headings)";
}

/** HEADING_NOT_FOUND, with the real outline so the agent can retry at once (Q79). */
export function headingNotFound(
  doc: Doc,
  heading: readonly string[],
  found: number,
): MarkdownError {
  const missing = heading.slice(0, found + 1);
  const o = outline(doc);
  return new MarkdownError(
    "HEADING_NOT_FOUND",
    `no heading ${missing.join(" › ")} in this file; its outline is:\n${outlineText(o)}`,
    { heading, missing, outline: o },
  );
}
