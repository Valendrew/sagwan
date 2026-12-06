// Watches `ob`'s sync.log files and answers questions about each vault (R-RCP-05, R-WRT-09,
// Q93–Q95, Q132–Q135): has it finished its first sync, is sync working, is `ob` replacing this
// note right now. It never waits for sync, and never opens `ob`'s config.json, which holds
// the encryption key: a vault's log is found by the folder the log itself names.
//
// Ages compare the log's timestamps with this PC's clock, so time spent asleep counts.
import { watch, type FSWatcher } from "node:fs";
import { mkdir, open, readdir } from "node:fs/promises";
import path from "node:path";
import { StringDecoder } from "node:string_decoder";
import { isErrno } from "../config/paths.js";
import type { Logger } from "../log.js";
import { SyncLog } from "./log.js";

/** Three missed heartbeats (Q134). */
export const STALLED_AFTER_MS = 90_000;
const CHUNK = 64 * 1024;

export type SyncHealth =
  /** The first sync since Sagwan started hasn't finished. */
  | { readonly state: "starting" }
  | { readonly state: "ok" }
  /** No progress for `forMs`; undefined when there is no log to tell. */
  | { readonly state: "stalled"; readonly forMs?: number };

/** What the rest of Sagwan asks about the vault in folder `root`. */
export interface SyncView {
  health(root: string): SyncHealth;
  /** The vault has been fully synced, recently: a file missing now is really missing (Q95). */
  settled(root: string): boolean;
  /** True if `ob` is downloading or merging this note now; reads the log's latest lines. */
  replacing(root: string, file: string): Promise<boolean>;
  /** When `ob` last failed to merge this note, in its current run. */
  mergeFailedAt(root: string, file: string): Date | undefined;
  /** Calls `fn` when a vault becomes settled or stops being so. */
  onChange(fn: () => void): void;
}

export interface SyncMonitorOptions {
  /** `$SAGWAN_DATA_DIR/obsidian-headless/sync`: one folder per vault (Q98, Q99). */
  readonly dir: string;
  readonly logger: Logger;
  readonly now?: () => number;
}

interface Tail {
  log: SyncLog;
  inode: number;
  offset: number;
  decoder: StringDecoder;
  /** The start of a line whose end isn't written yet. */
  rest: string;
}

export class SyncMonitor implements SyncView {
  readonly #opts: SyncMonitorOptions;
  readonly #tails = new Map<string, Tail>();
  /** Vaults whose first sync has been seen since Sagwan started: this never goes back. */
  readonly #ready = new Set<string>();
  readonly #listeners: (() => void)[] = [];
  #watcher: FSWatcher | undefined;
  #reading: Promise<void> | undefined;
  #again: Promise<void> | undefined;
  #signature = "";

  constructor(opts: SyncMonitorOptions) {
    this.#opts = opts;
  }

