// The GitHub writer (R-GH-01, R-GH-02, R-GH-03, R-GH-05, Q61, Q82, Q120–Q123): one local
// clone per repository, used for reading and writing.
//
// `prepare` (startup, Q123) clones a missing repository (single branch, core.symlinks=false)
// or checks an existing clone's remote, then fetches, resets it to `origin/<branch>` and
// cleans it, so a crash mid-write leaves nothing behind.
//
// `update` takes the repository's lock (R-GH-02) and, per attempt:
// 1. refuses a path git records as a link (mode 120000) anywhere along it (Q82);
// 2. reads the file, builds the new text, writes it, commits as Sagwan with a
//    `Sagwan-Receipt` trailer (Q121) and pushes;
// 3. on a rejected push, fetches, resets to `origin/<branch>` and starts again on the
//    fresh text (Q122). After 3 attempts: CONFLICT, the clone reset to `origin/<branch>`.
//
// A push that lands proves the clone was current. A result that never reaches the push (no
// change, or a refusal such as a missing heading) proves nothing, so before it is returned
// the clone is refreshed once and, if the branch had moved, the attempt runs again.
//
// Git runs isolated from the host's git config, never prompts, never runs hooks, and gets
// the token only through a credential helper reading the environment (Q120). It gives up on a
// connection that goes silent: it would otherwise wait for ever, holding the repository's lock.
import { spawn } from "node:child_process";
import { constants } from "node:fs";
import { mkdir, readdir, realpath } from "node:fs/promises";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { isErrno, openNoFollow, PathError, readInside, resolveInside } from "../config/paths.js";
import { KeyedLock } from "./lock.js";
import { applyTransform, decode, missing, WriteError } from "./text.js";
import type { Transformed, WriteOutcome } from "./types.js";

export interface GitSource {
  /** The source's name in sagwan.yaml; also the lock key. */
  readonly name: string;
  /** Where the clone lives: `$SAGWAN_DATA_DIR/sources/<name>` (Q98). */
  readonly dir: string;
  /** The remote, without credentials: `githubUrl(owner, repo)`, or a local path in tests. */
  readonly url: string;
  readonly branch: string;
}

export interface GitHubWriterOptions {
  /** `SAGWAN_GITHUB_TOKEN`; omitted for remotes that need none (tests). */
  readonly token?: string;
  /** Attempts before CONFLICT (Q122). */
  readonly attempts?: number;
  /** Tests only: instead of `SILENT_SECONDS`. */
  readonly silentSeconds?: number;
  /** Tests only: runs after the commit, before the push. */
  readonly beforePush?: (source: GitSource) => Promise<void>;
}

export interface CommitInfo {
  /** The subject line, e.g. from `saveSubject`. */
  readonly subject: string;
  /** Becomes the `Sagwan-Receipt` trailer (Q121). */
  readonly receiptId: string;
}

export interface GitWriteOutcome<T> extends WriteOutcome<T> {
  /** The pushed commit; undefined when nothing changed. */
  readonly commit?: string;
}

export const AUTHOR = { name: "Sagwan", email: "sagwan@noreply.invalid" } as const;
const DEFAULT_ATTEMPTS = 3;
/** How long GitHub may send and take nothing at all before git gives up. */
const SILENT_SECONDS = 30;

// Runs as `sh -c '<helper> get'`; the token comes from the environment, never from config.
const CREDENTIAL_HELPER =
  '!f() { test "$1" = get || exit 0; echo username=x-access-token; ' +
  "printf 'password=%s\\n' \"$SAGWAN_GITHUB_TOKEN\"; }; f";

export function githubUrl(owner: string, repo: string): string {
  return `https://github.com/${owner}/${repo}.git`;
}

/** `sagwan: save 2 items to Projects/Tasks.md (Work › CI)` (Q121). */
export function saveSubject(file: string, count: number, heading: readonly string[]): string {
  const items = count === 1 ? "1 item" : `${String(count)} items`;
  const under = heading.length > 0 ? ` (${heading.join(" › ")})` : "";
  return `sagwan: save ${items} to ${file}${under}`;
}

