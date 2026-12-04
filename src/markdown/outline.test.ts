// R-CFG-03, R-TOOL-04 (map structure), Q103, Q104: the heading outline.
import { describe, expect, it } from "vitest";
import { joinLines, splitLines } from "./lines.js";
import { outline, outlineText, parseDoc } from "./outline.js";

const md = (...lines: string[]): string => lines.join("\n") + "\n";
const titles = (text: string): string[][] => parseDoc(text).headings.map((h) => [...h.path]);

describe("lines", () => {
  it("keeps every line ending as it was", () => {
    for (const text of ["a\r\nb\r\n", "a\nb", "a\rb\n", "", "\n\n", "x"])
      expect(joinLines(splitLines(text))).toBe(text);
  });
});

describe("parseDoc", () => {
  it("builds paths from the top-level heading (Q103)", () => {
    const text = md("# Title", "## Work", "### Sagwan", "## Home", "# Other");
    expect(titles(text)).toEqual([
      ["Title"],
      ["Title", "Work"],
      ["Title", "Work", "Sagwan"],
      ["Title", "Home"],
      ["Other"],
    ]);
  });

  it("a file starting at ## has ## headings at the top", () => {
    expect(titles(md("## Work", "### Sagwan", "## Home"))).toEqual([
      ["Work"],
      ["Work", "Sagwan"],
      ["Home"],
    ]);
  });

  it("skips a level without inventing one", () => {
    expect(titles(md("## A", "#### Deep", "### B"))).toEqual([["A"], ["A", "Deep"], ["A", "B"]]);
  });

  it("ignores # lines in frontmatter, code blocks, lists and quotes", () => {
    const text = md(
      "---",
      "title: x",
      "# not: a heading",
      "---",
      "## Real",
      "```",
      "# not a heading",
      "```",
      "~~~~",
      "## nor this",
      "~~~~",
      "    # indented code",
      "- # inside a list item",
      "> # inside a quote",
      "<div>",
      "# inside an HTML block",
    );
    expect(titles(text)).toEqual([["Real"]]);
  });

  it("frontmatter does not turn into a setext heading", () => {
    expect(titles(md("---", "title: x", "---", "text"))).toEqual([]);
  });

  it("strips closing #s only after a space, so C# stays", () => {
    expect(titles(md("## Learn C#", "## Work ##", "## Done #  "))).toEqual([
      ["Learn C#"],
      ["Work"],
      ["Done"],
    ]);
  });

  it("reads setext headings too", () => {
    expect(titles(md("Title", "=====", "", "Sub", "---"))).toEqual([["Title"], ["Title", "Sub"]]);
  });

  it("works on CRLF files and without a final newline", () => {
    expect(titles("# A\r\n## B\r\n")).toEqual([["A"], ["A", "B"]]);
    expect(titles("# A\n## B")).toEqual([["A"], ["A", "B"]]);
  });

  it("computes own content and section ranges", () => {
    const doc = parseDoc(md("## A", "a", "### B", "b", "## C"));
    const [a, b, c] = doc.headings;
    expect([a?.ownEnd, a?.sectionEnd]).toEqual([2, 4]);
    expect([b?.ownEnd, b?.sectionEnd]).toEqual([4, 4]);
    expect([c?.ownEnd, c?.sectionEnd]).toEqual([5, 5]);
  });
});

describe("outline (the map)", () => {
  const text = md(
    "# Title",
    "## Work",
    "- [ ] task",
    "- [x] done",
    "### Sagwan",
    "- note",
    "#### Deep",
    "- deeper",
    "## Empty",
    "Some text",
    "## Mixed",
    "- bullet",
    "",
    "Text after the list",
  );

  it("lists headings with formats and no item text, three parts deep (Q104)", () => {
    const o = outline(parseDoc(text));
    expect(JSON.stringify(o)).not.toMatch(/task|note|deeper|Some text/);
    expect(o.headings).toEqual([
      {
        title: "Title",
        level: 1,
        line: 1,
        format: "none",
        children: [
          {
            title: "Work",
            level: 2,
            line: 2,
            format: "checkbox",
            children: [{ title: "Sagwan", level: 3, line: 5, format: "bullet", children: [] }],
          },
          { title: "Empty", level: 2, line: 9, format: "none", children: [] },
          { title: "Mixed", level: 2, line: 11, format: "bullet", children: [] },
        ],
      },
    ]);
  });

  it("endFormat is the format of the item at the end of the file", () => {
    expect(outline(parseDoc(text)).endFormat).toBe("none");
    expect(outline(parseDoc(md("- [ ] a"))).endFormat).toBe("checkbox");
    expect(outline(parseDoc("")).endFormat).toBe("none");
  });

  it("renders as indented text for errors", () => {
    expect(outlineText(outline(parseDoc(md("## A", "### B", "## C"))))).toBe("## A\n  ### B\n## C");
    expect(outlineText(outline(parseDoc("text\n")))).toBe("(no headings)");
  });
});
