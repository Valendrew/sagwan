import { describe, expect, it } from "vitest";
import { anthropicModel } from "./anthropic.js";
import { checkFormat } from "./check.js";
import { learnFormat, MAX_CHARS, type FormatModel } from "./learn.js";
import type { FileFormat, Part } from "./schema.js";
import { renderEntry } from "./template.js";

const p = (before: string, field: string, after = ""): Part => ({ before, field, after });
const f = (name: string, required = true) => ({ name, description: name, required });

const BOOKS = `# Books

- [[Books#Novels|Novels]]

## Novels

### Dune — Frank Herbert

A desert planet. **Why:** the world. [Shop](https://example.com/dune).

### Emma — Jane Austen

A matchmaker errs. **Why:** it is funny.

## Essays

### Walden — H. D. Thoreau

Two years by a pond. **Why:** the calm.
`;

const BOOK: FileFormat = {
  kind: "section",
  summary: "A book.",
  level: 3,
  columns: [],
  fields: [f("title"), f("author"), f("plot"), f("why"), f("link", false)],
  title: [p("", "title", " — "), p("", "author")],
  body: [[], [p("", "plot"), p(" **Why:** ", "why"), p(" [Shop](", "link", ").")]],
  position: "last",
};

const WORK = `# Open work

Rules for this file.

| ID | Task | Owner |
|---|---|---|
| 2026-12-06-a | Fix [the link](x.md) | me |
| 2026-12-05-b | Escape a \\| pipe | |
`;

const ROW: FileFormat = {
  kind: "row",
  summary: "A task.",
  level: 0,
  columns: ["ID", "Task", "Owner"],
  fields: [f("id"), f("task"), f("owner", false)],
  title: [],
  body: [[p("", "id")], [p("", "task")], [p("", "owner")]],
  position: "first",
};

/** What Haiku once proposed: every `why` would end at its first word. */
const splitByASpace: Partial<FileFormat> = {
  fields: [...BOOK.fields, f("note", false)],
  body: [[p("", "plot"), p(" **Why:** ", "why"), p(" ", "note"), p(" [Shop](", "link", ").")]],
};

