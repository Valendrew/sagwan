// Checks a proposed format against the file it describes (R-CFG-04). The LLM's word is never
// taken: each entry in the file is taken apart with the format and must be rebuilt to the letter.
import type { Table } from "mdast";
import { listItems, parseDoc, type Doc } from "../markdown/index.js";
import type { FileFormat, Part, Values } from "./schema.js";
import { matchEntry, requiredFields, type EntryText } from "./template.js";

/** Bounds on a format, so that checking it stays quick. */
const MAX_FIELDS = 20;
const MAX_PARTS = 8;
const MAX_LINES = 20;

interface Found extends EntryText {
  /** The entry as it is in the file. */
  readonly source: string;
}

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

function findEntries(doc: Doc, format: FileFormat): Found[] {
  if (format.kind === "item")
    return listItems(doc.text)
      .items.filter((i) => i.depth === 0)
      .map((i) => ({ title: i.text, body: [], source: i.text }));

  if (format.kind === "section")
    return doc.headings
      .filter((h) => h.level === format.level)
      .map((h) => {
        const lines = doc.lines.slice(h.startLine, h.sectionEnd).map((l) => l.content);
        const body = trimBlank(lines.slice(h.endLine - h.startLine + 1));
        return { title: h.title, body, source: trimBlank(lines).join("\n") };
      });

  return doc.root.children
    .filter((n): n is Table => n.type === "table")
    .flatMap((table) => {
      const [header, ...rows] = table.children;
      const titles = header ? cells(doc, header) : [];
      if (titles.join("\n") !== format.columns.join("\n")) return [];
      return rows.map((row) => ({
        title: "",
        body: cells(doc, row),
        source: doc.text.slice(row.position?.start.offset, row.position?.end.offset),
      }));
    });
}

function cells(doc: Doc, row: Table["children"][number]): string[] {
  return row.children.map((cell) => {
    const start = cell.children[0]?.position?.start.offset;
    const end = cell.children.at(-1)?.position?.end.offset;
    return start === undefined ? "" : doc.text.slice(start, end);
  });
}

function trimBlank(lines: readonly string[]): string[] {
  const from = lines.findIndex((l) => l.trim() !== "");
  const to = lines.findLastIndex((l) => l.trim() !== "");
  return from < 0 ? [] : lines.slice(from, to + 1);
}

/** What is wrong with the format itself, whatever the file. */
function shapeProblems(format: FileFormat): string[] {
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
    if (line.some((p, i) => touches(p, line[i + 1])))
      problems.push("two fields have no fixed text between them");
  }

  if (kind === "section" && (format.level < 1 || format.level > 6))
    problems.push("a section's level must be 1 to 6");
  if (kind !== "row" && title.length === 0) problems.push("title is empty");
  if (kind !== "row" && !title.some((p) => requiredFields(format).has(p.field)))
    problems.push("title has no required field");
  if (kind === "item" && /^(?:[-*+] |\[)/.test(title[0]?.before ?? ""))
    problems.push("an item's title includes its bullet or checkbox: leave them out");
  if (kind === "item" && body.length > 0) problems.push("an item has no body");
  if (kind === "row" && title.length > 0) problems.push("a row has no title");
  if (kind === "row" && body.length !== columns.length)
    problems.push("a row needs one body entry per column");
  return problems;
}

function touches(part: Part, next: Part | undefined): boolean {
  return (
    next !== undefined && part.field !== "" && next.field !== "" && part.after + next.before === ""
  );
}
