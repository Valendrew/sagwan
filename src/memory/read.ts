// Reading: one file, the map of every file, the items in one, and recent receipts
// (R-TOOL-04, R-TOOL-05, R-TOOL-09, Q79, Q135–Q138). Only configured destinations.
//
// A GitHub file is read from the clone, refreshed if it is more than 30 s old; if GitHub can't
// be reached, the copy is used and a warning says so (Q136).
import { findDestination } from "../config/destinations.js";
import { readInside } from "../config/paths.js";
import type { Destination } from "../config/schema.js";
import {
  checksum,
  itemKey,
  listItems,
  locate,
  outline,
  parseDoc,
  type ListedItem,
  type Outline,
} from "../markdown/index.js";
import { deliveryText } from "../receipts/delivery.js";
import type { Receipt } from "../receipts/receipt.js";
import { exampleEntries, groupsOf } from "../formats/entries.js";
import type { FileFormat, Values } from "../formats/schema.js";
import { hideBom, missing } from "../writers/text.js";
import { gitSource, syncPending, type WriteDeps } from "./target.js";

/** How old a clone may be when it is read (Q136). */
export const MAX_CLONE_AGE_MS = 30_000;

export interface FileRead {
  readonly id: string;
  /** Without a byte-order mark. */
  readonly text: string;
  readonly checksum: string;
  readonly warnings: readonly string[];
}

export async function readDestination(deps: WriteDeps, id: string): Promise<FileRead> {
  return read(deps, findDestination(deps.config, id));
}

async function read(deps: WriteDeps, dest: Destination): Promise<FileRead> {
  const { text, warnings } = await load(deps, dest);
  return { id: dest.id, text: hideBom(text), checksum: checksum(text), warnings };
}

async function load(
  deps: WriteDeps,
  dest: Destination,
): Promise<{ text: string; warnings: string[] }> {
  const source = deps.config.sources[dest.source];
  if (!source) throw new Error(`source ${dest.source} is not configured`); // checked at load
  if (source.type === "github") {
    const r = await deps.github.read(
      gitSource(deps, dest.source, source),
      dest.file,
      MAX_CLONE_AGE_MS,
    );
    return {
      text: r.text,
      warnings: r.stale
        ? ["GitHub could not be reached: this is Sagwan's last copy, which may be out of date."]
        : [],
    };
  }
  const root = deps.sourceDir(dest.source);
  const text = await readInside(root, dest.file);
  if (text === undefined) throw deps.sync.settled(root) ? missing(dest.file) : syncPending(dest.id);
  const failed = deps.sync.mergeFailedAt(root, dest.file);
  return {
    text,
    warnings: deliveryText({
      sync: deps.sync.health(root),
      ...(failed === undefined ? {} : { mergeFailedAt: failed.toISOString() }),
    }),
  };
}

export interface MapEntry {
  readonly id: string;
  readonly outline?: Outline;
  /** Only if the user approved one. */
  readonly format?: FileFormat;
  /** Why the file could not be read; the others are still listed. */
  readonly error?: string;
  readonly warnings: readonly string[];
}

/** Every destination with its headings, parsed now; no item text (Q79). */
export async function readMap(deps: WriteDeps): Promise<MapEntry[]> {
  return Promise.all(
    deps.config.destinations.map(async (dest) => {
      try {
        const file = await read(deps, dest);
        const format = await deps.formats.get(dest.id);
        return {
          id: dest.id,
          outline: outline(parseDoc(file.text)),
          ...(format ? { format } : {}),
          warnings: file.warnings,
        };
      } catch (err) {
        return { id: dest.id, error: (err as Error).message, warnings: [] };
      }
    }),
  );
}

export async function readItems(
  deps: WriteDeps,
  id: string,
  heading?: readonly string[],
): Promise<{ items: ListedItem[]; warnings: string[] }> {
  const file = await readDestination(deps, id);
  const { items, warnings } = listItems(file.text, heading);
  const saves = await deps.log.savesTo(id);
  return {
    items: items.map((item) => {
      const receiptId = saves.get(itemKey(item.text));
      return receiptId === undefined ? item : { ...item, receiptId };
    }),
    warnings: [...file.warnings, ...warnings],
  };
}

/** `missing`: not there as it was saved; it may have been edited or deleted (Q174). */
export type LineStatus = "there" | "missing";

export interface FieldsRead {
  readonly id: string;
  /** Undefined: the file takes simple list items. */
  readonly format?: FileFormat;
  readonly examples: readonly Values[];
  /** The headings that have entries. */
  readonly headings: readonly (readonly string[])[];
  readonly warnings: readonly string[];
}

/** What an agent needs to save to a file with a format (R-FMT-02, Q170, Q171). */
export async function readFields(deps: WriteDeps, id: string): Promise<FieldsRead> {
  const { text, warnings } = await readDestination(deps, id);
  const format = await deps.formats.get(id);
  if (!format) return { id, examples: [], headings: [], warnings };
  const doc = parseDoc(text);
  return {
    id,
    format,
    examples: exampleEntries(doc, format),
    headings: groupsOf(doc, format).flatMap((h) => (h ? [h.path] : [])),
    warnings,
  };
}

export interface ReceiptStatus {
  readonly receipt: Receipt;
  /** For a save: the undo that took it back. */
  readonly undoneBy?: string;
  /** For a save that was not undone: what became of each line, in order. */
  readonly lines?: readonly LineStatus[];
  /** Why the lines could not be checked. */
  readonly unchecked?: string;
}

/** Recent receipts, newest first, with what became of each saved line (Q135). */
export async function readReceipts(
  deps: WriteDeps,
  limit: number,
): Promise<{ receipts: ReceiptStatus[]; warnings: string[] }> {
  const recent = await deps.log.recent(limit);
  const files = new Map<string, Promise<FileRead>>();
  const warnings = new Set<string>();
  const receipts: ReceiptStatus[] = [];
  for (const receipt of recent) {
    if (receipt.op === "undo" || !receipt.changed) {
      receipts.push({ receipt });
      continue;
    }
    const undo = await deps.log.findUndoOf(receipt.id);
    if (undo) {
      receipts.push({ receipt, undoneBy: undo.id });
      continue;
    }
    const { id } = receipt.target;
    try {
      const file = files.get(id) ?? readDestination(deps, id);
      files.set(id, file);
      const { text, warnings: found } = await file;
      for (const w of found) warnings.add(`${id}: ${w}`);
      const doc = parseDoc(text);
      const lines = receipt.written.map((item) =>
        locate(doc, item).length > 0 ? "there" : "missing",
      );
      receipts.push({ receipt, lines });
    } catch (err) {
      receipts.push({ receipt, unchecked: (err as Error).message });
    }
  }
  return { receipts, warnings: [...warnings] };
}
