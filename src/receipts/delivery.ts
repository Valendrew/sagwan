// What a reply adds to the logged receipt (R-RCP-05, Q132–Q135): whether the change is known to
// have reached the service, and how sync is doing now. Never logged: the receipt says what
// happened, this says how things stand when the reply is made.
import type { SyncHealth, SyncView } from "../sync/monitor.js";
import type { Receipt } from "./receipt.js";

export interface Delivery {
  /**
   * `confirmed`: the service accepted this exact change (a pushed commit). `unverified`: it is
   * on this PC, and Obsidian Sync does the rest. Absent when nothing changed.
   */
  readonly delivery?: "confirmed" | "unverified";
  /** Vaults only. */
  readonly sync?: SyncHealth;
  /** Vaults only: when Obsidian Sync last reported a failed merge in this file (ISO 8601). */
  readonly mergeFailedAt?: string;
}

/** `root` is the folder of the receipt's source. */
export function deliveryOf(
  r: Receipt,
  sync: Pick<SyncView, "health" | "mergeFailedAt">,
  root: string,
): Delivery {
  if (r.target.type === "github") return r.changed ? { delivery: "confirmed" } : {};
  const failed = sync.mergeFailedAt(root, r.target.file);
  return {
    ...(r.changed ? { delivery: "unverified" as const } : {}),
    sync: sync.health(root),
    ...(failed === undefined ? {} : { mergeFailedAt: failed.toISOString() }),
  };
}

/** The lines a reply's text gains. */
export function deliveryText(d: Delivery): string[] {
  const parts: string[] = [];
  if (d.delivery === "unverified")
    parts.push("The change is on this PC; its upload to Obsidian Sync is not confirmed.");
  if (d.sync && d.sync.state !== "ok") {
    const how =
      d.sync.state === "starting"
        ? "the first sync hasn't finished"
        : d.sync.forMs === undefined
          ? "no sync activity found"
          : `no sync progress for ${duration(d.sync.forMs)}`;
    parts.push(`Warning: ${how}. Uploads may be delayed, and this PC's copy may be out of date.`);
  }
  if (d.mergeFailedAt !== undefined)
    parts.push(
      `Warning: Obsidian Sync failed to merge this file at ${d.mergeFailedAt}; a change made on another device may be missing. Check the note's version history in Obsidian.`,
    );
  return parts;
}

function duration(ms: number): string {
  const min = Math.floor(ms / 60_000);
  if (min < 120) return `${String(min)} min`;
  const hours = Math.floor(min / 60);
  return hours < 48 ? `${String(hours)} h` : `${String(Math.floor(hours / 24))} days`;
}
