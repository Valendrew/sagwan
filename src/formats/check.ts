// Checks a proposed format against the file it describes (R-CFG-04). The LLM's word is never
// taken: each entry in the file is taken apart with the format and must be rebuilt to the letter.
import { parseDoc } from "../markdown/index.js";
import { findEntries } from "./entries.js";
import type { FileFormat, Part, Values } from "./schema.js";
import { matchEntry, requiredFields } from "./template.js";

/** Bounds on a format, so that checking it stays quick. */
const MAX_FIELDS = 20;
const MAX_PARTS = 8;
const MAX_LINES = 20;

export interface FormatCheck {
  /** Why the format is wrong; empty if it can be proposed. */
  readonly problems: readonly string[];
  /** Entries in the file, and how many of them the format rebuilds exactly. */
  readonly total: number;
  readonly matched: number;
  /** The format makes sense, but the file has nothing of its kind. */
  readonly noEntries: boolean;
  /** The entry that uses the most fields. */
  readonly sample?: { readonly source: string; readonly values: Values };
  /** Entries written differently. */
  readonly different: readonly string[];
}

export function checkFormat(fileText: string, format: FileFormat): FormatCheck {
  const problems = shapeProblems(format);
  if (problems.length > 0)
    return { problems, total: 0, matched: 0, noEntries: false, different: [] };

  const entries = findEntries(parseDoc(fileText), format);
  const different: string[] = [];
  let matched = 0;
  let sample: FormatCheck["sample"];
  for (const entry of entries) {
    const values = matchEntry(format, entry);
    if (!values) {
      different.push(entry.source);
      continue;
    }
    matched++;
    if (Object.keys(values).length > Object.keys(sample?.values ?? {}).length)
      sample = { source: entry.source, values };
  }
  const noEntries = entries.length === 0;
  if (noEntries) problems.push("no such entries in the file");
  else if (matched * 2 < entries.length)
    problems.push(
      `only ${String(matched)} of the ${String(entries.length)} entries are written exactly like this`,
    );
  return {
    problems,
    total: entries.length,
    matched,
    noEntries,
    different,
    ...(sample ? { sample } : {}),
  };
}

/** What is wrong with the format itself, whatever the file. */
export function shapeProblems(format: FileFormat): string[] {
  const { kind, fields, title, body, columns } = format;
  const problems: string[] = [];
  const names = fields.map((f) => f.name);
  const lines = [title, ...body];
  const used = new Set(lines.flat().map((p) => p.field));
  used.delete("");

  if (names.length === 0) problems.push("there are no fields");
  if (names.length > MAX_FIELDS) problems.push(`more than ${String(MAX_FIELDS)} fields`);
  if (body.length > MAX_LINES) problems.push(`more than ${String(MAX_LINES)} lines`);
  if (new Set(names).size < names.length) problems.push("two fields have the same name");
  for (const n of names) {
    if (!/^[a-z][a-z0-9_]{0,39}$/.test(n)) problems.push(`field name ${n} is not snake_case`);
    if (!used.has(n)) problems.push(`field ${n} is not used: remove it from fields`);
  }
  for (const n of used) if (!names.includes(n)) problems.push(`field ${n} is not listed in fields`);

  for (const line of lines) {
    if (line.length > MAX_PARTS) problems.push(`more than ${String(MAX_PARTS)} parts in a line`);
    if (line.some((p) => /[\r\n]/.test(p.before + p.after)))
      problems.push("fixed text contains a line break; use one array per line");
    for (const [a, b] of inseparable(line))
      problems.push(
        `nothing but spaces separates the fields ${a} and ${b}, so a program can't tell where one ends: make them one field`,
      );
  }

  if (kind === "section" && (format.level < 1 || format.level > 6))
    problems.push("a section's level must be 1 to 6");
  if (kind !== "row" && title.length === 0) problems.push("title is empty");
  if (kind !== "row" && !title.some((p) => requiredFields(format).has(p.field)))
    problems.push("title has no required field");
  // `[ ] `, or `[{done}] ` with the tick as a field; `[{label}](…` is a link.
  const start = (title[0]?.before ?? "") + "x" + (title[0]?.after ?? "");
  if (kind === "item" && /^(?:[-*+] |\[[ xX]\] ?)(?!\()/.test(start))
    problems.push("an item's title includes its bullet or checkbox: leave them out");
  if (kind === "item" && body.length > 0) problems.push("an item has no body");
  if (kind === "row" && title.length > 0) problems.push("a row has no title");
  if (kind === "row" && body.length !== columns.length)
    problems.push("a row needs one body entry per column");
  return problems;
}

/**
 * Neighbouring fields with only spaces between them. A field ends where the fixed text after it
 * begins, so the first would end at its first space.
 */
function inseparable(line: readonly Part[]): [string, string][] {
  const pairs: [string, string][] = [];
  let previous = "";
  let between = "";
  for (const { before, field, after } of line) {
    between += before;
    if (field !== "") {
      if (previous !== "" && between.trim() === "") pairs.push([previous, field]);
      previous = field;
      between = "";
    }
    between += after;
  }
  return pairs;
}
