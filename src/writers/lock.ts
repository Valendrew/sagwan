// A lock per key, inside the Sagwan process (Q116). Calls with the same key run one at a
// time, in arrival order; calls with different keys run in parallel. The vault writer keys
// by the file's real path (R-WRT-03); the GitHub writer (2.5) keys by repository.
//
// Only Sagwan's own writes take it: `ob` and the phone never see it. Changes they make
// are caught by the writer's check before rename (Q117).
import { performance } from "node:perf_hooks";

export interface Locked<T> {
  readonly value: T;
  /** How long the call waited for the lock, in milliseconds (Q96). */
  readonly waitedMs: number;
}

export class KeyedLock {
  readonly #tails = new Map<string, Promise<void>>();

  async run<T>(key: string, fn: () => Promise<T>): Promise<Locked<T>> {
    const previous = this.#tails.get(key) ?? Promise.resolve();
    let release!: () => void;
    const mine = new Promise<void>((resolve) => (release = resolve));
    // `previous` never rejects: it only waits for earlier holders to release.
    const tail = previous.then(() => mine);
    this.#tails.set(key, tail);

    const start = performance.now();
    await previous;
    const waitedMs = performance.now() - start;
    try {
      return { value: await fn(), waitedMs };
    } finally {
      release();
      if (this.#tails.get(key) === tail) this.#tails.delete(key);
    }
  }

  /** Keys with a holder or a waiter; for tests. */
  get size(): number {
    return this.#tails.size;
  }
}
