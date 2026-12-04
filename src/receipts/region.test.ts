import { describe, expect, it } from "vitest";
import { changedRegion, splitKeepingEnds } from "./region.js";

/** Puts `before` back where `after` is: what undo will do (2.7). */
function undo(text: string, r: ReturnType<typeof changedRegion>): string {
  const lines = splitKeepingEnds(text);
  const n = splitKeepingEnds(r.after).length;
  return [...lines.slice(0, r.startLine - 1), r.before, ...lines.slice(r.startLine - 1 + n)].join(
    "",
  );
}

describe("changed region (R-RCP-03, Q125)", () => {
  it("is a pure insertion in the middle of a section", () => {
    const before = "## Work\n- a\n## Home\n- b\n";
    const after = "## Work\n- a\n- new ^sg-x-1\n## Home\n- b\n";
    const r = changedRegion(before, after);
    expect(r).toEqual({ startLine: 3, before: "", after: "- new ^sg-x-1\n" });
    expect(undo(after, r)).toBe(before);
  });

  it("includes a last line that gained its newline", () => {
    const before = "## Tasks\n- a";
    const after = "## Tasks\n- a\n- b\n";
    const r = changedRegion(before, after);
    expect(r).toEqual({ startLine: 2, before: "- a", after: "- a\n- b\n" });
    expect(undo(after, r)).toBe(before);
  });

  it("covers created headings and keeps CRLF line endings", () => {
    const before = "# Top\r\n- a\r\n";
    const after = "# Top\r\n- a\r\n\r\n## New\r\n- b\r\n";
    const r = changedRegion(before, after);
    expect(r).toEqual({ startLine: 3, before: "", after: "\r\n## New\r\n- b\r\n" });
    expect(undo(after, r)).toBe(before);
  });

  it("is empty when nothing changed, and handles an empty file", () => {
    expect(changedRegion("x\n", "x\n")).toEqual({ startLine: 2, before: "", after: "" });
    expect(changedRegion("", "- a\n")).toEqual({ startLine: 1, before: "", after: "- a\n" });
  });
});