/** `sagwan: undo 2 items in Projects/Tasks.md`. */
export function undoSubject(file: string, count: number): string {
  return `sagwan: undo ${count === 1 ? "1 item" : `${String(count)} items`} in ${file}`;
}

export class GitHubWriter {
  readonly #locks = new KeyedLock();
  /** Per source: which clone has been prepared, and when it last matched GitHub. */
  readonly #prepared = new Map<string, string>();
  readonly #fresh = new Map<string, number>();
  readonly #token: string | undefined;
  readonly #attempts: number;
  readonly #beforePush: ((source: GitSource) => Promise<void>) | undefined;
  readonly #env: NodeJS.ProcessEnv;

  constructor(options: GitHubWriterOptions = {}) {
    this.#token = options.token;
    this.#attempts = options.attempts ?? DEFAULT_ATTEMPTS;
    this.#beforePush = options.beforePush;
    this.#env = gitEnv(options.token, options.silentSeconds);
  }

  /** Clones the repository, or checks and resets an existing clone (Q123). */
  async prepare(source: GitSource): Promise<void> {
    await this.#locks.run(source.name, () => this.#prepare(source));
  }

  /** Once per process for each clone; again only if it failed or sagwan.yaml changed it. */
  async #ensurePrepared(source: GitSource): Promise<void> {
    if (this.#prepared.get(source.name) !== cloneKey(source)) await this.#prepare(source);
  }

