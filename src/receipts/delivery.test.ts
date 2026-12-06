import { describe, expect, it } from "vitest";
import type { SyncHealth } from "../sync/monitor.js";
import { deliveryOf, deliveryText } from "./delivery.js";
import { receiptText, type Receipt } from "./receipt.js";

const ROOT = "/data/sources/vault";

function receipt(type: "obsidian" | "github", changed = true): Receipt {
  return {
    op: "save",
    id: "01m912r39j1k169d8nedb8y38k",
    changed,
    target: { id: "vault:T.md", type, source: "vault", file: "T.md", heading: ["Work"] },
    written: changed ? [{ text: "A", format: "bullet", line: 1 }] : [],
    skipped: [],
    createdHeadings: [],
    warnings: [],
  } as unknown as Receipt;
}

const sync = (health: SyncHealth, failed?: Date) => ({
  health: (root: string) => (expect(root).toBe(ROOT), health),
  mergeFailedAt: (_: string, file: string) => (expect(file).toBe("T.md"), failed),
});

describe("delivery (R-RCP-05, Q132–Q135)", () => {
  it("is confirmed for a pushed commit, with no sync state", () => {
    const view = sync({ state: "stalled" });
    expect(deliveryOf(receipt("github"), view, ROOT)).toEqual({ delivery: "confirmed" });
    expect(deliveryOf(receipt("github", false), view, ROOT)).toEqual({});
    expect(deliveryText({ delivery: "confirmed" })).toEqual([]);
  });

  it("is unverified for a vault, however healthy sync is", () => {
    const d = deliveryOf(receipt("obsidian"), sync({ state: "ok" }), ROOT);
    expect(d).toEqual({ delivery: "unverified", sync: { state: "ok" } });
    expect(receiptText(receipt("obsidian"), d)).toBe(
      "Saved 1 item to vault:T.md › Work (receipt 01m912r39j1k169d8nedb8y38k).\n" +
        "The change is on this PC; its upload to Obsidian Sync is not confirmed.",
    );
  });

  it("warns about an old copy even when nothing was saved", () => {
    const d = deliveryOf(
      receipt("obsidian", false),
      sync({ state: "stalled", forMs: 12 * 60_000 }),
      ROOT,
    );
    expect(d.delivery).toBeUndefined();
    expect(deliveryText(d)).toEqual([
      "Warning: no sync progress for 12 min. Uploads may be delayed, and this PC's copy may be out of date.",
    ]);
  });

  it.each<[SyncHealth, string]>([
    [{ state: "stalled", forMs: 91_000 }, "no sync progress for 1 min"],
    [{ state: "stalled", forMs: 5 * 3_600_000 }, "no sync progress for 5 h"],
    [{ state: "stalled", forMs: 72 * 3_600_000 }, "no sync progress for 3 days"],
    [{ state: "stalled" }, "no sync activity found"],
    [{ state: "starting" }, "the first sync hasn't finished"],
  ])("describes %j", (health, text) => {
    expect(deliveryText({ sync: health })[0]).toContain(text);
  });

  it("reports a failed merge and points to the version history", () => {
    const at = new Date("2026-12-06T10:00:00.000Z");
    const d = deliveryOf(receipt("obsidian"), sync({ state: "ok" }, at), ROOT);
    expect(d.mergeFailedAt).toBe(at.toISOString());
    expect(deliveryText(d).at(-1)).toContain("version history");
  });
});
