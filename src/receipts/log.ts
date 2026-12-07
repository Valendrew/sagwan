// The receipt log (R-RCP-02, Q12, Q124): one JSONL file per month in
// `$SAGWAN_DATA_DIR/receipts/`, outside every source and the index.
//
// The month comes from the receipt id (a ULID carries its creation time), so `find`
// reads one file. Appends are serialised, written whole with O_APPEND and fsynced. A line
// that doesn't parse (a crash mid-append) is skipped when reading and reported in `damaged`;
// the next append starts on a line of its own, so the damage never spreads.
import { constants } from "node:fs";
import { mkdir, open, readdir, readFile, type FileHandle } from "node:fs/promises";
import path from "node:path";
import { decodeTime } from "ulid";
import { isErrno } from "../config/paths.js";
import { itemKey } from "../markdown/index.js";
import { RECEIPT_ID } from "../memory/ids.js";
import { KeyedLock } from "../writers/lock.js";
import type { Receipt, UndoReceipt } from "./receipt.js";

export class ReceiptError extends Error {
  override readonly name = "ReceiptError";
  constructor(
    readonly code: "RECEIPT_NOT_SAVED" | "RECEIPT_ID_INVALID",
    message: string,
  ) {
    super(message);
  }
}

const MONTH_FILE = /^\d{4}-\d{2}\.jsonl$/;

/** `2026-12.jsonl` for a receipt id made in December 2026 (UTC). */
export function monthFileOf(id: string): string {
  if (!RECEIPT_ID.test(id))
    throw new ReceiptError("RECEIPT_ID_INVALID", `${id} is not a receipt id`);
  try {
    return new Date(decodeTime(id.toUpperCase())).toISOString().slice(0, 7) + ".jsonl";
  } catch {
    // The right shape, but a time no clock gives.
    throw new ReceiptError("RECEIPT_ID_INVALID", `${id} is not a receipt id`);
  }
}

export class ReceiptLog {
  readonly #dir: string;
  readonly #lock = new KeyedLock();
  /** Unparsable lines seen while reading, as `<file>:<line>`. */
  readonly damaged: string[] = [];

  /** `dir` is `$SAGWAN_DATA_DIR/receipts`. */
  constructor(dir: string) {
    this.#dir = dir;
  }

  get dir(): string {
    return this.#dir;
  }

  /** Appends one receipt; RECEIPT_NOT_SAVED if it can't be made durable (Q124). */
  async append(receipt: Receipt): Promise<void> {
    const file = path.join(this.#dir, monthFileOf(receipt.id));
    const line = JSON.stringify(receipt) + "\n";
    try {
      await this.#lock.run("log", async () => {
        await mkdir(this.#dir, { recursive: true, mode: 0o700 });
        const flags =
          constants.O_RDWR | constants.O_APPEND | constants.O_CREAT | constants.O_NOFOLLOW;
        const handle = await open(file, flags, 0o600);
        try {
          await handle.appendFile((await endsMidLine(handle)) ? "\n" + line : line);
          await handle.sync();
        } finally {
          await handle.close();
        }
      });
    } catch (err) {
      throw new ReceiptError(
        "RECEIPT_NOT_SAVED",
        `the write landed, but its receipt ${receipt.id} could not be saved (${(err as Error).message}), so it can't be undone through Sagwan`,
      );
    }
  }

  /** The receipt with this id, or undefined. */
  async find(id: string): Promise<Receipt | undefined> {
    const receipts = await this.#readMonth(monthFileOf(id));
    // The last one wins if a receipt was ever written twice.
    return receipts.findLast((r) => r.id === id);
  }

  /** The undo of save `id`, or undefined. An undo is never older than its save. */
  async findUndoOf(id: string): Promise<UndoReceipt | undefined> {
    const first = monthFileOf(id);
    for (const month of (await this.#months()).filter((m) => m >= first)) {
      for (const r of await this.#readMonth(month))
        if (r.op === "undo" && r.undoes === id) return r;
    }
    return undefined;
  }

  /**
   * What saves wrote to a file and no undo took back: the key of each text (`itemKey`), and
   * the last save that wrote it. This is all that ties a line to its save (Q174).
   */
  async savesTo(target: string): Promise<Map<string, string>> {
    const saves = new Map<string, readonly string[]>();
    for (const month of await this.#months())
      for (const r of await this.#readMonth(month)) {
        if (r.target.id !== target) continue;
        if (r.op === "undo") saves.delete(r.undoes);
        else
          saves.set(
            r.id,
            r.written.map((w) => itemKey(w.text)),
          );
      }
    const found = new Map<string, string>();
    for (const [id, keys] of saves) for (const key of keys) found.set(key, id);
    return found;
  }

  /** The most recent receipts, newest first. */
  async recent(limit: number): Promise<Receipt[]> {
    const months = (await this.#months()).reverse();
    const out: Receipt[] = [];
    for (const month of months) {
      const receipts = await this.#readMonth(month);
      for (let i = receipts.length - 1; i >= 0 && out.length < limit; i--) {
        const r = receipts[i];
        if (r) out.push(r);
      }
      if (out.length >= limit) break;
    }
    return out;
  }

  async #months(): Promise<string[]> {
    try {
      return (await readdir(this.#dir)).filter((f) => MONTH_FILE.test(f)).sort();
    } catch (err) {
      if (isErrno(err, "ENOENT")) return [];
      throw err;
    }
  }

  async #readMonth(name: string): Promise<Receipt[]> {
    let text: string;
    try {
      text = await readFile(path.join(this.#dir, name), "utf8");
    } catch (err) {
      if (isErrno(err, "ENOENT")) return [];
      throw err;
    }
    const out: Receipt[] = [];
    text.split("\n").forEach((line, i) => {
      if (line.trim() === "") return;
      try {
        out.push(JSON.parse(line) as Receipt);
      } catch {
        const where = `${name}:${String(i + 1)}`;
        if (!this.damaged.includes(where)) this.damaged.push(where);
      }
    });
    return out;
  }
}

/** True if the file's last line has no newline: an earlier append was cut short. */
async function endsMidLine(handle: FileHandle): Promise<boolean> {
  const { size } = await handle.stat();
  if (size === 0) return false;
  const { buffer } = await handle.read(Buffer.alloc(1), 0, 1, size - 1);
  return buffer[0] !== 0x0a;
}
