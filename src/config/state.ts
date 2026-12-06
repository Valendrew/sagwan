// The live configuration and whether Sagwan may serve calls (R-CFG-07, Q87, Q93).
//
// Sagwan never creates a configured file. If one is missing (or unusable, e.g. a symlink),
// Sagwan is "blocked": every call fails with the reason, until the user creates the file or
// removes it from sagwan.yaml. Both are watched, so Sagwan unblocks without a restart.
//
// Until every vault has finished its first sync, Sagwan is "starting" (Q93, Q94, Q100). After
// that, a file missing from a vault that is syncing or stalled may still arrive, so it doesn't
// block: a write to it fails with SYNC_PENDING instead (Q95).
import { watch, type FSWatcher } from "node:fs";
import { mkdir } from "node:fs/promises";
import path from "node:path";
import type { Logger } from "../log.js";
import { checkEnvForConfig, type Env } from "./env.js";
import { ConfigError, loadConfig } from "./load.js";
import { PathError, resolveInside } from "./paths.js";
import type { SyncView } from "../sync/monitor.js";
import type { Config } from "./schema.js";

export type Status =
  | { readonly state: "ready" }
  | { readonly state: "starting" | "blocked"; readonly reasons: readonly string[] };

/** The folder holding every source: vaults (kept by `ob`) and clones (kept by git) (Q98). */
export function sourcesDir(env: Env): string {
  return path.join(env.SAGWAN_DATA_DIR, "sources");
}

/** Where a source lives on disk: `$SAGWAN_DATA_DIR/sources/<name>`, whatever its type. */
export function sourceDir(env: Env, name: string): string {
  return path.join(sourcesDir(env), name);
}

/**
 * The folders the missing-file check looks in. A source without one is skipped:
 * GitHub clones only exist once ticket 2.5 creates them.
 */
export function sourceRoots(config: Config, env: Env): Record<string, string | undefined> {
  return Object.fromEntries(
    Object.entries(config.sources).map(([name, s]) => [
      name,
      s.type === "obsidian" ? sourceDir(env, name) : undefined,
    ]),
  );
}

/** One reason per configured file that is missing or unusable. Empty means all good. */
export async function checkFiles(
  config: Config,
  roots: Readonly<Record<string, string | undefined>>,
): Promise<string[]> {
  const reasons: string[] = [];
  for (const d of config.destinations) {
    const root = roots[d.source];
    if (!root) continue;
    try {
      const resolved = await resolveInside(root, d.file);
      if (!resolved.exists)
        reasons.push(`${d.id} is missing; create it, or remove it from sagwan.yaml`);
    } catch (err) {
      if (err instanceof PathError) reasons.push(`${d.id}: ${err.message}`);
      else reasons.push(`${d.id}: cannot be checked (${(err as Error).message})`);
    }
  }
  return reasons;
}

export interface ConfigStateOptions {
  readonly configPath: string;
  readonly env: Env;
  readonly logger: Logger;
  /** The vaults' sync state: a started `SyncMonitor`. */
  readonly sync: Pick<SyncView, "health" | "settled" | "onChange">;
  /** Wait after a change before re-checking, so a burst of events gives one check. */
  readonly debounceMs?: number;
}

export class ConfigState {
  #config: Config | undefined;
  #status: Status = { state: "blocked", reasons: ["not started"] };
  #watchers: FSWatcher[] = [];
  #closed = false;
  #timer: NodeJS.Timeout | undefined;
  #checking: Promise<void> = Promise.resolve();
  readonly #opts: ConfigStateOptions;

  constructor(opts: ConfigStateOptions) {
    this.#opts = opts;
  }

  get status(): Status {
    return this.#status;
  }

  /** The last valid configuration; undefined only before `start` succeeds. */
  get config(): Config | undefined {
    return this.#config;
  }

