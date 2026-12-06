// The vault writer (R-WRT-03, Q115–Q119): atomic replacement of one note, serialised by a
// per-file lock, and never over a change it hasn't read.
//
// One update:
// 1. Resolve the note with the path guard (no symlinks, Q82). A missing note is never
//    created (Q87).
// 2. Take the note's lock (Q116), keyed by its real path.
// 3. Read the note. If something other than Sagwan changed it less than `quietMs` ago,
//    wait out the rest of that time and read again (Q119): `ob` writes a download in
//    place, emptying the note and then filling it, so a note that just changed may be
//    half-written. Then build the new text with the caller's `transform`.
// 4. Write the new text to a temp file in `$SAGWAN_DATA_DIR/tmp/`, outside every vault,
//    with the note's permission bits, and fsync it (Q115, Q118).
// 5. Read the note again by name, with O_NOFOLLOW. If its bytes still equal what step 3
//    read, rename the temp file over it and fsync the folder. If not, `ob` changed it:
//    throw the temp file away and start again from step 3 (which now waits for the quiet
//    period), at most 3 attempts, then CONFLICT with nothing written (Q117).
//    The same if `ob` is downloading or merging the note (Q134): it decided to replace the
//    note before Sagwan's line was there, and won't look again before it does.
//
// Accepted (Q117): a change `ob` publishes between the final read and the rename is lost.
import { randomBytes } from "node:crypto";
import { constants, type BigIntStats } from "node:fs";
import { mkdir, open, readdir, rename, rm, stat, unlink } from "node:fs/promises";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { setTimeout as sleep } from "node:timers/promises";
import { isErrno, openNoFollow, resolveInside } from "../config/paths.js";
import { KeyedLock } from "./lock.js";
import { applyTransform, decode, missing, WriteError } from "./text.js";
import type { Transformed, WriteOutcome } from "./types.js";

export interface VaultWriterOptions {
  /** `$SAGWAN_DATA_DIR/tmp`, on the same filesystem as every vault (Q115). */
  readonly tmpDir: string;
  /** Attempts before CONFLICT (Q117). */
  readonly attempts?: number;
  /** How long a note must be left alone by others before Sagwan writes it (Q119). */
  readonly quietMs?: number;
  /** True if `ob` is replacing this note now (Q134); `SyncMonitor.replacing`. */
  readonly replacing?: (root: string, rel: string) => Promise<boolean>;
  /** Tests only: runs after the temp file is written, before the final read. */
  readonly beforeFinalRead?: (file: string) => Promise<void>;
}

const DEFAULT_ATTEMPTS = 3;
const DEFAULT_QUIET_MS = 2000;
/** How long to leave `ob` to finish a download before trying again. */
const REPLACING_WAIT_MS = 1000;
const TMP_SUFFIX = ".sagwan.tmp";

export class VaultWriter {
  readonly #locks = new KeyedLock();
  readonly #tmpDir: string;
  readonly #attempts: number;
  readonly #quietMs: number;
  /** Per note: the stat stamp of the version Sagwan itself last wrote (Q119). */
  readonly #own = new Map<string, string>();
  readonly #replacing: ((root: string, rel: string) => Promise<boolean>) | undefined;
  readonly #beforeFinalRead: ((file: string) => Promise<void>) | undefined;

  constructor(options: VaultWriterOptions) {
    this.#tmpDir = options.tmpDir;
    this.#attempts = options.attempts ?? DEFAULT_ATTEMPTS;
    this.#quietMs = options.quietMs ?? DEFAULT_QUIET_MS;
    this.#replacing = options.replacing;
    this.#beforeFinalRead = options.beforeFinalRead;
  }

  /**
   * Replaces the note `rel` inside the vault at `root` with `transform(current text)`.
   * `transform` gets the text without a byte-order mark, which is kept in the file.
   * `transform` may run more than once (Q117); it must be pure and give the same block IDs
   * each time. Errors it throws pass through, with nothing written.
   */
  async update<T>(
    root: string,
    rel: string,
    transform: (text: string) => Transformed<T>,
  ): Promise<WriteOutcome<T>> {
    const start = performance.now();
    const resolved = await resolveInside(root, rel);
    if (!resolved.exists) throw missing(rel);

    const locked = await this.#locks.run(resolved.path, async () => {
      for (let attempt = 1; attempt <= this.#attempts; attempt++) {
        const done = await this.#attempt(root, rel, transform);
        if ("waitMs" in done) {
          if (attempt < this.#attempts) await sleep(done.waitMs);
          continue;
        }
        return { ...done, attempts: attempt };
      }
      throw new WriteError(
        "CONFLICT",
        `${rel} kept changing or syncing while Sagwan wrote it (${String(this.#attempts)} attempts); nothing was written, try again`,
      );
    });