  async #prepare(source: GitSource): Promise<void> {
    await this.#makeClone(source);
    this.#prepared.set(source.name, cloneKey(source));
    this.#fresh.set(source.name, Date.now());
  }

  async #makeClone(source: GitSource): Promise<void> {
    if (await isClone(source.dir)) {
      await this.#checkClone(source);
      await this.#fetch(source);
      await this.#checkout(source);
      return;
    }
    await mkdir(path.dirname(source.dir), { recursive: true });
    // git clones into a missing or empty folder and refuses anything else.
    await this.#git(path.dirname(source.dir), [
      "clone",
      "-q",
      "--branch",
      source.branch,
      "--single-branch",
      "--no-tags",
      "-c",
      "core.symlinks=false",
      "-c",
      "core.autocrlf=false",
      source.url,
      source.dir,
    ]);
  }

  /** That the folder is this source's clone. Needs no network. */
  async #checkClone(source: GitSource): Promise<void> {
    // The folder itself must be the clone's top level, not a folder inside another repo.
    const top = (await this.#git(source.dir, ["rev-parse", "--show-toplevel"])).trim();
    if (top !== (await realpath(source.dir)))
      throw new WriteError("SOURCE_MISMATCH", `${source.dir} is not the top of a git clone`);
    const url = (await this.#git(source.dir, ["config", "--get", "remote.origin.url"])).trim();
    if (url !== source.url)
      throw new WriteError(
        "SOURCE_MISMATCH",
        `${source.name}: the clone at ${source.dir} points to ${url}, not ${source.url}; move it away or fix sagwan.yaml`,
      );
    await this.#git(source.dir, ["config", "core.symlinks", "false"]);
  }

  /** Puts the clone's files at what was last fetched. */
  async #checkout(source: GitSource): Promise<void> {
    await this.#git(source.dir, ["checkout", "-q", "-f", "-B", source.branch, remote(source)]);
    await this.#git(source.dir, ["clean", "-q", "-ffdx"]);
  }

  /** Prepares a clone to be read: true if only an old copy could be had (Q136). */
  async #prepareToRead(source: GitSource): Promise<boolean> {
    try {
      await this.#ensurePrepared(source);
      return false;
    } catch (err) {
      const unreachable = err instanceof WriteError && err.code === "GIT_FAILED";
      if (!unreachable || !(await isClone(source.dir))) throw err;
      try {
        await this.#checkClone(source);
        await this.#checkout(source);
      } catch {
        throw err; // no usable copy either: the first error says why
      }
      return true;
    }
  }

  /**
   * The file's text, from a clone no older than `maxAgeMs`. `stale` when it should have been
   * refreshed and GitHub couldn't be reached (Q136).
   */
  async read(
    source: GitSource,
    rel: string,
    maxAgeMs: number,
  ): Promise<{ text: string; stale: boolean }> {
    // Under the lock: a write under way changes the files in the clone.
    const { value } = await this.#locks.run(source.name, async () => {
      let stale = await this.#prepareToRead(source);
      if (!stale && Date.now() - (this.#fresh.get(source.name) ?? 0) > maxAgeMs)
        await this.#resetToRemote(source, true).catch(() => (stale = true));
      await this.#refuseLinks(source, rel);
      const text = await readInside(source.dir, rel);
      if (text === undefined) throw missing(rel);
      return { text, stale };
    });
    return value;
  }

  /**
   * Replaces `rel` in the clone with `transform(current text)`, commits and pushes.
   * `commit` gives the commit's subject and trailers from the transform's result.
   * `transform` may run more than once (Q122); it must be pure and give the same block IDs
   * each time. Errors it throws pass through, with the clone reset and nothing pushed.
   */
  async update<T>(
    source: GitSource,
    rel: string,
    transform: (text: string) => Transformed<T>,
    commit: (result: T) => CommitInfo,
  ): Promise<GitWriteOutcome<T>> {
    const start = performance.now();
    const locked = await this.#locks.run(source.name, async () => {
      await this.#ensurePrepared(source);
      try {
        for (let attempt = 1; attempt <= this.#attempts; attempt++) {
          if (attempt > 1) await this.#resetToRemote(source, true);
          // The first attempt builds on a clone that may be behind (Q123).
          const mayBeStale = attempt === 1 && this.#attempts > 1;
          let done;
          try {
            done = await this.#attempt(source, rel, transform, commit);
          } catch (err) {
            // Git itself failing (push, network) is not a matter of old text.
            const refused = !(
              err instanceof WriteError && ["GIT_FAILED", "PUSH_UNCERTAIN"].includes(err.code)
            );
            // If the refresh fails too, the refusal is still the more useful error.
            if (mayBeStale && refused && (await this.#wasStale(source).catch(() => false)))
              continue;
            throw err;
          }
          // Never report "already there" from a clone that can't be confirmed as current.
          if (done?.changed === false && mayBeStale && (await this.#wasStale(source))) continue;
          if (done) return { ...done, attempts: attempt };
        }
      } catch (err) {
        await this.#resetToRemote(source, false).catch(() => undefined);
        throw err;
      }
      await this.#resetToRemote(source, true);
      throw new WriteError(
        "CONFLICT",
        `${source.name}:${rel}: the push was rejected ${String(this.#attempts)} times because the branch kept moving; nothing was written, try again`,
      );
    });
    return { ...locked.value, lockWaitMs: locked.waitedMs, durationMs: performance.now() - start };
  }

  /** One build–commit–push. Undefined when the push was rejected as out of date. */
  async #attempt<T>(
    source: GitSource,
    rel: string,
    transform: (text: string) => Transformed<T>,
    commit: (result: T) => CommitInfo,
  ): Promise<
    { result: T; before: string; after: string; changed: boolean; commit?: string } | undefined
  > {
    await this.#refuseLinks(source, rel);
    const resolved = await resolveInside(source.dir, rel);
    if (!resolved.exists) throw missing(rel);

    const handle = await openNoFollow(resolved.path, constants.O_RDWR);
    let before: string;
    let after: string;
    let result: T;
    try {
      before = decode(await handle.readFile(), rel);
      ({ after, result } = applyTransform(before, transform));
      if (after === before) return { result, before, after, changed: false };
      await handle.truncate(0);
      await handle.write(after, 0, "utf8");
    } finally {
      await handle.close();
    }

    await this.#git(source.dir, ["add", "--", rel]);
    const info = commit(result);
    const message = `${info.subject}\n\nSagwan-Receipt: ${info.receiptId}\n`;
    await this.#git(source.dir, ["commit", "-q", "--no-verify", "-F", "-"], message);
    await this.#beforePush?.(source);

    const push = await this.#run(source.dir, [
      "push",
      "--porcelain",
      "origin",
      `HEAD:refs/heads/${source.branch}`,
    ]);
    if (push.code !== 0) {
      // Anything else (auth, network, a protected branch) is not fixed by trying again.
      if (isOutOfDate(push.stdout)) return undefined;
      // The remote's reason is in the porcelain output, not in stderr.
      const reason = /^!\t.*$/m.exec(push.stdout)?.[0] ?? "";
      const failed = this.#failed("push", { ...push, stderr: `${push.stderr}${reason}` });
      // `!` is the remote's own "no". Without one, the push may have landed (Q128).
      if (reason !== "") throw failed;
      throw new WriteError(
        "PUSH_UNCERTAIN",
        `${failed.message}; the change (receipt ${info.receiptId}) may or may not have reached GitHub. If it did, it can't be undone through Sagwan. Saving the same items again is safe: those already there are skipped`,
      );
    }
    this.#fresh.set(source.name, Date.now());
    const sha = (await this.#git(source.dir, ["rev-parse", "HEAD"])).trim();
    return { result, before, after, changed: true, commit: sha };
  }

  /** Q82: a path git records as a link (mode 120000), or a parent that is one, is refused. */
  async #refuseLinks(source: GitSource, rel: string): Promise<void> {
    const parts = rel.split("/");
    const paths = parts.map((_, i) => parts.slice(0, i + 1).join("/"));
    const out = await this.#git(source.dir, ["ls-files", "-s", "-z", "--", ...paths]);
    for (const entry of out.split("\0")) {
      const tab = entry.indexOf("\t");
      if (tab < 0) continue;
      const mode = entry.slice(0, entry.indexOf(" "));
      const p = entry.slice(tab + 1);
      if (mode === "120000" && paths.includes(p))
        throw new PathError("SYMLINK", `${p} is a link in git; Sagwan never follows links`);
    }
  }

  async #fetch(source: GitSource): Promise<void> {
    const ref = `+refs/heads/${source.branch}:${remote(source)}`;
    await this.#git(source.dir, ["fetch", "-q", "--no-tags", "origin", ref]);
  }

  /** Refreshes the clone; true if the branch had moved since the clone last saw it. */
  async #wasStale(source: GitSource): Promise<boolean> {
    const seen = await this.#git(source.dir, ["rev-parse", "HEAD"]);
    await this.#resetToRemote(source, true);
    return (await this.#git(source.dir, ["rev-parse", "HEAD"])) !== seen;
  }

  async #resetToRemote(source: GitSource, fetch: boolean): Promise<void> {
    if (fetch) {
      await this.#fetch(source);
      this.#fresh.set(source.name, Date.now());
    }
    await this.#git(source.dir, ["reset", "-q", "--hard", remote(source)]);
    await this.#git(source.dir, ["clean", "-q", "-ffdx"]);
  }

  /** Runs git and returns stdout; a non-zero exit is GIT_FAILED with the token scrubbed. */
  async #git(cwd: string, args: readonly string[], input?: string): Promise<string> {
    const r = await this.#run(cwd, args, input);
    if (r.code !== 0) throw this.#failed(args[0] ?? "git", r);
    return r.stdout;
  }

  #run(cwd: string, args: readonly string[], input?: string): Promise<GitResult> {
    return runGit(cwd, args, this.#env, input);
  }

  #failed(what: string, r: GitResult): WriteError {
    let detail = (r.stderr || r.stdout).trim();
    if (this.#token) detail = detail.split(this.#token).join("[REDACTED]");
    return new WriteError("GIT_FAILED", `git ${what} failed: ${detail}`);
  }
}

