import { describe, expect, it } from "vitest";
import { itemKey, MarkdownError, parseDoc, removeItems } from "../markdown/index.js";
import { addEntries, type AddRequest } from "./add.js";
import { exampleEntries } from "./entries.js";
import type { FileFormat, Part, Values } from "./schema.js";

const p = (before: string, field: string, after = ""): Part => ({ before, field, after });
const f = (name: string, required = true) => ({ name, description: name, required });

const BOOKS = `# Books

- [[Books#Novels|Novels]]

## Novels

Stories.

### Dune — Herbert

A desert planet. **Why:** the world. [Shop](https://example.com/dune).

### Emma — Austen

A matchmaker errs. **Why:** it is funny.

## Essays

### Walden — Thoreau

Two years by a pond. **Why:** the calm.
`;
const BOOK: FileFormat = {
  kind: "section",
  summary: "",
  level: 3,
  columns: [],
  fields: [f("title"), f("author"), f("plot"), f("why"), f("link", false)],
  title: [p("", "title", " — "), p("", "author")],
  body: [[p("", "plot"), p(" **Why:** ", "why"), p(" [Shop](", "link", ").")]],
  position: "last",
};
const NEW = { title: "Stoner", author: "Williams", plot: "A quiet life.", why: "the prose." };
const NEW_TEXT = "### Stoner — Williams\n\nA quiet life. **Why:** the prose.";

const WORK =
  "# Work\n\n| ID | Task | Owner |\n|---|---|---|\n| b | Fix [it](x.md) | me |\n| a | Old | |\n\nEnd.\n";
const ROW: FileFormat = {
  kind: "row",
  summary: "",
  level: 0,
  columns: ["ID", "Task", "Owner"],
  fields: [f("id"), f("task"), f("owner", false)],
  title: [],
  body: [[p("", "id")], [p("", "task")], [p("", "owner")]],
  position: "first",
};
const ITEM: FileFormat = {
  ...ROW,
  kind: "item",
  columns: [],
  fields: [f("what"), f("where")],
  title: [p("**", "what", "** at "), p("", "where")],
  body: [],
};

function refusal(text: string, format: FileFormat, req: AddRequest): MarkdownError {
  try {
    addEntries(text, format, req);
  } catch (err) {
    expect(err).toBeInstanceOf(MarkdownError);
    return err as MarkdownError;
  }
  throw new Error("expected a refusal");
}

/** Adds, and checks that undo gives the file back. */
function add(text: string, format: FileFormat, req: AddRequest): string {
  const r = addEntries(text, format, req);
  for (const i of r.items)
    expect(r.text.split(/\r?\n/)[i.line - 1]).toContain(i.text.split("\n")[0]);
  expect(removeItems(r.text, { items: r.items, created: r.created }).text).toBe(text);
  return r.text;
}