  async start(): Promise<void> {
    await mkdir(this.#opts.dir, { recursive: true, mode: 0o700 });
    // Watch first, then read, so nothing written in between is missed.
    this.#watcher = watch(this.#opts.dir, { recursive: true }, (_event, name) => {
      if (name === null || path.basename(name) === "sync.log") void this.refresh();
    });
    this.#watcher.on("error", (err) => {
      this.#opts.logger.error("sync log watcher failed", { error: err });
    });
    await this.refresh();
  }

  close(): void {
    this.#watcher?.close();
  }

  onChange(fn: () => void): void {
    this.#listeners.push(fn);
  }

  /** Reads what the logs gained. What is written before the call has been read when it ends. */
  refresh(): Promise<void> {
    if (!this.#reading) {
      this.#reading = this.#readAll().finally(() => (this.#reading = undefined));
      return this.#reading;
    }
    // A read under way may already be past the end of a file: run once more after it.
    this.#again ??= this.#reading.then(() => {
      this.#again = undefined;
      return this.refresh();
    });
    return this.#again;
  }

  health(root: string): SyncHealth {
    if (!this.#isReady(root)) return { state: "starting" };
    const log = this.#find(root);
    if (log?.lastProgress === undefined) return { state: "stalled" };
    const age = this.#age(log.lastProgress);
    return age <= STALLED_AFTER_MS ? { state: "ok" } : { state: "stalled", forMs: age };
  }

  settled(root: string): boolean {
    const log = this.#find(root);
    return log !== undefined && this.#isSettled(log);
  }

  async replacing(root: string, file: string): Promise<boolean> {
    await this.refresh();
    return this.#find(root)?.replacing === file;
  }

  mergeFailedAt(root: string, file: string): Date | undefined {
    const at = this.#find(root)?.mergeFailed.get(file);
    return at === undefined ? undefined : new Date(at);
  }

  #isReady(root: string): boolean {
    const key = path.resolve(root);
    const log = this.#find(root);
    // `lastSynced` is from the current run, so an old run's last words don't count.
    if (log?.lastSynced !== undefined && this.#age(log.lastSynced) <= STALLED_AFTER_MS)
      this.#ready.add(key);
    return this.#ready.has(key);
  }

  #isSettled(log: SyncLog): boolean {
    return (
      log.idle && log.lastSynced !== undefined && this.#age(log.lastSynced) <= STALLED_AFTER_MS
    );
  }

  #age(at: number): number {
    return Math.max(0, (this.#opts.now ?? Date.now)() - at);
  }

  /** The log of the vault in `root`; the latest one, if a vault was set up there twice. */
  #find(root: string): SyncLog | undefined {
    const key = path.resolve(root);
    let found: SyncLog | undefined;
    for (const { log } of this.#tails.values()) {
      if (log.location === undefined || path.resolve(log.location) !== key) continue;
      if (!found || (log.lastLine ?? 0) > (found.lastLine ?? 0)) found = log;
    }
    return found;
  }

  async #readAll(): Promise<void> {
    try {
      const entries = await readdir(this.#opts.dir, { withFileTypes: true });
      const seen = new Set(entries.filter((e) => e.isDirectory()).map((e) => e.name));
      for (const id of this.#tails.keys()) if (!seen.has(id)) this.#tails.delete(id);
      for (const id of seen) await this.#read(id);
    } catch (err) {
      this.#opts.logger.error("cannot read the sync logs", { error: err });
    }
    const signature = [...this.#tails]
      .map(([id, { log }]) => `${id} ${log.location ?? ""} ${String(this.#isSettled(log))}`)
      .join("\n");
    if (signature === this.#signature) return;
    this.#signature = signature;
    for (const fn of this.#listeners) fn();
  }

  async #read(id: string): Promise<void> {
    let handle;
    try {
      handle = await open(path.join(this.#opts.dir, id, "sync.log"));
    } catch (err) {
      if (!isErrno(err, "ENOENT")) throw err;
      this.#tails.delete(id);
      return;
    }
    try {
      const { ino, size } = await handle.stat();
      let tail = this.#tails.get(id);
      if (tail?.inode !== ino || size < tail.offset) {
        // New to Sagwan, replaced or cut: read it from the start.
        tail = {
          log: new SyncLog(),
          inode: ino,
          offset: 0,
          decoder: new StringDecoder("utf8"),
          rest: "",
        };
        this.#tails.set(id, tail);
      }
      const buffer = Buffer.alloc(CHUNK);
      for (;;) {
        const { bytesRead } = await handle.read(buffer, 0, CHUNK, tail.offset);
        if (bytesRead === 0) break;
        tail.offset += bytesRead;
        const lines = (tail.rest + tail.decoder.write(buffer.subarray(0, bytesRead))).split("\n");
        tail.rest = lines.pop() ?? "";
        for (const line of lines) tail.log.line(line);
      }
    } finally {
      await handle.close();
    }
  }
}
