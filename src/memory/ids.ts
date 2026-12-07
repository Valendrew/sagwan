// Receipt ids and line markers (R-PRV-03, Q81, Q109, Q111).
//
// One `save` call gets one receipt id, a ULID: 48 bits of time then 80 random bits, so ids
// sort by creation time. Until Q174 each line ended with `^sg-<receipt id>-<n>`; such lines
// are still recognised, never written. ULIDs come from the `ulid` package's monotonic factory, lowercased (Obsidian block
// IDs are case-sensitive, and lowercase reads better in a note).
import { monotonicFactory } from "ulid";

/** A source of numbers in [0, 1), as the `ulid` package takes it. */
export type PRNG = () => number;

/** Crockford base32 in lowercase: digits and letters without i, l, o, u. */
const ULID_CHARS = "[0-9a-hjkmnp-tv-z]";
export const RECEIPT_ID = new RegExp(`^${ULID_CHARS}{26}$`);
export const LINE_MARKER = new RegExp(`^\\^sg-(${ULID_CHARS}{26})-([1-9][0-9]*)$`);

export type IdFactory = (now?: number) => string;

/**
 * A monotonic id source: ids made in the same millisecond, or after the clock moved back,
 * still increase. `prng` is for tests; the default is the platform's secure random source.
 */
export function createIdFactory(prng?: PRNG): IdFactory {
  const next = monotonicFactory(prng);
  return (now) => next(now).toLowerCase();
}

/** The process-wide source of receipt ids. */
export const newReceiptId: IdFactory = createIdFactory();

export function parseLineMarker(marker: string): { receiptId: string; n: number } | undefined {
  const m = LINE_MARKER.exec(marker);
  return m?.[1] && m[2] ? { receiptId: m[1], n: Number(m[2]) } : undefined;
}
