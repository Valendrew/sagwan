// Writers: the Obsidian vault writer (ticket 2.4) and, from ticket 2.5, the GitHub writer
// on a local clone. Atomic writes, per-file locks, and a check against changes from sync.
export { KeyedLock, type Locked } from "./lock.js";
export {
  prepareTmpDir,
  VaultWriter,
  WriteError,
  type Transformed,
  type VaultWriterOptions,
  type WriteErrorCode,
  type WriteOutcome,
} from "./vault.js";
