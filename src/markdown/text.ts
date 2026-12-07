// The text grammar for item text and heading titles (R-WRT-10, Q106, Q108).
//
// The agent controls the words; Sagwan controls the structure around them (the `- ` or
// `- [ ] ` prefix, the `##`). This check keeps the words from carrying
// structure or active content of their own: line breaks that forge headings, remote images
// that leak data when the note is viewed, links whose target is hidden behind other text,
// code that plugins run, comments that hide the rest of a note, fake markers.
//
// Text outside the grammar is refused, never rewritten: the agent rephrases. The parser
// check in append.ts then catches what a line picks up from its place in the file (Q107).
import { MarkdownError } from "./errors.js";

/** `field`: one field of an entry, in a file with a format (Q167). */
export type TextField = "item" | "heading" | "field";

/** Longest accepted text, in Unicode code points (Q106). */
export const MAX_TEXT_LENGTH = 500;
/** A field may be a whole paragraph; this only stops a document pasted by mistake (Q172). */
export const MAX_FIELD_LENGTH = 10_000;

export type TextReason =
  | "EMPTY"
  | "TOO_LONG"
  | "LINE_BREAK"
  | "CONTROL_CHAR"
  | "INVISIBLE_CHAR"
  | "NO_LETTER_OR_DIGIT"
  | "LEADING_MARKER"
  | "IMAGE_OR_EMBED"
  | "BRACKET"
  | "WIKILINK_ALIAS"
  | "HTML"
  | "CODE"
  | "COMMENT"
  | "ENTITY"
  | "SAGWAN_MARKER"
  | "BLOCK_ID"
  | "URL_SCHEME"
  | "DATAVIEW_FIELD"
  | "TASKS_METADATA"
  | "CLOSING_HASHES";

interface Rule {
  readonly reason: TextReason;
  readonly re: RegExp;
  readonly message: string;
  readonly fields?: readonly TextField[];
}

