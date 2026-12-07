// One `save` call, end to end (R-RCP-01, R-RCP-02, R-WRT-05, R-PRV-01, R-PRV-02, Q109,
// Q124–Q128): find the destination, take one receipt id, write the items through the source's
// writer, build the receipt, append it to the log, return it. The MCP tool (2.9) is a thin
// layer over this.
//
// Every call that reaches a writer gets a receipt and a log line, including one where every
// item was a duplicate (`changed: false`). A refused call (bad text, unknown file, missing
// heading, CONFLICT) throws before anything is written and gets no receipt.
//
// A retry is recognised by the file alone (Q128): items still open there are skipped, and
// each names the save that wrote it.
import { addEntries } from "../formats/add.js";
import type { Values } from "../formats/schema.js";
import {
  appendItems,
  itemKey,
  MarkdownError,
  type AppendItem,
  type AppendResult,
  type SkippedItem,
} from "../markdown/index.js";
import { buildSaveReceipt, type Provenance, type SaveReceipt } from "../receipts/receipt.js";
import { saveSubject } from "../writers/github.js";
import { newReceiptId } from "./ids.js";
import { cleanProvenance, withTarget, type WriteDeps } from "./target.js";

export interface SaveRequest {
  /** `<source>:<file>`, a configured destination. */
  readonly file: string;
  readonly heading?: readonly string[];
  readonly createHeading?: boolean;
  /** For a file without a format. */
  readonly items?: readonly AppendItem[];
  /** For a file with one: the fields of each entry (Q167). */
  readonly entries?: readonly Values[];
  readonly provenance: Provenance;
}

export async function save(deps: WriteDeps, req: SaveRequest): Promise<SaveReceipt> {
  return withTarget(deps, req.file, async (target) => {
    const id = (deps.newId ?? newReceiptId)();
    const provenance = cleanProvenance(req.provenance);
    const add = await adder(deps, req);
    const outcome = await target.update(
      (text) => {
        const result = add(text);
        return { text: result.text, result };
      },
      (result) => ({
        subject: saveSubject(target.dest.file, result.items.length, result.heading),
        receiptId: id,
      }),
    );
    const skipped = await withSavedBy(deps, target.dest.id, outcome.result.skipped);
    const receipt = buildSaveReceipt({
      id,
      now: (deps.now ?? (() => new Date()))(),
      source: target.dest.source,
      sourceType: target.type,
      file: target.dest.file,
      append: { ...outcome.result, skipped },
      outcome,
      ...(outcome.commitUrl === undefined ? {} : { commitUrl: outcome.commitUrl }),
      provenance,
    });
    await deps.log.append(receipt);
    return receipt;
  });
}

/** How this file is added to: in its format if the user approved one, else as list items. */
async function adder(deps: WriteDeps, req: SaveRequest): Promise<(text: string) => AppendResult> {
  const format = await deps.formats.get(req.file);
  const { items = [], entries = [] } = req;
  const where = {
    ...(req.heading === undefined ? {} : { heading: req.heading }),
    ...(req.createHeading === undefined ? {} : { createHeading: req.createHeading }),
  };
  const fail = (message: string): never => {
    throw new MarkdownError("FIELDS_INVALID", message);
  };
  if (format) {
    if (items.length > 0 || entries.length === 0)
      fail(
        `${req.file} has a format: send \`entries\`, not \`items\`. Call \`read\` with \`fields: true\` to see its fields`,
      );
    const saved = new Set((await deps.log.savesTo(req.file)).keys());
    return (text) => addEntries(text, format, { ...where, entries, saved });
  }
  if (entries.length > 0 || items.length === 0)
    fail(`${req.file} has no format: send \`items\`, not \`entries\``);
  return (text) => appendItems(text, { ...where, items });
}

/**
 * Names the save that wrote each item already there, if it is in the log for this file (Q128).
 * Never fails: the write has already landed.
 */
async function withSavedBy(
  deps: WriteDeps,
  target: string,
  skipped: readonly SkippedItem[],
): Promise<readonly SkippedItem[]> {
  if (skipped.length === 0) return skipped;
  const saves = await deps.log.savesTo(target).catch(() => new Map<string, string>());
  return skipped.map((s) => {
    const savedBy = s.reason === "file" ? saves.get(itemKey(s.text)) : undefined;
    return savedBy === undefined ? s : { ...s, savedBy };
  });
}
