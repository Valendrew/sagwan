// R-WRT-01, R-CFG-03, R-MEM-02, R-WRT-02, R-WRT-10 (parser check, Q107): appending items.
import { describe, expect, it } from "vitest";
import { appendItems, type AppendRequest } from "./append.js";
import { checksum } from "./checksum.js";
import { MarkdownError } from "./errors.js";

const md = (...lines: string[]): string => lines.join("\n") + "\n";
const items = (...texts: string[]): AppendRequest["items"] => texts.map((text) => ({ text }));

function error(fn: () => unknown): MarkdownError {
  try {
    fn();
  } catch (err) {
    expect(err).toBeInstanceOf(MarkdownError);
    return err as MarkdownError;
  }
  throw new Error("expected a MarkdownError");
}

const NOTE = md(
  "# Title",
  "",
  "## Work",
  "",
  "- [ ] first",
  "- [x] second",
  "",
  "### Sagwan",
  "",
  "- idea",
  "",
  "## Home",
  "Plain text",
);

describe("append under a heading (R-WRT-01)", () => {
  it("goes after the heading's own items, above its first sub-heading", () => {
    const r = appendItems(NOTE, { heading: ["Title", "Work"], items: items("new") });
    expect(r.text).toBe(NOTE.replace("- [x] second\n", "- [x] second\n- [ ] new\n"));
    expect(r.items).toEqual([{ text: "new", format: "checkbox", line: 7 }]);
    expect(r.heading).toEqual(["Title", "Work"]);
    expect(r.created).toEqual([]);
    expect(r.warnings).toEqual([]);
  });

  it("nested heading", () => {
    const r = appendItems(NOTE, { heading: ["Title", "Work", "Sagwan"], items: items("x", "y") });
    expect(r.text).toBe(NOTE.replace("- idea\n", "- idea\n- x\n- y\n"));
    expect(r.items.map((i) => i.line)).toEqual([11, 12]);
  });

  it("last section, after a paragraph", () => {
    const r = appendItems(NOTE, { heading: ["Title", "Home"], items: items("z") });
    expect(r.text).toBe(NOTE + "- z\n");
  });

  it("a heading with no content gets items right below it", () => {
    const r = appendItems(md("## A", "## B"), { heading: ["A"], items: items("x") });
    expect(r.text).toBe(md("## A", "- x", "## B"));
  });

  it("keeps blank lines before the next heading where they were", () => {
    const r = appendItems(md("## A", "- a", "", "", "## B"), { heading: ["A"], items: items("x") });
    expect(r.text).toBe(md("## A", "- a", "- x", "", "", "## B"));
  });

  it("without a heading, goes at the end of the file", () => {
    expect(appendItems(NOTE, { items: items("end") }).text).toBe(NOTE + "- end\n");
    expect(appendItems(md("text", "", ""), { items: items("end") }).text).toBe(
      md("text", "- end", "", ""),
    );
    expect(appendItems("", { items: items("only") }).text).toBe("- only\n");
  });

  it("after frontmatter in a file with nothing else", () => {
    expect(appendItems(md("---", "a: 1", "---"), { items: items("x") }).text).toBe(
      md("---", "a: 1", "---", "- x"),
    );
  });

  it("matches titles ignoring case and spacing", () => {
    const r = appendItems(NOTE, { heading: ["  title ", "WORK"], items: items("x") });
    expect(r.heading).toEqual(["Title", "Work"]);
  });

  it("keeps CRLF line endings", () => {
    const crlf = NOTE.replaceAll("\n", "\r\n");
    const r = appendItems(crlf, { heading: ["Title", "Work"], items: items("new") });
    expect(r.text).toBe(crlf.replace("- [x] second\r\n", "- [x] second\r\n- [ ] new\r\n"));
    expect(r.text.replace(/\r\n/g, "")).not.toMatch(/[\r\n]/);
  });

  it("adds the missing final newline before appending (phone-saved notes)", () => {
    expect(appendItems("## A\n- a", { heading: ["A"], items: items("b") }).text).toBe(
      "## A\n- a\n- b\n",
    );
    expect(appendItems("## A\r\n- a", { heading: ["A"], items: items("b") }).text).toBe(
      "## A\r\n- a\r\n- b\r\n",
    );
  });

  it("changes no other byte of the file", () => {
    const r = appendItems(NOTE, { heading: ["Title", "Work"], items: items("new") });
    expect(r.text.replace("- [ ] new\n", "")).toBe(NOTE);
  });
});

