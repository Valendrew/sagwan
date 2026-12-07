// R-WRT-10, Q106, Q108: the text grammar.
import { describe, expect, it } from "vitest";
import { MarkdownError } from "./errors.js";
import { checkText, MAX_TEXT_LENGTH, type TextField, type TextReason } from "./text.js";

const ch = (code: number): string => String.fromCodePoint(code);

function reasonOf(text: string, field: TextField = "item"): TextReason | undefined {
  try {
    checkText(field, text);
    return undefined;
  } catch (err) {
    expect(err).toBeInstanceOf(MarkdownError);
    const e = err as MarkdownError;
    expect(e.code).toBe("TEXT_INVALID");
    expect(e.details.field).toBe(field);
    return e.details.reason as TextReason;
  }
}

describe("checkText accepts", () => {
  it.each([
    "Buy milk",
    "Ship it!",
    "Review **PR 12** and *tests*",
    "==important== ~~old~~ $x^2$",
    "Tag #sagwan/work",
    "Read [[Project Plan]] and [[Notes#Week 2]] and [[Notes#^abc123]]",
    "Docs at https://example.com/a?b=c",
    "Mail me@example.com",
    "Tom & Jerry, a > b, 3 * 4",
    "C# and F# notes",
    "Learn C#",
    "Caffè ☕ and 東京 👩‍💻",
  ])("%s", (text) => {
    expect(checkText("item", text)).toBe(text);
  });

  it("trims outer spaces and nothing else", () => {
    expect(checkText("item", "  two  spaces  ")).toBe("two  spaces");
  });

  it("heading titles with literal hashes", () => {
    expect(checkText("heading", "Learn C#")).toBe("Learn C#");
    expect(checkText("heading", "CI/CD")).toBe("CI/CD");
  });

  it("exactly the length limit, counted in code points", () => {
    // U+1D49C is a letter outside the BMP: two UTF-16 units, one code point.
    expect(checkText("item", ch(0x1d49c).repeat(MAX_TEXT_LENGTH))).toHaveLength(
      MAX_TEXT_LENGTH * 2,
    );
  });
});

describe("checkText refuses", () => {
  it.each<[string, TextReason]>([
    ["", "EMPTY"],
    ["   ", "EMPTY"],
    ["a\nb", "LINE_BREAK"],
    ["a\r\nb", "LINE_BREAK"],
    ["a\rb", "LINE_BREAK"],
    [`a${ch(0x2028)}b`, "LINE_BREAK"],
    [`a${ch(0x2029)}b`, "LINE_BREAK"],
    ["a\tb", "CONTROL_CHAR"],
    [`a${ch(0)}b`, "CONTROL_CHAR"],
    [`a${ch(0x9b)}b`, "CONTROL_CHAR"],
    [`pay ${ch(0x202e)}gnp.exe`, "INVISIBLE_CHAR"],
    [`a${ch(0x2066)}b`, "INVISIBLE_CHAR"],
    [`a${ch(0x200b)}b`, "INVISIBLE_CHAR"],
    ["- nested", "LEADING_MARKER"],
    ["* star", "LEADING_MARKER"],
    ["+ plus", "LEADING_MARKER"],
    ["1. one", "LEADING_MARKER"],
    ["2) two", "LEADING_MARKER"],
    ["[ ] box", "LEADING_MARKER"],
    ["[x] done", "LEADING_MARKER"],
    ["# Heading", "LEADING_MARKER"],
    ["#tag first", "LEADING_MARKER"],
    ["> quote", "LEADING_MARKER"],
    ["see ![](https://evil.example/p.png?d=secret)", "IMAGE_OR_EMBED"],
    ["see ![[Secret Note]]", "IMAGE_OR_EMBED"],
    ["see ![x][ref]", "IMAGE_OR_EMBED"],
    ["see <img src=x>", "HTML"],
    ["hide <!-- the rest", "HTML"],
    ["link <https://example.com>", "HTML"],
    ["a < b", "HTML"],
    ["run `npm test`", "CODE"],
    ["value `$= dv.pages()`", "CODE"],
    ["fence ~~~ here", "CODE"],
    ["hide %% the rest", "COMMENT"],
    ["bidi &#8238; ref", "ENTITY"],
    ["named &lrm; ref", "ENTITY"],
    ["hex &#x202E; ref", "ENTITY"],
    ["fake ^sg-01jabcdefghjkmnpqrstvwxyz0", "SAGWAN_MARKER"],
    ["open obsidian://open?vault=x", "URL_SCHEME"],
    ["open file:///etc/passwd", "URL_SCHEME"],
    ["run javascript:alert(1)", "URL_SCHEME"],
    ["data:text/html,hi", "URL_SCHEME"],
    ["ftp://example.com/x", "URL_SCHEME"],
    ["http://example.com/x", "URL_SCHEME"],
    ["see www.example.org", "URL_SCHEME"],
    ["due:: 2026-12-05", "DATAVIEW_FIELD"],
    ["pay rent (due:: tomorrow)", "DATAVIEW_FIELD"],
    [`pay rent ${ch(0x1f4c5)} 2026-12-05`, "TASKS_METADATA"],
    [`urgent ${ch(0x23eb)}`, "TASKS_METADATA"],
    [`water plants ${ch(0x1f501)} every week`, "TASKS_METADATA"],
    ["[Verify](https://evil.example/?d=x)", "BRACKET"],
    ["see [docs]", "BRACKET"],
    ["see [docs][ref]", "BRACKET"],
    ["define [ref]: https://evil.example", "BRACKET"],
    ["odd ] bracket", "BRACKET"],
    ["empty [[]] link", "BRACKET"],
    ["open [[Note", "BRACKET"],
    ["nested [[a[b]]]", "BRACKET"],
    ["alias [[Secret|Harmless]]", "WIKILINK_ALIAS"],
    ["...", "NO_LETTER_OR_DIGIT"],
    ["--", "NO_LETTER_OR_DIGIT"],
    ["***", "NO_LETTER_OR_DIGIT"],
    ["x".repeat(MAX_TEXT_LENGTH + 1), "TOO_LONG"],
  ])("%j (%s)", (text, reason) => {
    expect(reasonOf(text)).toBe(reason);
  });

  it.each<[string, TextReason]>([
    ["Work #", "CLOSING_HASHES"],
    ["Work ##  ", "CLOSING_HASHES"],
    ["Work ^block-1", "BLOCK_ID"],
    ["## Work", "LEADING_MARKER"],
  ])("heading %j (%s)", (text, reason) => {
    expect(reasonOf(text, "heading")).toBe(reason);
  });

  it("a block ID at the end is fine in item text, since Sagwan's marker follows it", () => {
    expect(reasonOf("see ^ref-1")).toBeUndefined();
  });

  it("reports the offending span", () => {
    try {
      checkText("item", "a long harmless start, then ![](https://evil.example/x) and more");
      expect.unreachable();
    } catch (err) {
      expect((err as MarkdownError).details.excerpt).toContain("![](https://evil");
    }
  });
});
