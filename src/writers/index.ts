// Writers: the Obsidian vault writer (ticket 2.4) and the GitHub writer on a local clone
// (ticket 2.5). Atomic writes, per-file and per-repository locks, and checks against
// changes made elsewhere.
export {
  GitHubWriter,
  githubUrl,
  saveSubject,
  type GitSource,
  type GitHubWriterOptions,
  type GitWriteOutcome,
} from "./github.js";
export { KeyedLock, type Locked } from "./lock.js";
export { WriteError, type WriteErrorCode } from "./text.js";
export { type Transformed, type WriteOutcome } from "./types.js";
export { prepareTmpDir, VaultWriter, type VaultWriterOptions } from "./vault.js";