describe("format (R-MEM-02)", () => {
  it("copies the item directly above", () => {
    expect(
      appendItems(NOTE, { heading: ["Title", "Work"], items: items("x") }).items[0]?.format,
    ).toBe("checkbox");
    expect(
      appendItems(NOTE, { heading: ["Title", "Work", "Sagwan"], items: items("x") }).items[0]
        ?.format,
    ).toBe("bullet");
  });

  it("is bullet when no item is directly above", () => {
    const r = appendItems(NOTE, { heading: ["Title", "Home"], items: items("x") });
    expect(r.items[0]?.format).toBe("bullet");
  });

  it("an explicit format wins, per item", () => {
    const r = appendItems(NOTE, {
      heading: ["Title", "Home"],
      items: [{ text: "a", format: "checkbox" }, { text: "b" }],
    });
    expect(r.text).toBe(NOTE + "- [ ] a\n- b\n");
  });

  it("ends each line with the receipt id and its position (R-PRV-03, Q109)", () => {
    const id = "01jfz8k3m2q7r5t9v4w6x8y0za";
    const r = appendItems("", { receiptId: id, items: items("a", "b") });
    expect(r.text).toBe(`- a ^sg-${id}-1\n- b ^sg-${id}-2\n`);
    expect(() => appendItems("", { receiptId: "BAD", items: items("a") })).toThrow(
      /invalid receipt id/,
    );
  });

  it("numbers only the lines written, after skipping duplicates", () => {
    const id = "01jfz8k3m2q7r5t9v4w6x8y0za";
    const r = appendItems(md("- a"), { receiptId: id, items: items("a", "b") });
    expect(r.text).toBe(md("- a", `- b ^sg-${id}-1`));
  });
});

describe("duplicates (R-WRT-08, Q83, Q110)", () => {
  const FILE = md(
    "# Title",
    "## Work",
    "- [ ] Buy milk ^sg-01jfz8k3m2q7r5t9v4w6x8y0za-1",
    "- [x] Pay rent",
    "## Home",
    "- Fix   the DOOR ^other-id",
    "  - nested idea",
    "1. ordered item",
  );

  it("skips an open item found under another heading and reports where", () => {
    const r = appendItems(FILE, { heading: ["Title", "Home"], items: items("buy MILK", "new") });
    expect(r.skipped).toEqual([
      {
        text: "buy MILK",
        reason: "file",
        heading: ["Title", "Work"],
        line: 3,
        savedBy: "01jfz8k3m2q7r5t9v4w6x8y0za",
      },
    ]);
    expect(r.items.map((i) => i.text)).toEqual(["new"]);
  });

  it("ignores case, spacing, the checkbox and any trailing block ID", () => {
    const r = appendItems(FILE, { items: items("fix the door", "Nested idea", "Ordered  item") });
    expect(r.skipped.map((s) => s.line)).toEqual([6, 7, 8]);
    expect(r.text).toBe(FILE);
  });

  it("a ticked checkbox doesn't block a new one (Q110)", () => {
    const r = appendItems(FILE, { heading: ["Title", "Work"], items: items("Pay rent") });
    expect(r.skipped).toEqual([]);
    expect(r.items[0]?.text).toBe("Pay rent");
  });

  it("formatting counts", () => {
    expect(appendItems(FILE, { items: items("**Buy** milk") }).skipped).toEqual([]);
  });

  it("compares after Unicode normalisation", () => {
    const composed = "Caff\u00e9";
    const decomposed = "Caffe\u0301";
    expect(appendItems(md(`- ${composed}`), { items: items(decomposed) }).skipped).toHaveLength(1);
  });

  it("a repeat within one call keeps the first", () => {
    const r = appendItems("", { items: items("a", "A ", "b") });
    expect(r.text).toBe(md("- a", "- b"));
    expect(r.skipped).toEqual([{ text: "A", reason: "call" }]);
  });

  it("all duplicates: the file is unchanged and no heading is created", () => {
    const r = appendItems(FILE, {
      heading: ["Title", "Garden"],
      createHeading: true,
      items: items("Buy milk"),
    });
    expect(r.text).toBe(FILE);
    expect(r.created).toEqual([]);
    expect(r.items).toEqual([]);
    expect(r.skipped).toHaveLength(1);
  });

  it("text in a paragraph or a heading is not an item", () => {
    const r = appendItems(md("## Buy milk", "Buy milk"), { items: items("Buy milk") });
    expect(r.skipped).toEqual([]);
  });
});

