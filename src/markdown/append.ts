// Append items under a heading (R-WRT-01, R-CFG-03, R-MEM-02, R-WRT-10).
//
// A pure function: file text in, new file text out. The writer (2.4, 2.5) does the I/O.
//
// 1. Check every item text (and every heading title Sagwan will create) against the grammar.
// 2. Resolve the heading path from the top (Q103): exact titles, ignoring case and spacing;
//    a duplicate uses the first match and warns; no match is HEADING_NOT_FOUND with the
//    outline, unless `createHeading` creates the missing parts like `mkdir -p`.
// 3. Insert after the last non-blank line of the heading's own content (above its first
//    sub-heading), or at the end of the file with no heading.
// 4. Parse the result and refuse it unless each new line is exactly the list item intended
//    and nothing else in the file changed meaning (Q107).
import type { Link, Nodes, Root } from "mdast";
import { MarkdownError } from "./errors.js";
import { insertLines, isBlank, joinLines, type Line } from "./lines.js";
import {
  formatAbove,
  MAX_PATH_PARTS,
  headingNotFound,
  nodesIn,
  parseDoc,
  type Doc,
  type Format,
  type Heading,
} from "./outline.js";
import type { EntryFormat } from "./locate.js";
import { checkText } from "./text.js";

export interface AppendItem {
  readonly text: string;
  /** Omitted: copy the item directly above, else `bullet` (Q79). */
  readonly format?: Format;
}

export interface AppendRequest {
  /** Heading titles from a top-level heading, at most 3 (Q102–Q104). Omitted: end of file. */
  readonly heading?: readonly string[];
  readonly createHeading?: boolean;
  readonly items: readonly AppendItem[];
}

/** An item not written because it is already there (R-WRT-08, Q83, Q110). */
export interface SkippedItem {
  readonly text: string;
  /** `file`: an open item in the file has the same text; `call`: an earlier item in this call. */
  readonly reason: "file" | "call";
  /** For `file`: the heading path above the existing item ([] before any heading)… */
  readonly heading?: readonly string[];
  /** …and its 1-based line in the file as it was. */
  readonly line?: number;
  /** For `file`: the save that wrote it, according to the receipt log (Q128). */
  readonly savedBy?: string;
}

export interface AppendedItem {
  readonly text: string;
  readonly format: EntryFormat;
  /** 1-based line in the new file. */
  readonly line: number;
}

export interface AppendResult {
  readonly text: string;
  /** The heading path the items went under, as written in the file; [] for end of file. */
  readonly heading: readonly string[];
  /** Paths of the headings Sagwan created, top first. */
  readonly created: readonly (readonly string[])[];
  readonly items: readonly AppendedItem[];
  readonly skipped: readonly SkippedItem[];
  readonly warnings: readonly string[];
}

const DEFAULT_TOP_LEVEL = 2;

/** How a path is shown in messages and receipts: `Work › CI/CD`. */
export function showPath(path: readonly string[]): string {
  return path.join(" › ");
}

