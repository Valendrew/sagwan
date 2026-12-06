import { describe, expect, it } from "vitest";
import { appendItems } from "./append.js";
import { lineStatus, listItems } from "./items.js";
import { parseDoc } from "./outline.js";

const ID = "01m912r39j1k169d8nedb8y38k";
const FILE = `- loose

## Work
- [ ] open ^sg-${ID}-1
- [x] done
  - child ^mine
para

### CI
1. numbered

## Home
- last
\`\`\`
- not an item
\`\`\`
`;

describe("listItems (R-TOOL-05, Q138)", () => {
  it("lists every item in the file, ticked ones too", () => {
    expect(listItems(FILE).items).toEqual([
      { text: "loose", state: "bullet", line: 1, heading: [], depth: 0 },
      { text: "open", state: "open", line: 4, heading: ["Work"], depth: 0, receiptId: ID },
      { text: "done", state: "done", line: 5, heading: ["Work"], depth: 0 },
      // Without a blank line, Markdown reads `para` as part of the item above.
      { text: "child ^mine\npara", state: "bullet", line: 6, heading: ["Work"], depth: 1 },
      { text: "numbered", state: "bullet", line: 10, heading: ["Work", "CI"], depth: 0 },
      { text: "last", state: "bullet", line: 13, heading: ["Home"], depth: 0 },
    ]);
  });

  it("keeps to a heading, its sub-headings included", () => {
    const texts = (heading: string[]) => listItems(FILE, heading).items.map((i) => i.text);
    expect(texts(["work"])).toEqual(["open", "done", "child ^mine\npara", "numbered"]);
    expect(texts(["Work", "CI"])).toEqual(["numbered"]);
    expect(texts(["Home"])).toEqual(["last"]);
  });

  it("reports an unknown heading with the outline, and a repeated one", () => {
    expect(() => listItems(FILE, ["Nope"])).toThrow(/no heading Nope.*\n## Work\n {2}### CI/s);
    const twice = listItems("## A\n- one\n## A\n- two\n", ["A"]);
    expect(twice.items.map((i) => i.text)).toEqual(["one"]);
    expect(twice.warnings[0]).toContain("appears 2 times");
  });
});

describe("lineStatus (Q135)", () => {
  const { text } = appendItems("## T\n", { heading: ["T"], items: [{ text: "A" }], receiptId: ID });
  const of = (t: string) => lineStatus(parseDoc(t), ID, 1, { text: "A", format: "bullet" });
  it.each([
    ["there", text],
    ["there", "# moved\n\n" + text.replace("## T\n", "")],
    ["changed", text.replace("- A", "- [x] A")],
    ["changed", text + "  - child\n"],
    ["changed", text + text],
    ["missing", "## T\n"],
    ["missing", text.replace(/ \^sg.*/, "")],
    ["missing", "## T\nSee [[T#^sg-" + ID + "-1]]\n"],
  ])("%s: %j", (status, t) => {
    expect(of(t)).toBe(status);
  });
});