describe("checkFormat", () => {
  it("takes headings with text apart, with and without an optional field", () => {
    const check = checkFormat(BOOKS, BOOK);
    expect(check).toMatchObject({ problems: [], total: 3, matched: 3, different: [] });
    expect(check.sample?.values).toEqual({
      title: "Dune",
      author: "Frank Herbert",
      plot: "A desert planet.",
      why: "the world.",
      link: "https://example.com/dune",
    });
  });

  it("takes table rows apart, with links, escaped pipes and empty cells", () => {
    const check = checkFormat(WORK, ROW);
    expect(check).toMatchObject({ problems: [], total: 2, matched: 2 });
    expect(check.sample?.values).toEqual({
      id: "2026-12-06-a",
      task: "Fix [the link](x.md)",
      owner: "me",
    });
  });

  it("takes list items apart, ticked or not", () => {
    const format: FileFormat = {
      ...BOOK,
      kind: "item",
      level: 0,
      fields: [f("date"), f("text")],
      title: [p("", "date", ": "), p("", "text")],
      body: [],
    };
    const check = checkFormat("- [ ] 1 May: Buy milk\n- [x] 2 May: Call\n  - inside\n", format);
    expect(check).toMatchObject({ problems: [], total: 2, matched: 2 });
  });

  it("handles a list under a heading, an optional line and a field used twice", () => {
    const format: FileFormat = {
      ...BOOK,
      fields: [f("title"), f("type", false), f("use")],
      title: [p("", "title")],
      body: [
        [],
        [p("- **Title:** ", "title")],
        [p("- **Type:** ", "type")],
        [p("- **Use:** ", "use")],
      ],
    };
    const text =
      "### A\n\n- **Title:** A\n- **Type:** t\n- **Use:** u\n\n### B\n\n- **Title:** B\n- **Use:** u\n";
    expect(checkFormat(text, format)).toMatchObject({ matched: 2, total: 2 });
    const wrong = checkFormat(text.replace("- **Title:** B", "- **Title:** C"), format);
    expect(wrong).toMatchObject({ problems: [], matched: 1 });
    expect(wrong.different).toEqual(["### B\n\n- **Title:** C\n- **Use:** u"]);
  });

  it("works on a file with Windows line endings", () => {
    expect(checkFormat(BOOKS.replaceAll("\n", "\r\n"), BOOK)).toMatchObject({ matched: 3 });
  });

  it("refuses a format that fits fewer than half of the entries", () => {
    const { problems } = checkFormat(BOOKS, {
      ...BOOK,
      title: [p("", "title", " by "), p("", "author")],
    });
    expect(problems).toEqual(["only 0 of the 3 entries are written exactly like this"]);
  });

  it.each([
    ["no such entries", { level: 5 }],
    ["not used", { fields: [...BOOK.fields, f("extra")] }],
    ["not listed", { fields: BOOK.fields.slice(1) }],
    ["separates the fields title and author", { title: [p("", "title"), p("", "author")] }],
    ["separates the fields title and author", { title: [p("", "title", " "), p("", "author")] }],
    ["separates the fields why and note", splitByASpace],
    ["line break", { title: [p("", "title", "\n"), p("", "author")] }],
    ["same name", { fields: [...BOOK.fields, f("title")] }],
    ["level must be", { level: 0 }],
    ["bullet or checkbox", { kind: "item", title: [p("- [ ] ", "title")] }],
    ["bullet or checkbox", { kind: "item", title: [p("[ ] ", "title")] }],
    ["bullet or checkbox", { kind: "item", title: [p("[", "title", "] "), p("", "author")] }],
    ["one body entry per column", { kind: "row", title: [] }],
  ] as [string, Partial<FileFormat>][])("refuses a format with: %s", (problem, change) => {
    expect(checkFormat(BOOKS, { ...BOOK, ...change }).problems.join()).toContain(problem);
  });

  it("stays quick on an entry with many optional pieces", () => {
    const names = Array.from({ length: 20 }, (_, i) => `f${String(i)}`);
    const format: FileFormat = {
      ...BOOK,
      fields: [f("title"), ...names.slice(1).map((n) => f(n, false))],
      title: [p("", "title")],
      body: names.slice(1).map((n) => [p("", n)]),
    };
    const start = performance.now();
    checkFormat(`### A\n${"a\n".repeat(50)}`, format);
    expect(performance.now() - start).toBeLessThan(1000);
  });
});

describe("renderEntry", () => {
  it("leaves out an optional field with its fixed text", () => {
    const entry = renderEntry(BOOK, { title: "T", author: "A", plot: "P.", why: "W." });
    expect(entry).toEqual({ title: "T — A", body: ["P. **Why:** W."] });
  });
});

