import { describe, expect, it } from "vitest";
import { appendItems } from "./append.js";
import { MarkdownError } from "./errors.js";
import { removeItems } from "./remove.js";

const ID = "01m912r39j1k169d8nedb8y38k";

/** Saves `texts`, lets `edit` change the file, then removes what was saved. */
function roundTrip(
  file: string,
  heading: string[],
  texts: string[],
  edit: (text: string) => string = (t) => t,
) {
  const saved = appendItems(file, {
    heading,
    createHeading: true,
    items: texts.map((text) => ({ text })),
    receiptId: ID,
  });
  const edited = edit(saved.text);
  return removeItems(edited, { receiptId: ID, items: saved.items, created: saved.created });
}

function refusal(...args: Parameters<typeof roundTrip>): string {
  try {
    roundTrip(...args);
  } catch (err) {
    expect((err as MarkdownError).code).toBe("LINES_CHANGED");
    return (err as Error).message;
  }
  throw new Error("expected LINES_CHANGED");
}

const FILE = "# T\n\n## Work\n- [ ] Fix CI\n\n## Home\n- Buy milk\n";

describe("removeItems (R-RCP-04, Q129, Q130)", () => {
  it.each([
    ["one item", FILE, ["T", "Work"], ["A"]],
    ["several items", FILE, ["T", "Work"], ["A", "B", "C"]],
    ["at the end of the file", FILE, [], ["A"]],
    ["a new heading", FILE, ["T", "Garden"], ["A"]],
    ["new nested headings", FILE, ["T", "Work", "CI"], ["A"]],
    ["two new headings", FILE, ["X", "Y"], ["A", "B"]],
    ["CRLF", FILE.replaceAll("\n", "\r\n"), ["T", "Garden"], ["A"]],
    ["an empty file", "", ["X"], ["A"]],
  ])("restores the file: %s", (_, file, heading, texts) => {
    expect(roundTrip(file, heading, texts).text).toBe(file);
  });

  it("leaves edits elsewhere alone and finds moved lines", () => {
    const r = roundTrip(FILE, ["T", "Work"], ["A", "B"], (t) => {
      const line = `- [ ] A ^sg-${ID}-1\n`;
      return t.replace(line, "").replace("- Buy milk\n", `- Buy bread\n- Buy milk\n${line}`);
    });
    expect(r.text).toBe(FILE.replace("- Buy milk\n", "- Buy bread\n- Buy milk\n"));
  });

  it("is not confused by a link to the line", () => {
    const link = `See [[Tasks#^sg-${ID}-1]]\n`;
    expect(roundTrip(FILE, ["T", "Work"], ["A"], (t) => t + "\n" + link).text).toContain(link);
  });

  it.each<[string, (t: string) => string, string]>([
    ["ticked", (t) => t.replace("- [ ] B", "- [x] B"), '"B" was changed (line 6)'],
    ["reworded", (t) => t.replace("- [ ] B", "- [ ] B2"), '"B" was changed'],
    ["indented", (t) => t.replace("- [ ] B", "  - [ ] B"), '"B" was changed'],
    ["deleted", (t) => t.replace(/^.*-2\n/m, ""), '"B" is no longer there'],
    ["copied", (t) => t + `- [ ] B ^sg-${ID}-2\n`, '"B" is there 2 times'],
    ["given a sub-item", (t) => t.replace("-2\n", "-2\n  - sub\n"), '"B" was changed'],
    ["given a second line", (t) => t.replace("-2\n", "-2\nmore\n"), '"B" was changed'],
    ["fenced off", (t) => t.replace("- [ ] B", "```\n- [ ] B"), '"B" was changed'],
  ])("refuses the whole save when one line was %s", (_, edit, message) => {
    expect(refusal(FILE, ["T", "Work"], ["A", "B"], edit)).toContain(message);
  });

  it("keeps a created heading that has something under it now", () => {
    const r = roundTrip(FILE, ["T", "Garden"], ["A"], (t) => t + "- mine\n");
    expect(r.text).toBe(FILE + "\n## Garden\n- mine\n");
    expect(r.keptHeadings).toEqual([["T", "Garden"]]);
    expect(r.removedHeadings).toEqual([]);
  });

  it("removes an empty created heading inside one that is kept", () => {
    const r = roundTrip(FILE, ["X", "Y"], ["A"], (t) => t.replace("# X\n", "# X\nmine\n"));
    expect(r.text).toBe(FILE + "\n# X\nmine\n");
    expect(r.keptHeadings).toEqual([["X"]]);
    expect(r.removedHeadings).toEqual([["X", "Y"]]);
  });

  it("never removes a heading the save didn't create", () => {
    expect(roundTrip("## Work\n", ["Work"], ["A"]).text).toBe("## Work\n");
  });

  it("leaves a renamed heading alone", () => {
    const r = roundTrip(FILE, ["T", "Garden"], ["A"], (t) => t.replace("Garden", "Yard"));
    expect(r.text).toBe(FILE + "\n## Yard\n");
    expect(r.keptHeadings).toEqual([]);
  });

  it("refuses when removing would turn the text around it into something else", () => {
    // Without the item, `---` would make the paragraph above a heading.
    expect(refusal("## Work\npara\n", ["Work"], ["A"], (t) => t + "---\n")).toContain(
      "would change the text around them",
    );
  });
});
