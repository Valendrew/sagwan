import { describe, expect, it } from "vitest";
import { appendItems } from "../markdown/index.js";
import type { WriteOutcome } from "../writers/types.js";
import {
  buildSaveReceipt,
  cleanReport,
  githubCommitUrl,
  receiptText,
  tokenIdOf,
  type Provenance,
} from "./receipt.js";

const ID = "01m912r39j1k169d8nedb8y38k";
const NOW = new Date("2026-12-04T18:00:00.000Z");
const PROV: Provenance = {
  auth: "bearer",
  tokenId: "0123456789ab",
  client: "claude-code",
  agent: "Claude Code",
  conversation: "c-42",
  ip: "100.64.0.7",
};

function vaultReceipt(before: string, heading: string[], texts: string[], create = false) {
  const append = appendItems(before, {
    heading,
    createHeading: create,
    items: texts.map((text) => ({ text })),
    receiptId: ID,
  });
  const outcome: WriteOutcome<unknown> = {
    result: append,
    before,
    after: append.text,
    changed: append.text !== before,
    attempts: 1,
    lockWaitMs: 0.04,
    durationMs: 12.345,
  };
  return buildSaveReceipt({
    id: ID,
    now: NOW,
    source: "vault",
    sourceType: "obsidian",
    file: "Sagwan-test/Tasks.md",
    append,
    outcome,
    provenance: PROV,
  });
}

describe("receipt (R-RCP-01, R-RCP-03, R-RCP-06, R-PRV-01, R-PRV-02)", () => {
  it("records what, where, the region, timings, provenance, principal and space", () => {
    const r = vaultReceipt("## Work\n- [ ] Fix CI\n", ["Work"], ["Rotate keys"]);
    expect(r).toEqual({
      id: ID,
      time: "2026-12-04T18:00:00.000Z",
      op: "save",
      principal: "owner",
      space: "personal",
      target: {
        id: "vault:Sagwan-test/Tasks.md",
        type: "obsidian",
        source: "vault",
        file: "Sagwan-test/Tasks.md",
        heading: ["Work"],
      },
      changed: true,
      written: [{ text: "Rotate keys", format: "checkbox", line: 3 }],
      skipped: [],
      createdHeadings: [],
      warnings: [],
      change: {
        startLine: 3,
        before: "",
        after: `- [ ] Rotate keys ^sg-${ID}-1\n`,
        checksumBefore: expect.stringMatching(/^sha256:[0-9a-f]{64}$/) as string,
        checksumAfter: expect.stringMatching(/^sha256:[0-9a-f]{64}$/) as string,
      },
      sync: { state: "not_checked" },
      attempts: 1,
      lockWaitMs: 0,
      durationMs: 12.3,
      provenance: PROV,
    });
  });

  it("reads as a short text for the model: vault save (Q127)", () => {
    const r = vaultReceipt(
      "## Home\n- Buy milk\n",
      ["Work", "CI"],
      ["Rotate keys", "Buy milk", "Rotate keys"],
      true,
    );
    expect(receiptText(r)).toBe(
      [
        `Saved 1 item to vault:Sagwan-test/Tasks.md › Work › CI (receipt ${ID}).`,
        "Created heading Work.",
        "Created heading Work › CI.",
        'Skipped 1 duplicate already in the file: "Buy milk" (line 2 under Home).',
        'Skipped 1 repeat within this call: "Rotate keys".',
        "Sync: not checked yet.",
      ].join("\n"),
    );
  });

  it("reads as a short text: nothing saved, and a GitHub commit", () => {
    const none = vaultReceipt("- Buy milk\n", [], ["Buy milk"]);
    expect(none.changed).toBe(false);
    expect(none.change).toBeUndefined();
    expect(receiptText(none)).toBe(
      [
        "Nothing saved to vault:Sagwan-test/Tasks.md (end of file): every item is already there.",
        'Skipped 1 duplicate already in the file: "Buy milk" (line 1).',
      ].join("\n"),
    );

    const append = appendItems("## Tasks\n", {
      heading: ["Tasks"],
      items: [{ text: "x" }],
      receiptId: ID,
    });
    const gh = buildSaveReceipt({
      id: ID,
      now: NOW,
      source: "scratch",
      sourceType: "github",
      file: "Sagwan/Tasks.md",
      append,
      outcome: {
        result: append,
        before: "## Tasks\n",
        after: append.text,
        changed: true,
        attempts: 2,
        lockWaitMs: 0,
        durationMs: 4614,
        commit: "b5a46b6",
      },
      commitUrl: githubCommitUrl("Valendrew", "test-repo-for-sagwan-test", "b5a46b6"),
      provenance: PROV,
    });
    expect(gh.target.commit).toBe("b5a46b6");
    expect(receiptText(gh)).toBe(
      [
        `Saved 1 item to scratch:Sagwan/Tasks.md › Tasks (receipt ${ID}).`,
        "Commit: https://github.com/Valendrew/test-repo-for-sagwan-test/commit/b5a46b6",
      ].join("\n"),
    );
  });
});

describe("provenance helpers (Q126)", () => {
  it("identifies a token by a short hash, never the token", () => {
    const id = tokenIdOf("super-secret-token");
    expect(id).toMatch(/^[0-9a-f]{12}$/);
    expect(id).toBe(tokenIdOf("super-secret-token"));
    expect(id).not.toBe(tokenIdOf("another-token"));
  });

  it("keeps self-reports single-line, without control or bidi characters, ≤ 200", () => {
    expect(cleanReport("  Claude\nCode‮ evil\u0000 ")).toBe("Claude Code evil");
    expect(cleanReport("\u0007\n ")).toBeUndefined();
    expect(cleanReport(undefined)).toBeUndefined();
    expect(Array.from(cleanReport("é".repeat(300)) ?? "")).toHaveLength(200);
  });
});
