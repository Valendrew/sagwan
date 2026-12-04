// The path guard (R-WRT-04, Q82): reads and writes stay inside a source.
//
// Two layers:
// 1. `checkRelativePath` is lexical: no absolute paths, no `..`, no odd segments.
//    It runs on sagwan.yaml at startup and on every path a tool receives.
// 2. `resolveInside` walks the path on disk, one component at a time, with lstat,
//    and refuses a symlink anywhere: a symlinked parent folder escapes as surely as a
//    symlinked file. `openNoFollow` then opens with O_NOFOLLOW, so a file swapped for a
//    link between the check and the open is refused by the kernel instead of followed.
//
// What is left (Q82, accepted): a parent folder swapped for a link in the instant between
// the walk and the open. Node has no openat2(RESOLVE_BENEATH) to close that.
import { constants, type promises as fsp } from "node:fs";
import { lstat, open, realpath } from "node:fs/promises";
import path from "node:path";

export type PathErrorCode = "PATH_INVALID" | "SYMLINK";

export class PathError extends Error {
  override readonly name = "PathError";
  constructor(
    readonly code: PathErrorCode,
    message: string,
  ) {
    super(message);
  }
}

/** Returns why `rel` is not an acceptable path inside a source, or undefined if it is. */
export function checkRelativePath(rel: string): string | undefined {
  if (rel.length === 0) return "must not be empty";
  if (rel.includes("\0")) return "must not contain a NUL byte";
  if (rel.includes("\\")) return "must use / as the separator";
  if (path.posix.isAbsolute(rel) || /^[a-zA-Z]:/.test(rel))
    return "must be relative to the source, not absolute";
  if (rel.endsWith("/")) return "must name a file, not a folder";
  const segments = rel.split("/");
  if (segments.includes("..")) return "must not contain '..'";
  if (segments.some((s) => s === "" || s === ".")) return "must not contain empty or '.' segments";
  return undefined;
}

export interface Resolved {
  /** Absolute path on disk, under the real path of the source root. */
  readonly path: string;
  readonly exists: boolean;
}

/**
 * Resolves `rel` under `root` without following any symlink inside the source.
 * The root itself may be a link (a mounted volume); everything below it may not.
 */
export async function resolveInside(root: string, rel: string): Promise<Resolved> {
  const problem = checkRelativePath(rel);
  if (problem) throw new PathError("PATH_INVALID", `${rel}: ${problem}`);

  const base = await realpath(root);
  const segments = rel.split("/");
  const full = path.join(base, ...segments);
  let current = base;
  for (const [i, segment] of segments.entries()) {
    current = path.join(current, segment);
    const last = i === segments.length - 1;
    let stats;
    try {
      stats = await lstat(current);
    } catch (err) {
      if (isErrno(err, "ENOENT")) return { path: full, exists: false };
      throw err;
    }
    const shown = segments.slice(0, i + 1).join("/");
    if (stats.isSymbolicLink())
      throw new PathError("SYMLINK", `${shown} is a symlink; Sagwan never follows links`);
    if (!last && !stats.isDirectory())
      throw new PathError("PATH_INVALID", `${shown} is not a folder`);
    if (last && !stats.isFile()) throw new PathError("PATH_INVALID", `${rel} is not a file`);
  }
  return { path: full, exists: true };
}

/** Opens a resolved path with O_NOFOLLOW added to `flags`; a link there is refused. */
export async function openNoFollow(file: string, flags: number): Promise<fsp.FileHandle> {
  try {
    return await open(file, flags | constants.O_NOFOLLOW);
  } catch (err) {
    if (isErrno(err, "ELOOP"))
      throw new PathError("SYMLINK", `${file} became a symlink; Sagwan never follows links`);
    throw err;
  }
}

/** Reads a file inside `root`, applying both layers of the guard. */
export async function readInside(root: string, rel: string): Promise<string | undefined> {
  const resolved = await resolveInside(root, rel);
  if (!resolved.exists) return undefined;
  const handle = await openNoFollow(resolved.path, constants.O_RDONLY);
  try {
    return await handle.readFile({ encoding: "utf8" });
  } finally {
    await handle.close();
  }
}

export function isErrno(err: unknown, code: string): boolean {
  return err instanceof Error && (err as NodeJS.ErrnoException).code === code;
}
