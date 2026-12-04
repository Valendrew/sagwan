// CommonMark + GFM parsing (Q107). Sagwan reads structure through a real parser instead of
// its own regexes, so what counts as a heading, a code block or a list item is what
// Markdown renderers see: a `#` inside a fenced block is not a heading, and a line swallowed
// by an unclosed fence or an HTML block is not a list item.
//
// Obsidian-only syntax (wikilinks, `%%`, `==`, tags) is unknown to the parser; the text
// grammar in text.ts handles it.
import type { Root } from "mdast";
import { fromMarkdown } from "mdast-util-from-markdown";
import { gfmFromMarkdown } from "mdast-util-gfm";
import { gfm } from "micromark-extension-gfm";
import { joinLines, splitLines } from "./lines.js";

/**
 * The line range (0-based, inclusive) of YAML frontmatter at the top of the file, as
 * Obsidian reads it: `---` on the first line, closed by `---` or `...`.
 */
export function frontmatterRange(lines: readonly string[]): [number, number] | undefined {
  if (lines[0]?.replace(/^\ufeff/, "") !== "---") return undefined;
  for (let i = 1; i < lines.length; i++) {
    const l = lines[i];
    if (l === "---" || l === "...") return [0, i];
  }
  return undefined;
}

/**
 * Parses Markdown. Frontmatter is replaced by spaces first: without a frontmatter extension
 * CommonMark would read `---` / `title: x` / `---` as a divider and a heading. Spaces keep
 * every offset and line number unchanged.
 */
export function parseMarkdown(text: string): Root {
  const lines = splitLines(text);
  const fm = frontmatterRange(lines.map((l) => l.content));
  let source = text;
  if (fm) {
    const fmText = joinLines(lines.slice(0, fm[1] + 1));
    source = fmText.replace(/[^\r\n]/g, " ") + text.slice(fmText.length);
  }
  return fromMarkdown(source, { extensions: [gfm()], mdastExtensions: [gfmFromMarkdown()] });
}
