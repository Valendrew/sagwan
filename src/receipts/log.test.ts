import { appendFile, mkdtemp, readdir, readFile, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { createIdFactory } from "../memory/ids.js";
import { monthFileOf, ReceiptError, ReceiptLog } from "./log.js";
import type { Receipt } from "./receipt.js";

let dir: string;
// A fresh factory per test: a monotonic factory never goes back in time.
let newId = createIdFactory();
const NOV = Date.UTC(2026, 10, 30, 23, 59);
const DEC = Date.UTC(2026, 11, 1, 0, 1);

/** Enough of a receipt for the log, which stores whatever it is given. */
function fake(id: string, note = ""): Receipt {
  return { id, op: "save", note } as unknown as Receipt;
}

beforeEach(async () => {
  newId = createIdFactory();
  dir = await mkdtemp(path.join(tmpdir(), "sagwan-receipts-"));
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("receipt log (R-RCP-02, Q124)", () => {
  it("files each receipt under the month its id was made", () => {
    expect(monthFileOf(newId(NOV))).toBe("2026-11.jsonl");
    expect(monthFileOf(newId(DEC))).toBe("2026-12.jsonl");
    expect(() => monthFileOf("nope")).toThrow(ReceiptError);
  });

  it("appends one JSON line per receipt, finds by id, lists newest first across months", async () => {
    const log = new ReceiptLog(path.join(dir, "receipts"));
    const a = newId(NOV);
    const b = newId(DEC);
    const c = newId(DEC + 1000);
    for (const id of [a, b, c]) await log.append(fake(id));
    expect((await readdir(log.dir)).sort()).toEqual(["2026-11.jsonl", "2026-12.jsonl"]);
    const dec = await readFile(path.join(log.dir, "2026-12.jsonl"), "utf8");
    expect(dec.split("\n")).toHaveLength(3); // two lines and the final newline
    expect((await log.find(a))?.id).toBe(a);
    expect(await log.find(newId(DEC + 5000))).toBeUndefined();
    expect((await log.recent(2)).map((r) => r.id)).toEqual([c, b]);
    expect((await log.recent(10)).map((r) => r.id)).toEqual([c, b, a]);
  });

  it("keeps its files private to Sagwan", async () => {
    const log = new ReceiptLog(path.join(dir, "receipts"));
    await log.append(fake(newId(DEC)));
    expect((await stat(log.dir)).mode & 0o777).toBe(0o700);
    expect((await stat(path.join(log.dir, "2026-12.jsonl"))).mode & 0o777).toBe(0o600);
  });

  it("keeps every receipt through parallel appends", async () => {
    const log = new ReceiptLog(path.join(dir, "receipts"));
    const ids = Array.from({ length: 50 }, (_, i) => newId(DEC + i));
    await Promise.all(ids.map((id) => log.append(fake(id, "x".repeat(5000)))));
    expect((await log.recent(100)).map((r) => r.id).sort()).toEqual([...ids].sort());
  });

  it("skips a damaged line, as a crash mid-append leaves, and keeps the next receipt", async () => {
    const log = new ReceiptLog(path.join(dir, "receipts"));
    const a = newId(DEC);
    await log.append(fake(a));
    await appendFile(path.join(log.dir, "2026-12.jsonl"), '{"id":"01m9');
    const b = newId(DEC + 10);
    await log.append(fake(b));
    expect((await log.recent(10)).map((r) => r.id)).toEqual([b, a]);
    expect(await log.find(b)).toEqual(fake(b));
    expect(log.damaged).toEqual(["2026-12.jsonl:2"]);
  });

  it("fails with RECEIPT_NOT_SAVED, naming the id, when it can't write", async () => {
    const blocked = path.join(dir, "receipts");
    await writeFile(blocked, "not a folder");
    const log = new ReceiptLog(blocked);
    const id = newId(DEC);
    const err = await log.append(fake(id)).catch((e: unknown) => e);
    expect(err).toBeInstanceOf(ReceiptError);
    expect((err as ReceiptError).code).toBe("RECEIPT_NOT_SAVED");
    expect((err as Error).message).toContain(id);
  });

  it("reads nothing from a log that doesn't exist yet", async () => {
    const log = new ReceiptLog(path.join(dir, "none"));
    expect(await log.recent(5)).toEqual([]);
    expect(await log.find(newId(DEC))).toBeUndefined();
  });
});