export function appendItems(fileText: string, req: AppendRequest): AppendResult {
  const checked = req.items.map((item) => ({ ...item, text: checkText("item", item.text) }));
  const path = req.heading ?? [];
  if (path.length > MAX_PATH_PARTS)
    throw new MarkdownError(
      "HEADING_TOO_DEEP",
      `heading path ${showPath(path)} has ${String(path.length)} parts; the limit is ${String(MAX_PATH_PARTS)}`,
      { heading: path },
    );

  const doc = parseDoc(fileText);
  const { items, skipped } = skipDuplicates(openItems(doc), checked);
  const warnings: string[] = [];
  const { found, parent } = resolveHeading(doc, path, warnings);

  let after: number;
  let headingLines: string[] = [];
  let createdPaths: string[][] = [];
  let defaultFormat: Format = "bullet";
  if (found < path.length) {
    if (!req.createHeading) {
      throw headingNotFound(doc, path, found);
    }
    if (items.length === 0) return unchanged(fileText, [], skipped, warnings);
    ({ after, headingLines, createdPaths } = planHeadings(doc, parent, path.slice(found)));
  } else if (parent) {
    after = lastNonBlank(doc.lines, parent.endLine + 1, parent.ownEnd) ?? parent.endLine;
    defaultFormat = formatAbove(doc, parent.endLine + 1, parent.ownEnd) ?? "bullet";
  } else {
    after = lastNonBlank(doc.lines, 0, doc.lines.length) ?? -1;
    defaultFormat = formatAbove(doc, 0, doc.lines.length) ?? "bullet";
  }

  const resolvedPath = parent ? [...parent.path] : [];
  if (items.length === 0) return unchanged(fileText, resolvedPath, skipped, warnings);

  if (headingLines.length === 0)
    checkList(
      doc,
      resolvedPath,
      parent ? parent.endLine + 1 : 0,
      parent?.ownEnd ?? doc.lines.length,
    );

  const rendered = items.map((item) => {
    const format = item.format ?? defaultFormat;
    return { text: item.text, format, line: itemLine(item.text, format) };
  });
  const lines = insertLines(doc.lines, after, [...headingLines, ...rendered.map((r) => r.line)]);
  const text = joinLines(lines);
  const firstItem = after + 1 + headingLines.length;
  const appended = rendered.map((r, i) => ({
    text: r.text,
    format: r.format,
    line: firstItem + i + 1,
  }));

  verify(doc, text, {
    headings: headingLines
      .map((l, i) => ({ index: after + 1 + i, line: l }))
      .filter((h) => h.line !== ""),
    items: appended,
  });

  return {
    text,
    heading: createdPaths.at(-1) ?? resolvedPath,
    created: createdPaths,
    items: appended,
    skipped,
    warnings,
  };
}

/** Items go only where a list ends, or where there is nothing (Q178). */
function checkList(doc: Doc, path: readonly string[], from: number, to: number): void {
  const last = nodesIn(doc, from, to).at(-1);
  if (!last || last.type === "list" || last.type === "heading") return;
  throw new MarkdownError(
    "NOT_A_LIST",
    `nothing was saved: ${path.length ? showPath(path) : "the file"} ends with something other than a list (${last.type}). Use another heading or, if entries there have a format of their own, the user can approve it on the PC that runs Sagwan, with \`npm run format:learn\` and this file's name`,
  );
}

/** The line written for an item; undo looks for exactly this (Q129). */
export function itemLine(text: string, format: Format): string {
  return (format === "checkbox" ? "- [ ] " : "- ") + text;
}

export function unchanged(
  text: string,
  heading: readonly string[],
  skipped: readonly SkippedItem[],
  warnings: readonly string[],
): AppendResult {
  return { text, heading, created: [], items: [], skipped, warnings };
}

/**
 * The comparison key of an item (Q83, Q110): NFC, case and spacing ignored, without the
 * bullet or checkbox and without a trailing block ID (Sagwan's `^sg-…` or any other).
 * Formatting counts: `**Buy** milk` and `Buy milk` differ.
 */
export function itemKey(text: string): string {
  return text
    .normalize("NFC")
    .replace(/^\s*\[[ xX]\]\s+/, "")
    .replace(/\s\^[A-Za-z0-9-]+\s*$/, "")
    .replace(/\s+/g, " ")
    .trim()
    .toLowerCase();
}

/** Open items already in the file: bullets and unticked checkboxes, at any depth. */
export type Existing = Required<Pick<SkippedItem, "heading" | "line">>;

export function openItems(doc: Doc): Map<string, Existing> {
  const found = new Map<string, Existing>();
  walk(doc.root, (n) => {
    if (n.type !== "listItem" || n.checked === true) return;
    const para = n.children[0];
    const p = para?.type === "paragraph" ? para.position : undefined;
    if (!p) return;
    const text = doc.text.slice(p.start.offset, p.end.offset);
    const key = itemKey(text);
    if (key === "" || found.has(key)) return;
    const line = p.start.line;
    const above = doc.headings.filter((h) => h.startLine < line).at(-1);
    found.set(key, {
      heading: above ? [...above.path] : [],
      line,
    });
  });
  return found;
}

