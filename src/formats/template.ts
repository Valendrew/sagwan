// Entries and their fields, both ways: `matchEntry` takes an entry apart, `renderEntry` builds
// one. A part whose optional field is absent disappears with the fixed text around it.
//
// Not regular expressions: the template comes from an LLM, and a bad one must not hang Sagwan.
// A field ends at the first place where the fixed text after it appears.
import type { FileFormat, Part, Values } from "./schema.js";

/** An entry as it is in a file, in the same pieces as its format. */
export interface EntryText {
  readonly title: string;
  /** section: its lines, without blank ones at the ends. row: its cells. */
  readonly body: readonly string[];
}

/** The entry's fields, or undefined if it isn't written in this format, to the letter. */
export function matchEntry(format: FileFormat, entry: EntryText): Values | undefined {
  const required = requiredFields(format);
  const title = format.kind === "row" ? {} : matchParts(format.title, entry.title, {}, required);
  if (!title) return undefined;
  const isSection = format.kind === "section";
  const lines = isSection ? entry.body.filter((l) => l.trim() !== "") : entry.body;
  const body = isSection ? format.body.filter((l) => l.length > 0) : format.body;
  const values = matchLines(body, lines, title, required, isSection);
  if (!values) return undefined;
  const built = renderEntry(format, values);
  return built.title === entry.title && built.body.join("\n") === entry.body.join("\n")
    ? values
    : undefined;
}

export function renderEntry(format: FileFormat, values: Values): EntryText {
  const title = renderParts(format.title, values);
  if (format.kind !== "section")
    return { title, body: format.body.map((cell) => renderParts(cell, values)) };
  const lines: string[] = [];
  for (const line of format.body) {
    const absent = hasField(line) && line.every((p) => p.field === "" || !present(values, p.field));
    if (absent) continue;
    const text = renderParts(line, values);
    // Where an optional line disappears, one blank line is left, not two.
    if (text !== "" || (lines.length > 0 && lines.at(-1) !== "")) lines.push(text);
  }
  while (lines.at(-1) === "") lines.pop();
  return { title, body: lines };
}

export function requiredFields(format: FileFormat): ReadonlySet<string> {
  return new Set(format.fields.filter((f) => f.required).map((f) => f.name));
}

function present(values: Values, field: string): boolean {
  return Object.hasOwn(values, field);
}

function hasField(line: readonly Part[]): boolean {
  return line.some((p) => p.field !== "");
}

function renderParts(parts: readonly Part[], values: Values): string {
  return parts
    .map((p) => {
      if (p.field === "") return p.before + p.after;
      return present(values, p.field) ? p.before + (values[p.field] ?? "") + p.after : "";
    })
    .join("");
}

function matchLines(
  template: readonly (readonly Part[])[],
  lines: readonly string[],
  values: Values,
  required: ReadonlySet<string>,
  canSkip: boolean,
): Values | undefined {
  const [first, ...rest] = template;
  if (!first) return lines.length === 0 ? values : undefined;
  if (lines.length > template.length) return undefined;
  const [line, ...others] = lines;
  if (line !== undefined) {
    const found = matchParts(first, line, values, required);
    const all = found && matchLines(rest, others, found, required, canSkip);
    if (all) return all;
  }
  const optional = hasField(first) && first.every((p) => p.field === "" || !required.has(p.field));
  return canSkip && optional ? matchLines(rest, lines, values, required, canSkip) : undefined;
}

/** Tries an optional part as there first, then as absent. */
function matchParts(
  parts: readonly Part[],
  text: string,
  values: Values,
  required: ReadonlySet<string>,
): Values | undefined {
  const [part, ...rest] = parts;
  if (!part) return text === "" ? values : undefined;
  if (part.field === "") {
    const fixed = part.before + part.after;
    return text.startsWith(fixed)
      ? matchParts(rest, text.slice(fixed.length), values, required)
      : undefined;
  }
  if (text.startsWith(part.before)) {
    const from = text.slice(part.before.length);
    for (const end of fieldEnds(part, rest, from, required)) {
      const value = from.slice(0, end);
      if (value.trim() === "") continue;
      // A field used twice must say the same thing both times.
      if (present(values, part.field) && values[part.field] !== value) continue;
      const after = from.slice(end + part.after.length);
      const found = matchParts(rest, after, { ...values, [part.field]: value }, required);
      if (found) return found;
    }
  }
  return required.has(part.field) ? undefined : matchParts(rest, text, values, required);
}

/** Where a field may end: before each piece of fixed text that can follow it, or at the end. */
function fieldEnds(
  part: Part,
  rest: readonly Part[],
  text: string,
  required: ReadonlySet<string>,
): number[] {
  const ends: number[] = [];
  let canBeLast = true;
  for (const next of rest) {
    const follows = part.after + next.before + (next.field === "" ? next.after : "");
    const at = follows === "" ? -1 : text.indexOf(follows, 1);
    if (at >= 0) ends.push(at);
    if (next.field === "" || required.has(next.field)) {
      canBeLast = false;
      break;
    }
  }
  if (canBeLast && text.endsWith(part.after)) ends.push(text.length - part.after.length);
  return ends;
}