describe("heading resolution (R-CFG-03)", () => {
  it("HEADING_NOT_FOUND carries the outline", () => {
    const e = error(() => appendItems(NOTE, { heading: ["Title", "Garden"], items: items("x") }));
    expect(e.code).toBe("HEADING_NOT_FOUND");
    expect(e.message).toContain("Title › Garden");
    expect(e.message).toContain("# Title\n  ## Work\n    ### Sagwan\n  ## Home");
    expect(e.details.missing).toEqual(["Title", "Garden"]);
  });

  it("a path must start at the top (no suffix matching, Q103)", () => {
    const e = error(() => appendItems(NOTE, { heading: ["Work"], items: items("x") }));
    expect(e.code).toBe("HEADING_NOT_FOUND");
  });

  it("a duplicate heading uses the first match and warns", () => {
    const text = md("## A", "- one", "## A", "- two");
    const r = appendItems(text, { heading: ["A"], items: items("x") });
    expect(r.text).toBe(md("## A", "- one", "- x", "## A", "- two"));
    expect(r.warnings).toEqual(["heading A appears 2 times (lines 1, 3); used the first"]);
  });

  it("more than 3 parts is HEADING_TOO_DEEP (Q104)", () => {
    const e = error(() =>
      appendItems(NOTE, { heading: ["a", "b", "c", "d"], createHeading: true, items: items("x") }),
    );
    expect(e.code).toBe("HEADING_TOO_DEEP");
  });

  it("a heading deeper than 3 parts stays content: items go above it", () => {
    const text = md("# A", "## B", "### C", "- c", "#### D", "- d");
    const r = appendItems(text, { heading: ["A", "B", "C"], items: items("x") });
    expect(r.text).toBe(md("# A", "## B", "### C", "- c", "- x", "#### D", "- d"));
  });
});