/**
 * True if `git push --porcelain` failed only because the branch had moved. Usually git sees that
 * itself (`[rejected]`). When two pushes arrive together, both pass that check and GitHub refuses
 * the slower one: `[remote rejected] (cannot lock ref '…': is at <new> but expected <old>)`.
 */
export function isOutOfDate(stdout: string): boolean {
  return /^!\t[^\t]*\t(\[rejected\]|\[remote rejected\] \(cannot lock ref .* is at [0-9a-f]+ but expected [0-9a-f]+\))/m.test(
    stdout,
  );
}

interface GitResult {
  readonly code: number;
  readonly stdout: string;
  readonly stderr: string;
}

function cloneKey(source: GitSource): string {
  return JSON.stringify([source.dir, source.url, source.branch]);
}

function remote(source: GitSource): string {
  return `refs/remotes/origin/${source.branch}`;
}

async function isClone(dir: string): Promise<boolean> {
  try {
    const entries = await readdir(dir);
    if (entries.length === 0) return false;
    if (!entries.includes(".git"))
      throw new WriteError(
        "SOURCE_MISMATCH",
        `${dir} is not empty and not a git clone; Sagwan won't clone over it`,
      );
    return true;
  } catch (err) {
    if (isErrno(err, "ENOENT")) return false;
    throw err;
  }
}