describe("learnFormat", () => {
  const answering = (...answers: unknown[]) => {
    const prompts: string[] = [];
    const model: FormatModel = ({ prompt }) => {
      prompts.push(prompt);
      return Promise.resolve(answers[prompts.length - 1]);
    };
    return { model, prompts };
  };

  it("returns the checked format", async () => {
    const { model, prompts } = answering(BOOK);
    expect(await learnFormat(BOOKS, model)).toMatchObject({ format: BOOK, matched: 3 });
    expect(prompts).toHaveLength(1);
    expect(prompts[0]).toContain(BOOKS);
  });

  it("asks again once, saying what was wrong", async () => {
    const { model, prompts } = answering(
      { ...BOOK, title: [p("", "title", " by "), p("", "author")] },
      BOOK,
    );
    expect(await learnFormat(BOOKS, model)).toMatchObject({ format: BOOK });
    expect(prompts[1]).toContain("only 0 of the 3 entries");
    expect(prompts[1]).toContain("### Dune — Frank Herbert");
  });

  it("gives up after a second wrong answer, in whatever shape", async () => {
    const { model, prompts } = answering({ ...BOOK, level: 5 }, "what?");
    await expect(learnFormat(BOOKS, model)).rejects.toMatchObject({ code: "NOT_LEARNED" });
    expect(prompts).toHaveLength(2);
  });

  it("hides Sagwan's own block IDs from the model", async () => {
    const item: FileFormat = {
      ...BOOK,
      kind: "item",
      fields: [f("task")],
      title: [p("", "task")],
      body: [],
    };
    const { model, prompts } = answering(item);
    const text = "- [ ] Call ^sg-01m96s2p3dcxkw4g1bxw079bth-1\n- Mine ^my-id\n";
    expect(await learnFormat(text, model)).toMatchObject({ matched: 2 });
    expect(prompts[0]).toContain("- [ ] Call\n- Mine ^my-id\n");
  });

  it("says so when the file has headings but no entries yet", async () => {
    const item: FileFormat = {
      ...BOOK,
      kind: "item",
      fields: [f("task")],
      title: [p("", "task")],
      body: [],
    };
    const { model } = answering(item, item);
    await expect(learnFormat("# Backlog\n\n## Tasks\n", model)).rejects.toMatchObject({
      code: "EMPTY",
      message: expect.stringContaining("no entries") as string,
    });
  });

  it("sends nothing for an empty or a very long file", async () => {
    const { model, prompts } = answering();
    await expect(learnFormat(" \n", model)).rejects.toMatchObject({ code: "EMPTY" });
    await expect(learnFormat("x".repeat(MAX_CHARS + 1), model)).rejects.toMatchObject({
      code: "TOO_LONG",
    });
    expect(prompts).toEqual([]);
  });
});

describe("anthropicModel", () => {
  const replying = (status: number, body: unknown) => {
    const calls: { url: string; headers: Headers; body: Record<string, unknown> }[] = [];
    const model = anthropicModel("test-key", (url, init) => {
      calls.push({
        url: url instanceof Request ? url.url : String(url),
        headers: new Headers(init?.headers),
        body: JSON.parse(init?.body as string) as Record<string, unknown>,
      });
      return Promise.resolve(
        Response.json(body, { status, headers: { "x-should-retry": "false" } }),
      );
    });
    return { model, calls };
  };
  const message = (text: string, stop_reason = "end_turn") => ({
    type: "message",
    role: "assistant",
    content: [
      { type: "thinking", thinking: "", signature: "" },
      { type: "text", text },
    ],
    stop_reason,
  });
  const ask = { system: "s", prompt: "p" };

  it("asks Haiku 5.5 for an answer in the format's shape, with the given key", async () => {
    const { model, calls } = replying(200, message(JSON.stringify(BOOK)));
    expect(await model(ask)).toEqual(BOOK);
    expect(calls[0]?.url).toMatch(/^https:\/\/api\.anthropic\.com\/v1\/messages/);
    expect(calls[0]?.headers.get("authorization")).toBe("Bearer test-key");
    expect(calls[0]?.body).toMatchObject({
      model: "claude-haiku-5-5",
      output_config: { format: { type: "json_schema" } },
    });
  });

  it.each([
    ["a refused key", 401, { error: { message: "no" } }, "SAGWAN_LLM_API_KEY"],
    ["the rate limit", 429, { error: { message: "no" } }, "rate limit"],
    ["another error", 400, { error: { message: "credit too low" } }, "credit too low"],
    ["a cut answer", 200, message("{", "max_tokens"), "max_tokens"],
    ["a refusal", 200, message("", "refusal"), "refusal"],
    ["no JSON", 200, message("hm"), "not valid JSON"],
  ])("explains %s", async (_name, status, body, expected) => {
    const { model } = replying(status, body);
    await expect(model(ask)).rejects.toMatchObject({
      code: "MODEL_FAILED",
      message: expect.stringContaining(expected) as string,
    });
  });
});
