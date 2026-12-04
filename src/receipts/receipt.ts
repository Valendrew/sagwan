// Receipts (R-RCP-01, R-RCP-03, R-RCP-06, R-PRV-01, R-PRV-02, Q12, Q51, Q96, Q125–Q127).
//
// Every write returns one, and the same object goes to the JSONL log (Q127). It says what
// changed and where, holds the changed region for undo (Q125), the provenance facts of the
// call (Q126), the timings (Q96), and `principal`/`space`, fixed for now (Q51).
import { createHash } from "node:crypto";
import type { AppendResult, Format } from "../markdown/index.js";
import { checksum, showPath } from "../markdown/index.js";
import type { WriteOutcome } from "../writers/index.js";
import { changedRegion, type Region } from "./region.js";

export const PRINCIPAL = "owner";
export const SPACE = "personal";
const SELF_REPORT_MAX = 200;

export interface Provenance {
  /** `bearer` in release 1's first steps; `oauth` from step 3. */
  readonly auth: "bearer" | "oauth";
  /** `tokenIdOf(token)`: tells tokens apart, never reveals one. */
  readonly tokenId?: string;
  /** The name the MCP client gives (or the OAuth client, step 3). */
  readonly client?: string;
  /** The agent's own report about itself: unverified. */
  readonly agent?: string;
  readonly conversation?: string;
  /** The address the request came from, as Sagwan sees it (may be a proxy). */
  readonly ip?: string;
}

/** Sync health; `ok`, `pending` and `stalled` come with ticket 2.8 (R-RCP-05). */
export interface SyncState {
  readonly state: "not_checked";
}

export interface Receipt {
  readonly id: string;
  /** When the write finished, ISO 8601 UTC. */
  readonly time: string;
  readonly op: "save";
  readonly principal: string;
  readonly space: string;
  readonly target: {
    /** `<source>:<file>`, as tools name it. */
    readonly id: string;
    readonly type: "obsidian" | "github";
    readonly source: string;
    readonly file: string;
    readonly heading: readonly string[];
    /** GitHub only: the pushed commit and its page. */
    readonly commit?: string;
    readonly commitUrl?: string;
  };
  /** False when every item was a duplicate: nothing was written. */
  readonly changed: boolean;
  readonly written: readonly { text: string; format: Format; line: number }[];
  readonly skipped: AppendResult["skipped"];
  readonly createdHeadings: readonly (readonly string[])[];
  readonly warnings: readonly string[];
  /** The region for undo; absent when nothing changed (Q125). */
  readonly change?: Region & { readonly checksumBefore: string; readonly checksumAfter: string };
  readonly sync: SyncState;
  readonly attempts: number;
  readonly lockWaitMs: number;
  readonly durationMs: number;
  readonly provenance: Provenance;
}

export interface SaveReceiptInput {
  readonly id: string;
  readonly now: Date;
  readonly source: string;
  readonly sourceType: "obsidian" | "github";
  readonly file: string;
  readonly append: AppendResult;
  readonly outcome: WriteOutcome<unknown> & { readonly commit?: string };
  readonly commitUrl?: string;
  readonly provenance: Provenance;
}

export function buildSaveReceipt(input: SaveReceiptInput): Receipt {
  const { append, outcome } = input;
  const region = changedRegion(outcome.before, outcome.after);
  return {
    id: input.id,
    time: input.now.toISOString(),
    op: "save",
    principal: PRINCIPAL,
    space: SPACE,
    target: {
      id: `${input.source}:${input.file}`,
      type: input.sourceType,
      source: input.source,
      file: input.file,
      heading: append.heading,
      ...(outcome.commit === undefined ? {} : { commit: outcome.commit }),
      ...(input.commitUrl === undefined ? {} : { commitUrl: input.commitUrl }),
    },
    changed: outcome.changed,
    written: outcome.changed ? append.items : [],
    skipped: append.skipped,
    createdHeadings: outcome.changed ? append.created : [],
    warnings: append.warnings,
    ...(outcome.changed
      ? {
          change: {
            ...region,
            checksumBefore: checksum(outcome.before),
            checksumAfter: checksum(outcome.after),
          },
        }
      : {}),
    sync: { state: "not_checked" },
    attempts: outcome.attempts,
    lockWaitMs: round(outcome.lockWaitMs),
    durationMs: round(outcome.durationMs),
    provenance: input.provenance,
  };
}

/** The short text the model reads next to the structured receipt (Q127). */
export function receiptText(r: Receipt): string {
  const where = r.target.heading.length
    ? `${r.target.id} › ${showPath(r.target.heading)}`
    : `${r.target.id} (end of file)`;
  const parts: string[] = [];
  const n = r.written.length;
  if (r.changed) parts.push(`Saved ${plural(n, "item")} to ${where} (receipt ${r.id}).`);
  else parts.push(`Nothing saved to ${where}: every item is already there.`);
  for (const h of r.createdHeadings) parts.push(`Created heading ${showPath(h)}.`);
  const fromFile = r.skipped.filter((s) => s.reason === "file");
  const fromCall = r.skipped.filter((s) => s.reason === "call");
  if (fromFile.length) {
    const list = fromFile.map((s) => {
      const at = s.heading?.length ? ` under ${showPath(s.heading)}` : "";
      return `"${s.text}" (line ${String(s.line)}${at})`;
    });
    parts.push(
      `Skipped ${plural(fromFile.length, "duplicate")} already in the file: ${list.join(", ")}.`,
    );
  }
  if (fromCall.length) {
    const list = fromCall.map((s) => `"${s.text}"`).join(", ");
    parts.push(`Skipped ${plural(fromCall.length, "repeat")} within this call: ${list}.`);
  }
  for (const w of r.warnings) parts.push(`Warning: ${w}`);
  if (r.target.commitUrl) parts.push(`Commit: ${r.target.commitUrl}`);
  if (r.target.type === "obsidian" && r.changed) parts.push(`Sync: ${syncText(r.sync)}.`);
  return parts.join("\n");
}

const SYNC_TEXT: Record<SyncState["state"], string> = { not_checked: "not checked yet" };

function syncText(s: SyncState): string {
  return SYNC_TEXT[s.state];
}

/** The first 12 hex characters of the token's SHA-256 (Q126). */
export function tokenIdOf(token: string): string {
  return createHash("sha256").update(token, "utf8").digest("hex").slice(0, 12);
}

/**
 * The agent's own report (`agent`, `conversation`, the client name): kept as given but
 * single-line, without control or bidi characters, at most 200 characters (Q126).
 * Undefined when nothing is left.
 */
export function cleanReport(value: string | undefined): string | undefined {
  if (value === undefined) return undefined;
  const cleaned = Array.from(value.replace(/[\p{Cc}\p{Cf}\p{Zl}\p{Zp}\s]+/gu, " ").trim())
    .slice(0, SELF_REPORT_MAX)
    .join("")
    .trim();
  return cleaned === "" ? undefined : cleaned;
}

export function githubCommitUrl(owner: string, repo: string, sha: string): string {
  return `https://github.com/${owner}/${repo}/commit/${sha}`;
}

function plural(n: number, word: string): string {
  return `${String(n)} ${word}${n === 1 ? "" : "s"}`;
}

function round(ms: number): number {
  return Math.round(ms * 10) / 10;
}