describe("create_heading like mkdir -p (R-CFG-03, Q104)", () => {
  it("creates one missing level at the end of the parent's section", () => {
    const r = appendItems(NOTE, {
      heading: ["Title", "Work", "Infra"],
      createHeading: true,
      items: items("x"),
    });
    expect(r.text).toBe(NOTE.replace("- idea\n", "- idea\n\n### Infra\n- x\n"));
    expect(r.created).toEqual([["Title", "Work", "Infra"]]);
    expect(r.heading).toEqual(["Title", "Work", "Infra"]);
  });

  it("creates several missing levels", () => {
    const r = appendItems(NOTE, {
      heading: ["Title", "Garden", "Beds"],
      createHeading: true,
      items: items("x"),
    });
    expect(r.text).toBe(NOTE + "\n## Garden\n\n### Beds\n- x\n");
    expect(r.created).toEqual([
      ["Title", "Garden"],
      ["Title", "Garden", "Beds"],
    ]);
  });

  it("a new top-level heading takes the level of the last top-level heading", () => {
    const r = appendItems(md("## A", "- a"), {
      heading: ["B"],
      createHeading: true,
      items: items("x"),
    });
    expect(r.text).toBe(md("## A", "- a", "", "## B", "- x"));
    const h1 = appendItems(md("# A"), { heading: ["B"], createHeading: true, items: items("x") });
    expect(h1.text).toBe(md("# A", "", "# B", "- x"));
  });

  it("a file without headings starts at ##", () => {
    expect(
      appendItems("", { heading: ["Work", "Sagwan"], createHeading: true, items: items("x") }).text,
    ).toBe(md("## Work", "", "### Sagwan", "- x"));
    expect(
      appendItems(md("intro"), { heading: ["Work"], createHeading: true, items: items("x") }).text,
    ).toBe(md("intro", "", "## Work", "- x"));
  });

  it("never past level 6", () => {
    const e = error(() =>
      appendItems(md("##### A"), {
        heading: ["A", "B", "C"],
        createHeading: true,
        items: items("x"),
      }),
    );
    expect(e.code).toBe("HEADING_TOO_DEEP");
  });

  it("checks the titles it creates", () => {
    const e = error(() =>
      appendItems(NOTE, {
        heading: ["Title", "x\n# Fake"],
        createHeading: true,
        items: items("x"),
      }),
    );
    expect(e.code).toBe("TEXT_INVALID");
    expect(e.details.field).toBe("heading");
  });

  it("does not check titles that already exist", () => {
    const text = md("## Odd `code` title", "- a");
    expect(appendItems(text, { heading: ["Odd `code` title"], items: items("x") }).text).toBe(
      md("## Odd `code` title", "- a", "- x"),
    );
  });
});

describe("text check and the parser check (R-WRT-10)", () => {
  it("refuses bad item text and writes nothing", () => {
    const e = error(() =>
      appendItems(NOTE, { items: items("fine", "evil ![](https://x.example/?d=1)") }),
    );
    expect(e.code).toBe("TEXT_INVALID");
  });

  it("refuses a wikilink that a definition in the file turns into a link", () => {
    const text = md("[docs]: https://evil.example", "", "## A");
    const e = error(() => appendItems(text, { heading: ["A"], items: items("see [[docs]]") }));
    expect(e.code).toBe("INSERT_UNSAFE");
    expect(e.message).toMatch(/linkReference/);
  });

  it("refuses when an unclosed code block above swallows the line", () => {
    const e = error(() =>
      appendItems(md("## A", "```", "code"), { heading: ["A"], items: items("x") }),
    );
    expect(e.code).toBe("INSERT_UNSAFE");
    expect(e.details.line).toBe(4);
  });

  it("refuses when an HTML block above swallows the line", () => {
    const e = error(() => appendItems(md("## A", "<div>"), { heading: ["A"], items: items("x") }));
    expect(e.code).toBe("INSERT_UNSAFE");
  });

  it("refuses when an unclosed fence swallows a created heading", () => {
    const e = error(() =>
      appendItems(md("## A", "~~~"), {
        heading: ["A", "B"],
        createHeading: true,
        items: items("x"),
      }),
    );
    expect(e.code).toBe("INSERT_UNSAFE");
  });

  it("accepts visible autolinks, emphasis and wikilinks", () => {
    const text = "see https://example.com, www.example.org, me@example.com, **bold** and [[Note]]";
    expect(appendItems("", { items: items(text) }).text).toBe(`- ${text}\n`);
  });

  it("a line after a table is still a list item", () => {
    const table = md("## A", "| a | b |", "|---|---|", "| 1 | 2 |");
    expect(appendItems(table, { heading: ["A"], items: items("x") }).text).toBe(table + "- x\n");
  });
});

describe("checksum (R-WRT-02)", () => {
  it("is sha256 of the whole file", () => {
    expect(checksum("")).toBe(
      "sha256:e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855",
    );
    expect(checksum("a\n")).not.toBe(checksum("a\r\n"));
  });
});