  /**
   * Loads and checks the configuration. An invalid sagwan.yaml or environment at startup
   * throws (Sagwan refuses to start); missing files only block.
   */
  async start(): Promise<void> {
    const { config, warnings } = await loadConfig(this.#opts.configPath);
    checkEnvForConfig(this.#opts.env, config);
    for (const w of warnings) this.#opts.logger.warn(w);
    this.#config = config;
    await this.#checkFiles();
    // sources/ is Sagwan's own folder, so creating it is fine; the sources inside are not.
    await mkdir(sourcesDir(this.#opts.env), { recursive: true });
    this.#watch();
  }

  /** Reloads sagwan.yaml and re-checks the files. A config broken while running blocks. */
  recheck(): Promise<void> {
    this.#checking = this.#checking.then(() => this.#recheck());
    return this.#checking;
  }

  close(): void {
    this.#closed = true;
    clearTimeout(this.#timer);
    for (const w of this.#watchers) w.close();
    this.#watchers = [];
  }

  async #recheck(): Promise<void> {
    try {
      const { config, warnings } = await loadConfig(this.#opts.configPath);
      checkEnvForConfig(this.#opts.env, config);
      for (const w of warnings) this.#opts.logger.warn(w);
      this.#config = config;
    } catch (err) {
      const reasons =
        err instanceof ConfigError ? err.problems.map((p) => `sagwan.yaml: ${p}`) : [String(err)];
      this.#setStatus({ state: "blocked", reasons });
      return;
    }
    await this.#checkFiles();
  }

  async #checkFiles(): Promise<void> {
    if (!this.#config) return;
    const { env, sync } = this.#opts;
    const roots = sourceRoots(this.#config, env);
    const starting: string[] = [];
    const unsettled: string[] = [];
    for (const [name, root] of Object.entries(roots)) {
      if (root === undefined) continue;
      if (sync.health(root).state === "starting") starting.push(`${name}: vault still syncing`);
      else if (!sync.settled(root)) unsettled.push(`${name}:`);
    }
    if (starting.length > 0) {
      this.#setStatus({ state: "starting", reasons: starting });
      return;
    }
    // While a vault syncs, a missing file may still arrive: it starts no block, but a block
    // already there stays, or Sagwan would unblock for a moment at every sync.
    const before = this.#status.state === "blocked" ? this.#status.reasons : [];
    const reasons = (await checkFiles(this.#config, roots)).filter(
      (r) => before.includes(r) || !unsettled.some((name) => r.startsWith(name)),
    );
    this.#setStatus(reasons.length > 0 ? { state: "blocked", reasons } : { state: "ready" });
  }

  #setStatus(next: Status): void {
    const before = JSON.stringify(this.#status);
    this.#status = next;
    if (JSON.stringify(next) === before) return;
    if (next.state === "ready") this.#opts.logger.info("ready");
    else this.#opts.logger.warn(next.state, { reasons: next.reasons });
  }

  #watch(): void {
    const schedule = (): void => {
      clearTimeout(this.#timer);
      if (this.#closed) return;
      this.#timer = setTimeout(() => void this.recheck(), this.#opts.debounceMs ?? 200);
    };
    this.#opts.sync.onChange(schedule);
    // Watch the folder holding sagwan.yaml: editors often replace the file, which would end
    // a watch on the file itself.
    const configDir = path.dirname(this.#opts.configPath);
    const configName = path.basename(this.#opts.configPath);
    this.#watchers.push(
      watch(configDir, (_event, name) => {
        if (name === configName) schedule();
      }),
    );
    // One recursive watch covers every source; changes inside a clone's .git are noise.
    this.#watchers.push(
      watch(sourcesDir(this.#opts.env), { recursive: true }, (_event, name) => {
        if (!name?.split(path.sep).includes(".git")) schedule();
      }),
    );
    for (const w of this.#watchers) {
      w.on("error", (err) => {
        this.#opts.logger.error("file watcher failed", { error: err });
      });
    }
  }
}