// Checked in order; the first match is reported. Every regex is global-free and finds the
// earliest occurrence, which becomes the error's excerpt.
const RULES: readonly Rule[] = [
  { reason: "LINE_BREAK", re: /[\r\n\u2028\u2029\u0085]/, message: "must be one line" },
  {
    reason: "CONTROL_CHAR",
    // eslint-disable-next-line no-control-regex -- finding control characters is the point
    re: /[\u0000-\u001f\u007f-\u009f]/,
    message: "must not contain control characters (tabs included)",
  },
  {
    reason: "INVISIBLE_CHAR",
    re: /[\u061c\u200b\u200e\u200f\u202a-\u202e\u2060\u2066-\u2069\ufeff]/,
    message: "must not contain invisible or text-direction characters",
  },
  {
    reason: "LEADING_MARKER",
    re: /^(?:[-*+](?:\s|$)|\d{1,9}[.)](?:\s|$)|#|>|\[[ xX]\])/,
    message: "must not start with a list, checkbox, heading or quote marker; Sagwan adds those",
  },
  { reason: "IMAGE_OR_EMBED", re: /!\[/, message: "must not contain images or embeds (`![`)" },
  { reason: "HTML", re: /</, message: "must not contain `<` (HTML, comments, autolinks)" },
  { reason: "CODE", re: /`|~~~/, message: "must not contain backticks or code fences" },
  { reason: "COMMENT", re: /%%/, message: "must not contain `%%` (Obsidian comments)" },
  {
    reason: "ENTITY",
    re: /&(?:#\d+|#[xX][0-9a-fA-F]+|[A-Za-z][A-Za-z0-9]*);/,
    message: "must not contain HTML character references like `&#8238;`",
  },
  {
    reason: "SAGWAN_MARKER",
    re: /\^sg-/i,
    message: "must not contain `^sg-`, which Sagwan has used for its own marks",
  },
  {
    reason: "BLOCK_ID",
    re: /\s\^[A-Za-z0-9-]+$/,
    message: "must not end with a block ID (` ^id`)",
    fields: ["heading"],
  },
  {
    reason: "URL_SCHEME",
    re: /\b(?!https:\/\/)[A-Za-z][A-Za-z0-9+.-]*:\/\/|\bwww\.|\b(?:javascript|data|vbscript|file|obsidian):/i,
    message: "may contain web addresses only in full, starting with `https://`",
  },
  {
    reason: "DATAVIEW_FIELD",
    re: /::/,
    message: "must not contain `::` (Dataview inline fields)",
  },
  {
    reason: "TASKS_METADATA",
    re: /[\u{1F4C5}\u{23F3}\u{1F6EB}\u{2795}\u{2705}\u{274C}\u{1F501}\u{1F3C1}\u{23EB}\u{1F53C}\u{1F53D}\u{1F53A}\u{23EC}\u{1F194}\u{26D4}]/u,
    message: "must not contain Tasks plugin metadata emoji (dates, priority, recurrence)",
  },
  {
    reason: "CLOSING_HASHES",
    re: /(?:^|\s)#+\s*$/,
    message: "must not end with ` #` (it would close the heading)",
    fields: ["heading"],
  },
];

/**
 * Checks `text` and returns it with the outer spaces trimmed (the only change Sagwan ever
 * makes to the agent's text). Throws MarkdownError TEXT_INVALID otherwise.
 */
export function checkText(field: TextField, text: string, name: string = field): string {
  const t = text.trim();
  const fail = (reason: TextReason, message: string, excerpt: string): never => {
    throw new MarkdownError("TEXT_INVALID", `${name} text ${message}`, {
      field,
      reason,
      excerpt,
    });
  };
  if (t.length === 0) fail("EMPTY", "must not be empty", "");
  // Q106 counts code points, not UTF-16 units or grapheme clusters.
  // eslint-disable-next-line @typescript-eslint/no-misused-spread
  const length = [...t].length;
  const limit = field === "field" ? MAX_FIELD_LENGTH : MAX_TEXT_LENGTH;
  if (length > limit)
    fail("TOO_LONG", `is ${String(length)} characters; the limit is ${String(limit)}`, "");

  for (const rule of RULES) {
    if (rule.fields && !rule.fields.includes(field)) continue;
    const m = rule.re.exec(t);
    if (m) fail(rule.reason, rule.message, excerptAround(t, m.index, m[0].length));
  }
  checkBrackets(t, fail);
  if (!/[\p{L}\p{N}]/u.test(t)) fail("NO_LETTER_OR_DIGIT", "must contain a letter or a digit", t);
  return t;
}

/**
 * `[` and `]` appear only as wikilinks without an alias: `[[Note]]`, `[[Note#Heading]]`,
 * `[[Note#^block]]`. Anything else could be a link with a hidden target, or a reference
 * that a definition elsewhere in the file turns into one.
 */
function checkBrackets(
  t: string,
  fail: (reason: TextReason, message: string, excerpt: string) => never,
): void {
  let i = 0;
  while (i < t.length) {
    const c = t[i];
    if (c === "[" && t.startsWith("[[", i)) {
      const end = t.indexOf("]]", i + 2);
      const inner = end === -1 ? undefined : t.slice(i + 2, end);
      if (inner === undefined || inner.trim() === "" || /[[\]]/.test(inner))
        fail("BRACKET", "may use `[` and `]` only in `[[wikilinks]]`", excerptAround(t, i, 2));
      if (inner.includes("|"))
        fail(
          "WIKILINK_ALIAS",
          "must not use wikilink aliases (`[[Note|text]]` hides the target)",
          excerptAround(t, i, inner.length + 4),
        );
      i = end + 2;
      continue;
    }
    if (c === "[" || c === "]")
      fail("BRACKET", "may use `[` and `]` only in `[[wikilinks]]`", excerptAround(t, i, 1));
    i++;
  }
}

function excerptAround(t: string, index: number, length: number): string {
  const from = Math.max(0, index - 20);
  const to = Math.min(t.length, index + Math.max(length, 1) + 20);
  return (from > 0 ? "…" : "") + t.slice(from, to) + (to < t.length ? "…" : "");
}