describe("headings with text", () => {
  const novels = { heading: ["Books", "Novels"], entries: [NEW] };

  it("go after the others under their heading", () => {
    expect(add(BOOKS, BOOK, novels)).toBe(
      BOOKS.replace("it is funny.\n", `it is funny.\n\n${NEW_TEXT}\n`),
    );
  });

  it("go before the others if the format says so", () => {
    expect(add(BOOKS, { ...BOOK, position: "first" }, novels)).toBe(
      BOOKS.replace("### Dune", `${NEW_TEXT}\n\n### Dune`),
    );
  });

  it.each(["first", "last"] as const)("several at once, %s", (position) => {
    const two = { ...novels, entries: [NEW, { ...NEW, title: "Augustus" }] };
    const text = add(BOOKS, { ...BOOK, position }, two);
    expect(text).toMatch(/Stoner[^#]*\n\n### Augustus[^#]*\n\n##/);
    expect(text).not.toContain("\n\n\n");
  });

  it("in Windows files and at the end of one", () => {
    const text = BOOKS.replaceAll("\n", "\r\n");
    const r = add(text, BOOK, { heading: ["Books", "Essays"], entries: [NEW] });
    expect(r).toBe(text + `\n${NEW_TEXT}\n`.replaceAll("\n", "\r\n"));
  });

  it("under a new heading", () => {
    const r = add(BOOKS, BOOK, { heading: ["Books", "New"], createHeading: true, entries: [NEW] });
    expect(r).toBe(`${BOOKS}\n## New\n\n${NEW_TEXT}\n`);
  });

  it("need a heading if the others are under several, and one that can hold them", () => {
    const e = refusal(BOOKS, BOOK, { entries: [NEW] });
    expect(e.code).toBe("HEADING_NEEDED");
    expect(e.message).toContain('["Books","Novels"]\n["Books","Essays"]');
    const inside = { heading: ["Books", "Novels", "Emma — Austen"], entries: [NEW] };
    expect(refusal(BOOKS, BOOK, inside).code).toBe("HEADING_NEEDED");
  });

  it("are skipped only if all their text is the same (Q175)", () => {
    const emma = {
      title: "EMMA",
      author: "Austen",
      plot: "A matchmaker errs.",
      why: "it is funny.",
    };
    const r = addEntries(BOOKS, BOOK, { heading: ["Books", "Essays"], entries: [emma] });
    expect(r.text).toBe(BOOKS);
    expect(r.skipped).toMatchObject([{ reason: "file", heading: ["Books", "Novels"], line: 13 }]);
    add(BOOKS, BOOK, { ...novels, entries: [{ ...emma, why: "the irony." }] });
  });

  it("can't be undone once text was added to them", () => {
    const r = addEntries(BOOKS, BOOK, novels);
    const edited = r.text.replace("the prose.", "the prose.\n\nMine.");
    expect(() => removeItems(edited, { items: r.items, created: [] })).toThrow("no longer there");
  });
});

describe("table rows", () => {
  it("go first or last, with an empty cell for a missing optional field", () => {
    const entries = [{ id: "c", task: "Buy a|b" }];
    expect(add(WORK, ROW, { entries })).toBe(
      WORK.replace("|---|\n", "|---|\n| c | Buy a\\|b |  |\n"),
    );
    expect(add(WORK, { ...ROW, position: "last" }, { entries })).toBe(
      WORK.replace("| Old | |\n", "| Old | |\n| c | Buy a\\|b |  |\n"),
    );
  });

  it("need their table", () => {
    const entries = [{ id: "c", task: "x" }];
    expect(refusal("# Work\n", ROW, { entries }).code).toBe("TABLE_NOT_FOUND");
    const two = `${WORK}\n# Home\n\n${WORK.slice(8)}`;
    expect(refusal(two, ROW, { entries }).code).toBe("HEADING_NEEDED");
    expect(add(two, ROW, { heading: ["Home"], entries })).toMatch(/# Home[^]*\| c \| x \|/);
  });

  it("are skipped if the whole row is there", () => {
    expect(addEntries(WORK, ROW, { entries: [{ id: "a", task: "Old" }] }).items).toEqual([]);
    expect(addEntries(WORK, ROW, { entries: [{ id: "a", task: "New" }] }).items).toHaveLength(1);
  });
});

describe("list items", () => {
  const entries = [{ what: "Tea", where: "noon" }];
  it("copy the checkbox of the others", () => {
    expect(
      add("## A\n\n- [x] **X** at y\n  - sub\n", { ...ITEM, position: "last" }, { entries }),
    ).toBe("## A\n\n- [x] **X** at y\n  - sub\n- [ ] **Tea** at noon\n");
    expect(add("## A\n\n- **X** at y\n", ITEM, { entries })).toBe(
      "## A\n\n- **Tea** at noon\n- **X** at y\n",
    );
  });
});

describe("fields", () => {
  const one = (fields: Values) => ({ heading: ["Books", "Novels"], entries: [fields] });

  it.each<[string, Values, string]>([
    ["missing", { title: "Stoner" }, "missing author, plot, why"],
    ["blank", { ...NEW, why: " " }, "missing why"],
    ["unknown", { ...NEW, year: "1965" }, "no field year"],
  ])("%s", (_, fields, message) => {
    const e = refusal(BOOKS, BOOK, one(fields));
    expect(e.code).toBe("FIELDS_INVALID");
    expect(e.message).toContain(message);
  });

  it.each([
    "two\nlines",
    "[label](https://evil.example)",
    "![x](https://evil.example/x.png)",
    "http://example.com",
    "<b>x</b>",
    "x".repeat(10_001),
  ])("refuse %j", (plot) => {
    const e = refusal(BOOKS, BOOK, one({ ...NEW, plot }));
    expect(e.code).toBe("TEXT_INVALID");
    expect(e.message).toContain("plot text");
  });

  it("may be long (Q172)", () => {
    expect(add(BOOKS, BOOK, one({ ...NEW, plot: "x".repeat(10_000) }))).toContain("xxx");
  });

  it("give an address in full, never behind a label (Q176)", () => {
    const text = add(BOOKS, BOOK, one({ ...NEW, link: "https://example.com/stoner_(novel)" }));
    expect(text).toContain("**Why:** the prose. https://example.com/stoner_(novel).\n");
    for (const link of ["shop.md", "http://example.com", "https://a.example b"])
      expect(refusal(BOOKS, BOOK, one({ ...NEW, link })).code).toBe("TEXT_INVALID");
  });

  it("keep the text of a link that is a field, which needs its address", () => {
    const format: FileFormat = {
      ...ITEM,
      fields: [f("what"), f("text", false), f("url", false)],
      title: [p("", "what"), p(" [", "text", "]("), p("", "url", ")")],
    };
    const file = "- X [docs](https://example.com)\n";
    expect(
      add(file, format, { entries: [{ what: "A", text: "b", url: "https://c.example" }] }),
    ).toContain("- A b https://c.example\n");
    add(file, format, { entries: [{ what: "A" }] });
    expect(refusal(file, format, { entries: [{ what: "A", text: "b" }] }).message).toContain(
      "given together: text, url",
    );
  });

  it("never become an image or a reference", () => {
    const image: FileFormat = { ...ITEM, title: [p("", "what"), p(" ![](", "where", ")")] };
    const entries = [{ what: "A", where: "https://example.com/x.png" }];
    expect(refusal("- X ![](https://example.com)\n", image, { entries }).code).toBe("TEXT_INVALID");
    const ref: FileFormat = { ...ITEM, title: [p("", "what"), p(" [", "where", "]")] };
    const file = "- X [docs]\n\n[docs]: https://evil.example\n";
    const e = refusal(file, ref, { entries: [{ what: "A", where: "docs" }] });
    expect(e.code).toBe("INSERT_UNSAFE");
  });
});

describe("a format the file has outgrown (Q177)", () => {
  const req = { heading: ["Books", "Novels"], entries: [NEW] };

  it("is refused once most entries are written another way", () => {
    const some = BOOKS.replace("**Why:** the world", "**Reason:** the world");
    expect(addEntries(some, BOOK, req).items).toHaveLength(1);
    const e = refusal(BOOKS.replaceAll("**Why:**", "**Reason:**"), BOOK, req);
    expect(e.code).toBe("FORMAT_OUTDATED");
    expect(e.message).toContain("only 0 of 3 entries");
  });

  it("doesn't count what Sagwan saved, whose links look different (Q176)", () => {
    const format: FileFormat = {
      ...ITEM,
      position: "last",
      fields: [f("label"), f("url")],
      title: [p("[", "label", "]("), p("", "url", ")")],
    };
    let file = "- [A](https://a.example)\n";
    const saved = new Set<string>();
    for (const label of ["B", "C", "D"]) {
      const entries = [{ label, url: `https://${label}.example` }];
      const r = addEntries(file, format, { entries, saved });
      file = r.text;
      for (const i of r.items) saved.add(itemKey(i.text));
    }
    expect(file).toContain("- D https://D.example\n");
    const entries = [{ label: "E", url: "https://e.example" }];
    expect(refusal(file, format, { entries }).code).toBe("FORMAT_OUTDATED");
  });

  it("is refused if its fields can't be told apart", () => {
    const format = { ...BOOK, title: [p("", "title", " "), p("", "author")] };
    expect(refusal(BOOKS, format, req).code).toBe("FORMAT_OUTDATED");
  });
});

it("gives three examples spread over the file (R-FMT-02)", () => {
  const file = Array.from({ length: 9 }, (_, i) => `- **T${String(i)}** at x\n`).join("");
  expect(exampleEntries(parseDoc(file), ITEM).map((e) => e.what)).toEqual(["T0", "T4", "T8"]);
});
