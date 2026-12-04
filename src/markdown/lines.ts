// A file as lines that keep their own line endings, so an edit never rewrites the endings
// of lines it didn't touch (CRLF stays CRLF, a missing final newline stays missing until
// Sagwan appends after that line).
//
// Line endings follow CommonMark: "\r\n", "\n" or a lone "\r", so line numbers here match
// the parser's positions.

export interface Line {
  readonly content: string;
  /** "" only for the last line of a file without a final newline. */
  readonly eol: string;
}

export function splitLines(text: string): Line[] {
  const lines: Line[] = [];
  const re = /\r\n|\r|\n/g;
  let start = 0;
  for (let m = re.exec(text); m !== null; m = re.exec(text)) {
    lines.push({ content: text.slice(start, m.index), eol: m[0] });
    start = m.index + m[0].length;
  }
  if (start < text.length) lines.push({ content: text.slice(start), eol: "" });
  return lines;
}

export function joinLines(lines: readonly Line[]): string {
  return lines.map((l) => l.content + l.eol).join("");
}

/** The ending new lines get: the file's first line ending, or "\n" in a one-line file. */
export function preferredEol(lines: readonly Line[]): string {
  return lines.find((l) => l.eol !== "")?.eol ?? "\n";
}

export function isBlank(content: string): boolean {
  return /^[ \t]*$/.test(content);
}

/**
 * Inserts `added` after line index `after` (-1 means at the top). A line without an ending
 * gets one first: Obsidian on the phone saves notes without a final newline (ticket 1.4),
 * and appending to such a line would glue the two together.
 */
export function insertLines(
  lines: readonly Line[],
  after: number,
  added: readonly string[],
): Line[] {
  const eol = preferredEol(lines);
  const out = lines.slice();
  const prev = out[after];
  if (prev?.eol === "") out[after] = { content: prev.content, eol };
  const newLines = added.map((content) => ({ content, eol }));
  out.splice(after + 1, 0, ...newLines);
  return out;
}
