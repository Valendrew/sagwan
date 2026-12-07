// Writing to a destination, shared by `save` and `undo`: which writer, and the lock that
// keeps the two apart.
//
// The writers' own locks cover the file change only. `TargetLocks` is held until the receipt
// is logged as well (Q128), so a call that finds another save's line also finds its receipt,
// and two undos of one receipt can't both run. One instance per process, like the writers.
import { findDestination } from "../config/destinations.js";
import type { Config, Destination, SourceConfig } from "../config/schema.js";
import type { FormatStore } from "../formats/store.js";
import { githubCommitUrl, cleanReport, type Provenance } from "../receipts/receipt.js";
import type { ReceiptLog } from "../receipts/log.js";
import {
  githubUrl,
  type CommitInfo,
  type GitHubWriter,
  type GitSource,
  type GitWriteOutcome,
} from "../writers/github.js";
import type { SyncView } from "../sync/monitor.js";
import { KeyedLock } from "../writers/lock.js";
import { WriteError } from "../writers/text.js";
import type { Transformed } from "../writers/types.js";
import type { VaultWriter } from "../writers/vault.js";
import type { IdFactory } from "./ids.js";

export interface WriteDeps {
  readonly config: Config;
  /** Where source `<name>` lives: `$SAGWAN_DATA_DIR/sources/<name>` (Q98). */
  readonly sourceDir: (name: string) => string;
  readonly vault: VaultWriter;
  readonly github: GitHubWriter;
  readonly log: ReceiptLog;
  readonly locks: TargetLocks;
  /** The formats the user approved (R-FMT-01). */
  readonly formats: Pick<FormatStore, "get">;
  readonly sync: Pick<SyncView, "settled" | "health" | "mergeFailedAt">;
  readonly newId?: IdFactory;
  readonly now?: () => Date;
  /** Tests only: the remote to use instead of `githubUrl(owner, repo)`. */
  readonly remoteUrl?: (owner: string, repo: string) => string;
}

export class TargetLocks extends KeyedLock {}

export interface TargetOutcome<T> extends GitWriteOutcome<T> {
  readonly commitUrl?: string;
}

export interface Target {
  readonly dest: Destination;
  readonly type: SourceConfig["type"];
  /** Runs `transform` on the file through its writer. Timings include the target lock. */
  update<T>(
    transform: (text: string) => Transformed<T>,
    commit: (result: T) => CommitInfo,
  ): Promise<TargetOutcome<T>>;
}

/** Runs `fn` with the destination `<source>:<file>` locked: per file, or per repository. */
export async function withTarget<R>(
  deps: WriteDeps,
  id: string,
  fn: (target: Target) => Promise<R>,
): Promise<R> {
  const dest = findDestination(deps.config, id);
  const source = deps.config.sources[dest.source];
  if (!source) throw new Error(`source ${dest.source} is not configured`); // checked at load
  const key = source.type === "github" ? `github ${dest.source}` : `vault ${dest.id}`;
  const asked = performance.now();
  const { value } = await deps.locks.run(key, () => {
    const waited = performance.now() - asked;
    return fn({
      dest,
      type: source.type,
      update: async (transform, commit) => {
        const dir = deps.sourceDir(dest.source);
        let outcome;
        if (source.type === "obsidian") {
          try {
            outcome = await deps.vault.update(dir, dest.file, transform);
          } catch (err) {
            // It may be on its way (Q95). Settled and still missing, it blocks Sagwan (Q87).
            if (err instanceof WriteError && err.code === "FILE_MISSING" && !deps.sync.settled(dir))
              throw syncPending(dest.id);
            throw err;
          }
        } else {
          const git = gitSource(deps, dest.source, source);
          const done = await deps.github.update(git, dest.file, transform, commit);
          outcome =
            done.commit === undefined
              ? done
              : { ...done, commitUrl: githubCommitUrl(source.owner, source.repo, done.commit) };
        }
        return {
          ...outcome,
          lockWaitMs: outcome.lockWaitMs + waited,
          durationMs: outcome.durationMs + waited,
        };
      },
    });
  });
  return value;
}

/** The clone of a GitHub source. */
export function gitSource(
  deps: Pick<WriteDeps, "sourceDir" | "remoteUrl">,
  name: string,
  source: Extract<SourceConfig, { type: "github" }>,
): GitSource {
  return {
    name,
    dir: deps.sourceDir(name),
    url: (deps.remoteUrl ?? githubUrl)(source.owner, source.repo),
    branch: source.branch,
  };
}

export function syncPending(id: string): WriteError {
  return new WriteError(
    "SYNC_PENDING",
    `${id} is not on this PC, and Obsidian Sync hasn't finished; try again later`,
  );
}

/** The provenance as stored: self-reports cleaned, empty ones left out (Q126). */
export function cleanProvenance(p: Provenance): Provenance {
  const agent = cleanReport(p.agent);
  const conversation = cleanReport(p.conversation);
  return {
    auth: p.auth,
    ...(p.tokenId === undefined ? {} : { tokenId: p.tokenId }),
    ...(p.oauthClient === undefined ? {} : { oauthClient: p.oauthClient }),
    ...(agent === undefined ? {} : { agent }),
    ...(conversation === undefined ? {} : { conversation }),
    ...(p.ip === undefined ? {} : { ip: p.ip }),
  };
}