export function skipDuplicates<T extends { text: string }>(
  existing: ReadonlyMap<string, Existing>,
  items: readonly T[],
): { items: T[]; skipped: SkippedItem[] } {
  const seen = new Set<string>();
  const kept: T[] = [];
  const skipped: SkippedItem[] = [];
  for (const item of items) {
    const key = itemKey(item.text);
    const there = existing.get(key);
    if (there) skipped.push({ text: item.text, reason: "file", ...there });
    else if (seen.has(key)) skipped.push({ text: item.text, reason: "call" });
    else {
      seen.add(key);
      kept.push(item);
    }
  }
  return { items: kept, skipped };
}

function normalise(title: string): string {
  return title.normalize("NFC").trim().replace(/\s+/g, " ").toLowerCase();
}

/** How many leading parts of `path` exist, and the deepest heading found. */
export function resolveHeading(
  doc: Doc,
  path: readonly string[],
  warnings: string[],
): { found: number; parent: Heading | undefined } {
  let candidates = doc.top;
  let parent: Heading | undefined;
  let found = 0;
  for (const part of path) {
    const matches = candidates.filter((h) => normalise(h.title) === normalise(part));
    const first = matches[0];
    if (!first) break;
    if (matches.length > 1)
      warnings.push(
        `heading ${showPath(first.path)} appears ${String(matches.length)} times (lines ${matches
          .map((m) => String(m.startLine + 1))
          .join(", ")}); used the first`,
      );
    parent = first;
    candidates = first.children;
    found++;
  }
  return { found, parent };
}

/**
 * Where and how to create the missing parts of a path (Q104). A child goes at the end of
 * its parent's section, one level below it; a top-level heading goes at the end of the file,
 * at the level of the last top-level heading, or `##` in a file without headings.
 */
export function planHeadings(
  doc: Doc,
  parent: Heading | undefined,
  missing: readonly string[],
): { after: number; headingLines: string[]; createdPaths: string[][] } {
  const titles = missing.map((t) => checkText("heading", t));
  const firstLevel = parent ? parent.level + 1 : (doc.top.at(-1)?.level ?? DEFAULT_TOP_LEVEL);
  const deepest = firstLevel + titles.length - 1;
  if (deepest > 6)
    throw new MarkdownError(
      "HEADING_TOO_DEEP",
      `creating ${showPath(missing)} would need a level ${String(deepest)} heading; Markdown stops at 6`,
      { heading: missing },
    );
  const after = parent
    ? (lastNonBlank(doc.lines, parent.endLine + 1, parent.sectionEnd) ?? parent.endLine)
    : (lastNonBlank(doc.lines, 0, doc.lines.length) ?? -1);
  const headingLines: string[] = [];
  const createdPaths: string[][] = [];
  let path = parent ? [...parent.path] : [];
  titles.forEach((title, i) => {
    // A blank line before each new heading, except at the very top of an empty file.
    if (after >= 0 || i > 0) headingLines.push("");
    headingLines.push(`${"#".repeat(firstLevel + i)} ${title}`);
    path = [...path, title];
    createdPaths.push(path);
  });
  return { after, headingLines, createdPaths };
}

/** The last non-blank line index in [from, to), if any. */
export function lastNonBlank(lines: readonly Line[], from: number, to: number): number | undefined {
  for (let i = to - 1; i >= from; i--) if (!isBlank(lines[i]?.content ?? "")) return i;
  return undefined;
}

export function unsafe(message: string, line?: number): never {
  throw new MarkdownError("INSERT_UNSAFE", message, line === undefined ? {} : { line });
}

