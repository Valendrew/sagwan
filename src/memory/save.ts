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
import { appendItems, type AppendItem, type SkippedItem } from "../markdown/index.js";
import { buildSaveReceipt, type Provenance, type SaveReceipt } from "../receipts/receipt.js";
import type { ReceiptLog } from "../receipts/log.js";
import { saveSubject } from "../writers/github.js";
import { newReceiptId } from "./ids.js";
import { cleanProvenance, withTarget, type WriteDeps } from "./target.js";

export interface SaveRequest {
  /** `<source>:<file>`, a configured destination. */
  readonly file: string;
  readonly heading?: readonly string[];
  readonly createHeading?: boolean;
  readonly items: readonly AppendItem[];
  readonly provenance: Provenance;
}

export async function save(deps: WriteDeps, req: SaveRequest): Promise<SaveReceipt> {
  return withTarget(deps, req.file, async (target) => {
    const id = (deps.newId ?? newReceiptId)();
    const provenance = cleanProvenance(req.provenance);
    const outcome = await target.update(
      (text) => {
        const result = appendItems(text, {
          ...(req.heading === undefined ? {} : { heading: req.heading }),
          ...(req.createHeading === undefined ? {} : { createHeading: req.createHeading }),
          items: req.items,
          receiptId: id,
        });
        return { text: result.text, result };
      },
      (result) => ({
        subject: saveSubject(target.dest.file, result.items.length, result.heading),
        receiptId: id,
        ...(provenance.client === undefined ? {} : { client: provenance.client }),
      }),
    );
    const skipped = await Promise.all(
      outcome.result.skipped.map((s) => confirmSavedBy(deps.log, target.dest.id, s)),
    );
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

/**
 * Keeps `savedBy` only if that save is in the log, for this file (Q128): a marker can be
 * copied, or outlive its receipt. Never fails: the write has already landed.
 */
async function confirmSavedBy(
  log: ReceiptLog,
  target: string,
  item: SkippedItem,
): Promise<SkippedItem> {
  const { savedBy, ...rest } = item;
  if (savedBy === undefined) return rest;
  const receipt = await log.find(savedBy).catch(() => undefined);
  return receipt?.op === "save" && receipt.target.id === target ? item : rest;
}
