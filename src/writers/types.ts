// Shapes shared by the vault writer and the GitHub writer.

/** What `transform` returns: the new file text, and anything the caller wants back. */
export interface Transformed<T> {
  readonly text: string;
  readonly result: T;
}

export interface WriteOutcome<T> {
  readonly result: T;
  /** The file as it was when the write was built, and as it is now. */
  readonly before: string;
  readonly after: string;
  /** False when `transform` returned the text unchanged: nothing was written. */
  readonly changed: boolean;
  /** 1 unless the write was rebuilt or waited (vault: Q117, Q119; GitHub: Q122). */
  readonly attempts: number;
  /** Time spent waiting for the lock, and the whole call, in milliseconds (Q96). */
  readonly lockWaitMs: number;
  readonly durationMs: number;
}
