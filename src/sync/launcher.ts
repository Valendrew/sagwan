// The `sync` service (R-DEP-02, Q99): one `ob sync --continuous` per vault in sagwan.yaml.
// A process that ends is started again after a pause, and every line it prints is prefixed with
// the vault's name.
//
// It never creates a vault's folder: `ob sync-setup` does. If a folder `ob` already knows went
// missing, an empty one in its place would look like every note had been deleted.
import { spawn, type ChildProcess } from "node:child_process";
import { stat } from "node:fs/promises";
import { createInterface } from "node:readline";

/** `ob` treats a dead process's lock on the vault as live for 5 s. */
const MIN_PAUSE_MS = 6_000;
const MAX_PAUSE_MS = 5 * 60_000;
/** A process that ran this long was working: the next pause is short again. */
const HEALTHY_MS = 60_000;
const KILL_AFTER_MS = 8_000;

export interface LauncherOptions {
  /** Each vault's folder, by source name. */
  readonly vaults: Readonly<Record<string, string>>;
  readonly write: (line: string) => void;
  /** Tests only. */
  readonly command?: string;
  readonly minPauseMs?: number;
  readonly killAfterMs?: number;
}

export class Launcher {
  readonly #opts: LauncherOptions;
  readonly #stopping = new AbortController();
  #running: Promise<unknown> = Promise.resolve();

  constructor(opts: LauncherOptions) {
    this.#opts = opts;
  }

  start(): void {
    this.#running = Promise.all(
      Object.entries(this.#opts.vaults).map(([name, folder]) => this.#keepRunning(name, folder)),
    );
  }

  /** Ends every `ob`, and resolves once they are gone. */
  async close(): Promise<void> {
    this.#stopping.abort();
    await this.#running;
  }

  async #keepRunning(name: string, folder: string): Promise<void> {
    const { signal } = this.#stopping;
    const say = (line: string): void => {
      this.#opts.write(`[${name}] ${line}`);
    };
    const min = this.#opts.minPauseMs ?? MIN_PAUSE_MS;
    let pause = min;
    while (!signal.aborted) {
      const started = Date.now();
      const isFolder = await stat(folder).then(
        (s) => s.isDirectory(),
        () => false,
      );
      // close() may have been called meanwhile. (A call, so TypeScript doesn't narrow it away.)
      if (isAborted(signal)) return;
      const ended = isFolder
        ? `ob ended (${await this.#run(folder, say)})`
        : `${folder} doesn't exist: run ob sync-setup for it first`;
      if (isAborted(signal)) return;
      if (Date.now() - started >= HEALTHY_MS) pause = min;
      say(`${ended}; trying again in ${String(Math.ceil(pause / 1000))} s`);
      await sleep(pause, signal);
      pause = Math.min(pause * 2, MAX_PAUSE_MS);
    }
  }

  /** Runs one `ob` until it ends, and returns how it ended. */
  #run(folder: string, say: (line: string) => void): Promise<string> {
    const { signal } = this.#stopping;
    return new Promise((resolve) => {
      const child: ChildProcess = spawn(
        this.#opts.command ?? "ob",
        ["sync", "--continuous", "--path", folder],
        { stdio: ["ignore", "pipe", "pipe"] },
      );
      for (const stream of [child.stdout, child.stderr])
        if (stream) createInterface({ input: stream }).on("line", say);

      let killTimer: NodeJS.Timeout | undefined;
      const stop = (): void => {
        child.kill("SIGTERM");
        killTimer = setTimeout(
          () => child.kill("SIGKILL"),
          this.#opts.killAfterMs ?? KILL_AFTER_MS,
        );
      };
      const done = (how: string): void => {
        clearTimeout(killTimer);
        signal.removeEventListener("abort", stop);
        resolve(how);
      };
      signal.addEventListener("abort", stop, { once: true });
      child.once("error", (err) => {
        done(err.message);
      });
      child.once("close", (code, sig) => {
        done(sig ?? `exit code ${String(code)}`);
      });
    });
  }
}

function isAborted(signal: AbortSignal): boolean {
  return signal.aborted;
}

function sleep(ms: number, signal: AbortSignal): Promise<void> {
  return new Promise((resolve) => {
    const done = (): void => {
      clearTimeout(timer);
      signal.removeEventListener("abort", done);
      resolve();
    };
    const timer = setTimeout(done, ms);
    signal.addEventListener("abort", done, { once: true });
  });
}
