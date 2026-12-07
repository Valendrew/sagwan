// Adds entries to a file in its own format (R-FMT-03): `appendItems` for files with one.
//
// A pure function: file text in, new file text out. Where an entry goes: under the heading the
// agent names, or the only one that has entries; there, before or after the others, as the
// format says. The result is parsed and refused unless it is what was meant (Q107).
import type { Nodes } from "mdast";
import {
  findListItem,
  headingNotFound,
  insertLines,
  isBlank,
  isPlainLink,
  itemKey,
  itemLine,
  joinLines,
  lastNonBlank,
  locate,
  MarkdownError,
  openItems,
  parseDoc,
  planHeadings,
  resolveHeading,
  showPath,
  skipDuplicates,
  unchanged,
  unsafe,
  verify,
  walk,
  type AppendedItem,
  type AppendResult,
  type Doc,
  type EntryFormat,
  type Existing,
  type Heading,
} from "../markdown/index.js";
import { shapeProblems } from "./check.js";
import { findEntries, findTables, groupsOf } from "./entries.js";
import { buildEntry } from "./render.js";
import type { FileFormat, Values } from "./schema.js";
import { matchEntry, type EntryText } from "./template.js";

export interface AddRequest {
  readonly heading?: readonly string[];
  readonly createHeading?: boolean;
  readonly entries: readonly Values[];
  /** The keys (`itemKey`) of what Sagwan saved here. */
  readonly saved?: ReadonlySet<string>;
}

/** Where new entries go. */
interface Place {
  /** The line above them, 0-based; -1 for the top of the file. */
  readonly after: number;
  readonly headingLines: readonly string[];
  readonly created: readonly (readonly string[])[];
  readonly heading: readonly string[];
  /** Another entry comes right after. */
  readonly beforeOthers: boolean;
  readonly checkbox: boolean;
}

export function addEntries(fileText: string, format: FileFormat, req: AddRequest): AppendResult {
  const doc = parseDoc(fileText);
  checkFits(doc, format, req.saved ?? new Set());
  const spacing = spacingOf(doc, format);
  const built = req.entries.map((fields) => ({
    text: entryText(format, buildEntry(format, fields), spacing.underHeading),
  }));
  const { items, skipped } = skipDuplicates(existingEntries(doc, format, spacing), built);
  const warnings: string[] = [];
  const place = findPlace(doc, format, req, warnings);
  if (items.length === 0) return unchanged(fileText, place.heading, skipped, warnings);

  const kind: EntryFormat =
    format.kind === "item" ? (place.checkbox ? "checkbox" : "bullet") : format.kind;
  const added = [...place.headingLines];
  const firstLine = place.after + 1;
  const appended: AppendedItem[] = [];
  for (const { text } of items) {
    const lines = kind === "section" || kind === "row" ? text.split("\n") : [itemLine(text, kind)];
    const apart = kind === "section" && spacing.between;
    if (apart && !place.beforeOthers && firstLine + added.length > 0) added.push("");
    appended.push({ text, format: kind, line: firstLine + added.length + 1 });
    added.push(...lines);
    if (apart && place.beforeOthers) added.push("");
  }
  const text = joinLines(insertLines(doc.lines, place.after, added));
  verifyEntries(doc, text, format, place, appended);
  return {
    text,
    heading: place.heading,
    created: place.created,
    items: appended,
    skipped,
    warnings,
  };
}

/**
 * The format must still be how the user writes (Q177), by the same measure as when it was
 * learned. What Sagwan saved doesn't count: it says nothing about the user's style now.
 */
function checkFits(doc: Doc, format: FileFormat, saved: ReadonlySet<string>): void {
  const own = findEntries(doc, format).filter(
    (e) => !saved.has(itemKey(entryText(format, e, false))),
  );
  const fit = own.filter((e) => matchEntry(format, e) !== undefined).length;
  const problems = shapeProblems(format);
  if (fit * 2 < own.length)
    problems.push(`only ${String(fit)} of ${String(own.length)} entries are written that way now`);
  if (problems.length > 0)
    throw new MarkdownError(
      "FORMAT_OUTDATED",
      `nothing was saved, because the approved format no longer suits this file: ${problems.join("; ")}. The user can approve a new one on the PC that runs Sagwan, with \`npm run format:learn\` and this file's name`,
    );
}

