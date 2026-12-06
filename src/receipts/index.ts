// Receipts: provenance, the monthly JSONL log (ticket 2.6); idempotency and undo (2.7);
// sync health (2.8).
export { deliveryOf, deliveryText, type Delivery } from "./delivery.js";
export { monthFileOf, ReceiptError, ReceiptLog } from "./log.js";
export {
  buildSaveReceipt,
  buildUndoReceipt,
  cleanReport,
  githubCommitUrl,
  PRINCIPAL,
  receiptText,
  SPACE,
  tokenIdOf,
  type Provenance,
  type Receipt,
  type SaveReceipt,
  type SaveReceiptInput,
  type UndoReceipt,
  type UndoReceiptInput,
} from "./receipt.js";
export { changedRegion, splitKeepingEnds, type Region } from "./region.js";
