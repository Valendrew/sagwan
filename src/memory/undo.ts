// `undo`: take back one save (R-RCP-04, Q55, Q129–Q131).
//
// Removes the lines that save wrote, if all of them are still exactly as written, and the
// headings it created that are now empty. The undo gets a receipt of its own. Undoing the same
// save again changes nothing and returns that first undo's receipt; an undo can't be undone.
import { itemKey, MarkdownError, removeItems, shortText } from "../markdown/index.js";
import {
  buildUndoReceipt,
  type Provenance,
  type SaveReceipt,
  type UndoReceipt,
} from "../receipts/receipt.js";
import { undoSubject } from "../writers/github.js";
import { newReceiptId } from "./ids.js";
import { cleanProvenance, withTarget, type WriteDeps } from "./target.js";

export type UndoErrorCode =
  "RECEIPT_NOT_FOUND" | "NOTHING_TO_UNDO" | "CANNOT_UNDO_UNDO" | "LINES_CHANGED";

export class UndoError extends Error {
  override readonly name = "UndoError";
  constructor(
    readonly code: UndoErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export interface UndoRequest {
  readonly receiptId: string;
  readonly provenance: Provenance;
}

export async function undo(deps: WriteDeps, req: UndoRequest): Promise<UndoReceipt> {
  const saved = await deps.log.find(req.receiptId);
  if (!saved)
    throw new UndoError("RECEIPT_NOT_FOUND", `there is no receipt ${req.receiptId} in the log`);
  if (saved.op === "undo")
    throw new UndoError(
      "CANNOT_UNDO_UNDO",
      `${saved.id} is itself an undo; to bring the items back, save them again`,
    );
  if (!saved.changed)
    throw new UndoError(
      "NOTHING_TO_UNDO",
      `receipt ${saved.id} wrote nothing: ${whyNothing(saved)}`,
    );

  return withTarget(deps, saved.target.id, async (target) => {
    const earlier = await deps.log.findUndoOf(saved.id);
    if (earlier) return earlier;

    // The same text saved again later is that save's, not this one's.
    const saves = await deps.log.savesTo(saved.target.id);
    for (const { text } of saved.written) {
      const owner = saves.get(itemKey(text));
      if (owner !== undefined && owner !== saved.id)
        throw new UndoError(
          "LINES_CHANGED",
          `nothing was undone in ${saved.target.id}: "${shortText(text)}" was saved again by receipt ${owner}`,
        );
    }

    const id = (deps.newId ?? newReceiptId)();
    const provenance = cleanProvenance(req.provenance);
    let outcome;
    try {
      outcome = await target.update(
        (text) => {
          const result = removeItems(text, {
            items: saved.written,
            created: saved.createdHeadings,
          });
          return { text: result.text, result };
        },
        () => ({
          subject: undoSubject(target.dest.file, saved.written.length),
          receiptId: id,
        }),
      );
    } catch (err) {
      if (!(err instanceof MarkdownError && err.code === "LINES_CHANGED")) throw err;
      throw new UndoError(
        "LINES_CHANGED",
        `nothing was undone in ${saved.target.id}: ${err.message}. ${lookInstead(saved)}`,
      );
    }
    const receipt = buildUndoReceipt({
      id,
      now: (deps.now ?? (() => new Date()))(),
      saved,
      removal: outcome.result,
      outcome,
      ...(outcome.commitUrl === undefined ? {} : { commitUrl: outcome.commitUrl }),
      provenance,
    });
    await deps.log.append(receipt);
    return receipt;
  });
}

function whyNothing(saved: SaveReceipt): string {
  const from = [...new Set(saved.skipped.flatMap((s) => s.savedBy ?? []))];
  return from.length > 0
    ? `its items were already there, saved by ${from.join(", ")}`
    : "its items were already there";
}

function lookInstead(saved: SaveReceipt): string {
  return saved.target.type === "obsidian"
    ? "To go back by hand, use the note's version history in Obsidian."
    : `To go back by hand, see the commit that saved it: ${saved.target.commitUrl ?? "unknown"}`;
}