interface Spacing {
  /** A blank line between a section's heading and its text. */
  readonly underHeading: boolean;
  /** A blank line between sections. */
  readonly between: boolean;
}

/** As in the file's last entry. */
function spacingOf(doc: Doc, format: FileFormat): Spacing {
  if (format.kind !== "section") return { underHeading: false, between: false };
  const last = findEntries(doc, format).at(-1);
  const blank = (i: number): boolean => isBlank(doc.lines[i]?.content ?? "");
  return last
    ? {
        underHeading: last.body.length === 0 || blank(last.start + 1),
        between: last.start === 0 || blank(last.start - 1),
      }
    : { underHeading: true, between: true };
}

function entryText(format: FileFormat, entry: EntryText, blankUnderHeading: boolean): string {
  if (format.kind === "item") return entry.title;
  if (format.kind === "row") return `| ${entry.body.join(" | ")} |`;
  const heading = `${"#".repeat(format.level)} ${entry.title}`;
  if (entry.body.length === 0) return heading;
  return [heading, ...(blankUnderHeading ? [""] : []), ...entry.body].join("\n");
}

/** What is already there, by its whole text (Q175). */
function existingEntries(doc: Doc, format: FileFormat, spacing: Spacing): Map<string, Existing> {
  if (format.kind === "item") return openItems(doc);
  const found = new Map<string, Existing>();
  for (const e of findEntries(doc, format)) {
    const key = itemKey(entryText(format, e, spacing.underHeading));
    if (!found.has(key)) found.set(key, { heading: e.group?.path ?? [], line: e.start + 1 });
  }
  return found;
}

function findPlace(doc: Doc, format: FileFormat, req: AddRequest, warnings: string[]): Place {
  const path = req.heading ?? [];
  const { found, parent } = resolveHeading(doc, path, warnings);
  const base = { headingLines: [], created: [], beforeOthers: false, checkbox: false };
  const entries = findEntries(doc, format);

  if (found < path.length) {
    // A new heading would need a new table; Sagwan adds only rows.
    if (!req.createHeading || format.kind === "row") throw headingNotFound(doc, path, found);
    const plan = planHeadings(doc, parent, path.slice(found));
    const level = /^#*/.exec(plan.headingLines.at(-1) ?? "")?.[0].length ?? 0;
    checkLevel(format, level, path);
    const checkbox = entries.at(-1)?.checkbox ?? false;
    const { after, headingLines, createdPaths: created } = plan;
    return { ...base, after, headingLines, created, heading: created.at(-1) ?? [], checkbox };
  }
  if (parent) checkLevel(format, parent.level, parent.path);

  if (format.kind === "row") {
    const all = findTables(doc, format);
    const under = all.filter((t) => t.group === parent);
    const inside = all.filter((t) => within(t.group, parent));
    const tables = path.length === 0 ? all : under.length > 0 ? under : inside;
    const [first, ...others] = tables;
    if (!first?.table.position)
      throw new MarkdownError(
        "TABLE_NOT_FOUND",
        `no table with the columns ${format.columns.join(", ")}${path.length ? ` under ${showPath(path)}` : ""}${choices(doc, format)}`,
      );
    if (others.some((t) => t.group !== first.group)) needHeading(doc, format);
    if (others.length > 0) warnings.push("there are several tables here; used the first");
    const { start, end } = first.table.position;
    // 0-based: the header is on start.line - 1, and the dashes are below it.
    const after = format.position === "first" ? start.line : end.line - 1;
    return { ...base, after, heading: first.group?.path ?? [] };
  }

  let group: Heading | undefined = parent;
  if (path.length === 0) {
    const groups = groupsOf(doc, format);
    if (groups.length > 1) needHeading(doc, format);
    group = groups[0];
  }
  const own = entries.filter((e) => e.group === group);
  const heading = group?.path ?? [];
  const checkbox = (own.at(-1) ?? entries.at(-1))?.checkbox ?? false;
  const [first] = own;
  const last = own.at(-1);
  if (first && format.position === "first")
    return { ...base, after: first.start - 1, heading, beforeOthers: true, checkbox };
  if (last) return { ...base, after: last.end, heading, checkbox };
  const after = group
    ? (lastNonBlank(doc.lines, group.endLine + 1, group.ownEnd) ?? group.endLine)
    : (lastNonBlank(doc.lines, 0, doc.lines.length) ?? -1);
  return { ...base, after, heading, checkbox };
}

