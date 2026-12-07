// The formats the user approved (R-FMT-01): one JSON file each in `$SAGWAN_DATA_DIR/formats/`,
// outside every source. Only `npm run format:learn` writes them, on this PC (Q169).
import { createHash } from "node:crypto";
import { mkdir, readFile, rename, writeFile } from "node:fs/promises";
import path from "node:path";
import * as z from "zod/v4";
import { isErrno } from "../config/paths.js";
import { formatSchema, type FileFormat } from "./schema.js";

const approvedSchema = z.object({
  /** The destination, e.g. `vault:Books.md`. */
  id: z.string(),
  approvedAt: z.string(),
  format: formatSchema,
});

export class FormatDamagedError extends Error {
  override readonly name = "FormatDamagedError";
  readonly code = "FORMAT_DAMAGED";
}

export class FormatStore {
  readonly #dir: string;

  /** `dir` is `$SAGWAN_DATA_DIR/formats`. */
  constructor(dir: string) {
    this.#dir = dir;
  }

  /** Undefined if the user hasn't approved one. */
  async get(id: string): Promise<FileFormat | undefined> {
    let text: string;
    try {
      text = await readFile(this.#file(id), "utf8");
    } catch (err) {
      if (isErrno(err, "ENOENT")) return undefined;
      throw err;
    }
    try {
      const approved = approvedSchema.parse(JSON.parse(text));
      if (approved.id === id) return approved.format;
    } catch {
      // Not JSON, or not a format: reported below.
    }
    throw new FormatDamagedError(
      `the approved format of ${id} is damaged; learn it again: npm run format:learn -- "${id}"`,
    );
  }

  /** Replaces any earlier one. Call it only when the user has said yes. */
  async approve(id: string, format: FileFormat): Promise<void> {
    await mkdir(this.#dir, { recursive: true, mode: 0o700 });
    const file = this.#file(id);
    const approved = { id, approvedAt: new Date().toISOString(), format };
    await writeFile(`${file}.new`, `${JSON.stringify(approved, null, 2)}\n`, { mode: 0o600 });
    await rename(`${file}.new`, file);
  }

  /** A hash, because a destination's path can be longer than a file name. */
  #file(id: string): string {
    return path.join(this.#dir, `${createHash("sha256").update(id).digest("hex")}.json`);
  }
}
