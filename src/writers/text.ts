// What both writers share: errors, the shape of a transform and its outcome, and how file
// bytes become the text the Markdown layer sees.
import type { Transformed } from "./types.js";

export type WriteErrorCode =
  | "FILE_MISSING"
  | "FILE_UNREADABLE"
  | "CONFLICT"
  | "CROSS_DEVICE"
  /** The file is missing while sync is still running (Q95). */
  | "SYNC_PENDING"
  | "SYMLINK"
  | "SOURCE_MISMATCH"
  | "GIT_FAILED"
  /** The push failed without an answer: it may have landed (Q128). */
  | "PUSH_UNCERTAIN";

export class WriteError extends Error {
  override readonly name = "WriteError";
  constructor(
    readonly code: WriteErrorCode,
    message: string,
  ) {
    super(message);
  }
}

export function missing(rel: string): WriteError {
  return new WriteError(
    "FILE_MISSING",
    `${rel} is missing; Sagwan never creates a note: create it, or remove it from sagwan.yaml`,
  );
}

const BOM = "﻿";
// fatal: a note that isn't UTF-8 is refused, not mangled. ignoreBOM: a BOM is kept as text.
const utf8 = new TextDecoder("utf-8", { fatal: true, ignoreBOM: true });

export function decode(bytes: Uint8Array, rel: string): string {
  try {
    return utf8.decode(bytes);
  } catch {
    throw new WriteError("FILE_UNREADABLE", `${rel} is not valid UTF-8; Sagwan leaves it alone`);
  }
}

export function hideBom(text: string): string {
  return text.startsWith(BOM) ? text.slice(BOM.length) : text;
}

/**
 * Runs `transform` on `before`. A byte-order mark stays in the file but is hidden from the
 * Markdown layer, whose parser would otherwise read it as part of the first heading.
 */
export function applyTransform<T>(
  before: string,
  transform: (text: string) => Transformed<T>,
): { after: string; result: T } {
  const bom = before.startsWith(BOM) ? BOM : "";
  const { text, result } = transform(hideBom(before));
  return { after: bom + text, result };
}