function within(heading: Heading | undefined, ancestor: Heading | undefined): boolean {
  for (let h = heading; h; h = h.parent) if (h === ancestor) return true;
  return false;
}

/** Entries that are headings go under a higher heading. */
function checkLevel(format: FileFormat, level: number, path: readonly string[]): void {
  if (format.kind === "section" && level >= format.level)
    throw new MarkdownError(
      "HEADING_NEEDED",
      `${showPath(path)} can't contain entries, which are headings of level ${String(format.level)}; use a heading above that level`,
    );
}

function choices(doc: Doc, format: FileFormat): string {
  const paths = groupsOf(doc, format).flatMap((h) => (h ? [JSON.stringify(h.path)] : []));
  return paths.length > 0 ? `; the headings with entries are:\n${paths.join("\n")}` : "";
}

function needHeading(doc: Doc, format: FileFormat): never {
  throw new MarkdownError(
    "HEADING_NEEDED",
    `this file has entries in several places: say which \`heading\`${choices(doc, format)}`,
  );
}

// ---- The check after adding (Q107) -------------------------------------------------------

const REFERENCES = new Set(["image", "imageReference", "linkReference", "footnoteReference"]);

function verifyEntries(
  before: Doc,
  text: string,
  format: FileFormat,
  place: Place,
  added: readonly AppendedItem[],
): void {
  const headings = place.headingLines
    .map((line, i) => ({ index: place.after + 1 + i, line }))
    .filter((h) => h.line !== "");
  if (format.kind === "section")
    for (const a of added) headings.push({ index: a.line - 1, line: a.text.split("\n")[0] ?? "" });
  verify(before, text, { headings, items: [] });

  const after = parseDoc(text);
  if (findEntries(after, format).length !== findEntries(before, format).length + added.length)
    unsafe("the new entries would not be read as entries here");
  const fixed = [format.title, ...format.body].flat().flatMap((p) => [p.before, p.after]);
  for (const entry of added) {
    const from = entry.line - 1;
    const range = locate(after, entry).find((r) => r.from === from);
    if (!range) unsafe(`the entry on line ${String(entry.line)} would be read as something else`);
    if (format.kind === "row") {
      const row = findEntries(after, format).find((e) => e.start === from);
      if (!row || `| ${row.body.join(" | ")} |` !== entry.text)
        unsafe(`the row on line ${String(entry.line)} would not have the cells it should`);
    }
    if (format.kind === "item") {
      const li = findListItem(after.root, entry.line);
      const checkboxOk = entry.format === "checkbox" ? li?.checked === false : li?.checked == null;
      if (!checkboxOk || li?.children.length !== 1 || li.children[0]?.type !== "paragraph")
        unsafe(`line ${String(entry.line)} would not be a single list item`);
    }
    walk(after.root, (n) => {
      const line = (n.position?.start.line ?? 0) - 1;
      if (line < range.from || line > range.to) return;
      if (!isRisky(n, text)) return;
      // The user's own links and images, in the text every entry repeats, are theirs to have.
      const shown = text.slice(n.position?.start.offset, n.position?.end.offset);
      if (!fixed.some((f) => f.includes(shown)))
        unsafe(`line ${String(line + 1)} would contain ${shown}, which agents may not write`);
    });
  }
}

function isRisky(n: Nodes, text: string): boolean {
  return REFERENCES.has(n.type) || (n.type === "link" && !isPlainLink(n, text));
}
