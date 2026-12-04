// Receipts: provenance, the monthly JSONL log (ticket 2.6); idempotency and undo (2.7);
// sync health (2.8).
export { monthFileOf, ReceiptError, ReceiptLog } from "./log.js";
export {
  buildSaveReceipt,
  cleanReport,
  githubCommitUrl,
  PRINCIPAL,
  receiptText,
  SPACE,
  tokenIdOf,
  type Provenance,
  type Receipt,
  type SaveReceiptInput,
  type SyncState,
} from "./receipt.js";
export { changedRegion, splitKeepingEnds, type Region } from "./region.js";