    return {
      ...locked.value,
      lockWaitMs: locked.waitedMs,
      durationMs: performance.now() - start,
    };
  }

  /**
   * One read–build–check–rename. `waitMs` when the note was changed by someone else too
   * recently (Q119), changed before the rename (Q117) or is being replaced by `ob` (Q134):
   * how long to wait.
   */
  async #attempt<T>(
    root: string,
    rel: string,
    transform: (text: string) => Transformed<T>,
  ): Promise<{ result: T; before: string; after: string; changed: boolean } | { waitMs: number }> {
    const file = await this.#resolve(root, rel);
    const read = await readNote(file, rel);
    const waitMs = this.#untilQuiet(file, read);
    if (waitMs > 0) return { waitMs };
    const before = decode(read.bytes, rel);
    const { after, result } = applyTransform(before, transform);
    if (after === before) return { result, before, after, changed: false };

    const temp = path.join(
      this.#tmpDir,
      `${path.basename(file)}.${randomBytes(8).toString("hex")}${TMP_SUFFIX}`,
    );
    try {
      await writeTemp(temp, after, read.mode);
      await this.#beforeFinalRead?.(file);

      if (await this.#replacing?.(root, rel)) return { waitMs: REPLACING_WAIT_MS };
      // Q117: read again by name, just before the rename, and compare the raw bytes.
      const now = await readNote(await this.#resolve(root, rel), rel);
      if (!now.bytes.equals(read.bytes)) return { waitMs: this.#untilQuiet(file, now) };
      try {
        await rename(temp, file);
      } catch (err) {
        if (isErrno(err, "EXDEV"))
          throw new WriteError(
            "CROSS_DEVICE",
            `${this.#tmpDir} and the vault holding ${rel} are on different filesystems (Q115)`,
          );
        throw err;
      }
      await fsyncDir(path.dirname(file));
      // Remember this version as Sagwan's own, so the next save doesn't wait for it.
      // (A change landing between the rename and this stat would be taken for Sagwan's.)
      const written = await openNoFollow(file, constants.O_RDONLY);
      try {
        this.#own.set(file, stamp(await written.stat({ bigint: true })));
      } finally {
        await written.close();
      }
      return { result, before, after, changed: true };
    } finally {
      // After a rename the temp name is gone; otherwise remove what is left.
      await rm(temp, { force: true });
    }
  }

  /** Milliseconds until the note has been left alone for `quietMs`; 0 if it has (Q119). */
  #untilQuiet(file: string, read: Note): number {
    if (this.#own.get(file) === read.stamp) return 0;
    const age = Date.now() - read.mtimeMs;
    // A modification time in the future (clock skew, touch) waits one full period at most.
    return Math.min(this.#quietMs, Math.max(0, this.#quietMs - age));
  }

  async #resolve(root: string, rel: string): Promise<string> {
    const resolved = await resolveInside(root, rel);
    if (!resolved.exists) throw missing(rel);
    return resolved.path;
  }
}

/**
 * Creates `tmpDir`, removes temp files a crash left behind, and checks it shares a
 * filesystem with every vault, so renames are atomic (Q115). Runs at startup.
 */
export async function prepareTmpDir(tmpDir: string, vaultRoots: readonly string[]): Promise<void> {
  await mkdir(tmpDir, { recursive: true, mode: 0o700 });
  for (const name of await readdir(tmpDir)) {
    if (name.endsWith(TMP_SUFFIX)) await unlink(path.join(tmpDir, name));
  }
  const tmpDev = (await stat(tmpDir)).dev;
  for (const root of vaultRoots) {
    if ((await stat(root)).dev !== tmpDev)
      throw new WriteError(
        "CROSS_DEVICE",
        `${root} is not on the same filesystem as ${tmpDir}; put both under SAGWAN_DATA_DIR on one volume (Q115)`,
      );
  }
}

interface Note {
  readonly bytes: Buffer;
  readonly mode: number;
  readonly mtimeMs: number;
  /** Inode, size, modification and change times: which version of the file this is. */
  readonly stamp: string;
}

function stamp(s: BigIntStats): string {
  return [s.ino, s.size, s.mtimeNs, s.ctimeNs].join(":");
}

async function readNote(file: string, rel: string): Promise<Note> {
  let handle;
  try {
    handle = await openNoFollow(file, constants.O_RDONLY);
  } catch (err) {
    if (isErrno(err, "ENOENT")) throw missing(rel);
    throw err;
  }
  try {
    const stats = await handle.stat({ bigint: true });
    if (!stats.isFile()) throw new WriteError("FILE_UNREADABLE", `${rel} is not a regular file`);
    return {
      bytes: await handle.readFile(),
      mode: Number(stats.mode & 0o7777n),
      mtimeMs: Number(stats.mtimeNs / 1_000_000n),
      stamp: stamp(stats),
    };
  } finally {
    await handle.close();
  }
}

async function writeTemp(temp: string, text: string, mode: number): Promise<void> {
  const flags = constants.O_WRONLY | constants.O_CREAT | constants.O_EXCL | constants.O_NOFOLLOW;
  const handle = await open(temp, flags, 0o600);
  try {
    await handle.writeFile(text, { encoding: "utf8" });
    await handle.chmod(mode); // the note's bits, whatever the umask (Q118)
    await handle.sync();
  } finally {
    await handle.close();
  }
}

async function fsyncDir(dir: string): Promise<void> {
  const handle = await open(dir, constants.O_RDONLY | constants.O_DIRECTORY);
  try {
    await handle.sync();
  } finally {
    await handle.close();
  }
}