// ---- The after-insert check (Q107) -------------------------------------------------------

interface Expected {
  /** 0-based line index and text of each created heading line. */
  readonly headings: readonly { index: number; line: string }[];
  readonly items: readonly AppendedItem[];
}

const INLINE_ALLOWED = new Set(["text", "emphasis", "strong", "delete", "link"]);

export function verify(before: Doc, afterText: string, expected: Expected): void {
  const after = parseDoc(afterText);

  // The outline is unchanged apart from the headings Sagwan created.
  const createdAt = new Set(expected.headings.map((h) => h.index));
  const shape = (hs: readonly Heading[]): string =>
    JSON.stringify(hs.map((h) => [h.level, normalise(h.title)]));
  if (shape(after.headings.filter((h) => !createdAt.has(h.startLine))) !== shape(before.headings))
    unsafe("the write would change the file's existing headings");
  for (const h of expected.headings) {
    const made = after.headings.find((a) => a.startLine === h.index && a.endLine === h.index);
    if (!made || `${"#".repeat(made.level)} ${made.title}` !== h.line)
      unsafe(
        `the new heading on line ${String(h.index + 1)} would not be read as a heading`,
        h.index + 1,
      );
  }

  // Link definitions are unchanged: no line may define or redefine a reference.
  if (definitions(after.root) !== definitions(before.root))
    unsafe("the write would change the file's link definitions");

  // Each new line is exactly one list item of allowed inline content.
  for (const item of expected.items) {
    const li = findListItem(after.root, item.line);
    if (!li)
      unsafe(
        `line ${String(item.line)} would not be a list item here: something above it (an unclosed code block or HTML block?) swallows it`,
        item.line,
      );
    const checkedOk = item.format === "checkbox" ? li.checked === false : li.checked == null;
    const para = li.children[0];
    if (!checkedOk || li.children.length !== 1 || para?.type !== "paragraph")
      unsafe(
        `line ${String(item.line)} would not render as a single ${item.format} item`,
        item.line,
      );
    const bad = disallowedInline(para, afterText);
    if (bad)
      unsafe(
        `line ${String(item.line)} would render ${bad} here (a reference defined elsewhere in the file?)`,
        item.line,
      );
  }
}

export function definitions(root: Root): string {
  const ids: string[] = [];
  walk(root, (n) => {
    if (n.type === "definition" || n.type === "footnoteDefinition") ids.push(n.identifier);
  });
  return JSON.stringify(ids.sort());
}

export function walk(node: Nodes, visit: (n: Nodes) => void, leave?: (n: Nodes) => void): void {
  visit(node);
  if ("children" in node) for (const c of node.children) walk(c, visit, leave);
  leave?.(node);
}

/** The list item that starts and ends on 1-based `line`, directly inside a top-level list. */
export function findListItem(root: Root, line: number) {
  for (const n of root.children) {
    if (n.type !== "list") continue;
    for (const li of n.children)
      if (li.position?.start.line === line && li.position.end.line === line) return li;
  }
  return undefined;
}

/** The first inline node that isn't allowed, described; undefined if all are fine. */
function disallowedInline(para: Nodes, source: string): string | undefined {
  let bad: string | undefined;
  walk(para, (n) => {
    if (bad || n === para) return;
    if (!INLINE_ALLOWED.has(n.type)) {
      bad = `a ${n.type}`;
      return;
    }
    if (n.type === "link") {
      if (!isPlainLink(n, source)) bad = "a link that isn't a plain https address";
    }
  });
  return bad;
}

/** Only an address written out, so no target is hidden, and only https or email (Q176). */
export function isPlainLink(link: Link, source: string): boolean {
  const p = link.position;
  const shown = p ? source.slice(p.start.offset, p.end.offset) : "";
  const child = link.children[0];
  const visible = link.children.length === 1 && child?.type === "text" && child.value === shown;
  return visible && /^(https:\/\/|mailto:)/i.test(link.url);
}