/**
 * The environment git runs with (Q120, Q121): nothing from the host's git config, no
 * prompts, literal pathspecs, Sagwan as author and committer, no hooks or signing, and the
 * token only behind a credential helper. Other host variables (other secrets) are left out.
 */
export function gitEnv(
  token: string | undefined,
  silentSeconds = SILENT_SECONDS,
): NodeJS.ProcessEnv {
  const config: [string, string][] = [
    ["credential.helper", ""], // drop any helper from elsewhere
    ...(token ? [["credential.helper", CREDENTIAL_HELPER] as [string, string]] : []),
    ["core.hooksPath", "/dev/null"],
    ["core.symlinks", "false"],
    ["core.autocrlf", "false"],
    ["commit.gpgSign", "false"],
    // Under 1 byte/s: only silence counts, so a slow connection or a long clone is left alone.
    ["http.lowSpeedLimit", "1"],
    ["http.lowSpeedTime", String(silentSeconds)],
    ["user.name", AUTHOR.name],
    ["user.email", AUTHOR.email],
  ];
  const env: NodeJS.ProcessEnv = {
    PATH: process.env.PATH ?? "/usr/bin:/bin",
    HOME: process.env.HOME ?? "/nonexistent",
    LC_ALL: "C",
    GIT_TERMINAL_PROMPT: "0",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_LITERAL_PATHSPECS: "1",
    GIT_AUTHOR_NAME: AUTHOR.name,
    GIT_AUTHOR_EMAIL: AUTHOR.email,
    GIT_COMMITTER_NAME: AUTHOR.name,
    GIT_COMMITTER_EMAIL: AUTHOR.email,
    GIT_CONFIG_COUNT: String(config.length),
  };
  config.forEach(([key, value], i) => {
    env[`GIT_CONFIG_KEY_${String(i)}`] = key;
    env[`GIT_CONFIG_VALUE_${String(i)}`] = value;
  });
  if (token) env.SAGWAN_GITHUB_TOKEN = token;
  return env;
}

export function runGit(
  cwd: string,
  args: readonly string[],
  env: NodeJS.ProcessEnv,
  input?: string,
): Promise<GitResult> {
  return new Promise((resolve, reject) => {
    // No input: git gets no stdin at all. With input, git may exit without reading it
    // (an error, or a command that ignores stdin); writing then fails with EPIPE, which
    // would be an unhandled error event and take the process down. The exit code already
    // says whether git succeeded, so a failed write to its stdin is ignored.
    const child = spawn("git", args, {
      cwd,
      env,
      stdio: [input === undefined ? "ignore" : "pipe", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.on("error", reject);
    if (!child.stdout || !child.stderr) {
      reject(new Error("git started without output pipes"));
      return;
    }
    child.stdout.setEncoding("utf8").on("data", (d: string) => (stdout += d));
    child.stderr.setEncoding("utf8").on("data", (d: string) => (stderr += d));
    child.on("close", (code) => {
      resolve({ code: code ?? 1, stdout, stderr });
    });
    if (child.stdin) {
      child.stdin.on("error", () => undefined);
      child.stdin.end(input);
    }
  });
}
