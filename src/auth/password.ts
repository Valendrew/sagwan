// The login password (R-AUTH-06): its hash, and the limit on guesses (Q156).
import { randomBytes, scrypt, timingSafeEqual } from "node:crypto";

// About 0.1 s and 32 MB per guess. Kept in the hash, so they can change later.
const LOG_N = 15;
const R = 8;
const P = 3;
const KEY_BYTES = 32;
export const MIN_PASSWORD_LENGTH = 12;

function derive(password: string, salt: Buffer, logN: number, r: number, p: number) {
  return new Promise<Buffer>((resolve, reject) => {
    const N = 2 ** logN;
    const options = { N, r, p, maxmem: 256 * N * r };
    scrypt(password.normalize("NFC"), salt, KEY_BYTES, options, (err, key) => {
      if (err) reject(err);
      else resolve(key);
    });
  });
}

/** No `$` in it: Compose would take that for a variable in .env. */
const FORMAT = /^scrypt:(\d{1,2}):(\d{1,2}):(\d{1,2}):([\w-]{22}):([\w-]{43})$/;

export function isPasswordHash(text: string): boolean {
  return FORMAT.test(text);
}

export async function hashPassword(password: string): Promise<string> {
  const salt = randomBytes(16);
  const key = await derive(password, salt, LOG_N, R, P);
  const text = (b: Buffer): string => b.toString("base64url");
  return `scrypt:${String(LOG_N)}:${String(R)}:${String(P)}:${text(salt)}:${text(key)}`;
}

export async function passwordMatches(password: string, hash: string): Promise<boolean> {
  const [, logN, r, p, salt, key] = FORMAT.exec(hash) ?? [];
  if (salt === undefined || key === undefined) return false;
  const given = await derive(
    password,
    Buffer.from(salt, "base64url"),
    Number(logN),
    Number(r),
    Number(p),
  );
  return timingSafeEqual(given, Buffer.from(key, "base64url"));
}

export const MAX_GUESSES = 5;
export const BLOCK_MS = 15 * 60_000;

/**
 * After 5 wrong passwords, nobody can log in for 15 minutes (Q156). One limit for everyone:
 * behind Docker and Tailscale, callers can't be told apart. Existing logins aren't affected.
 */
export class GuessLimit {
  #guesses = 0;
  #blockedUntil = 0;
  readonly #now: () => number;

  constructor(now: () => number = Date.now) {
    this.#now = now;
  }

  /** How long logins stay blocked; 0 when they aren't. */
  blockedMs(): number {
    return Math.max(0, this.#blockedUntil - this.#now());
  }

  /**
   * Runs `check` unless logins are blocked, or would be if guesses under way are wrong. A guess
   * counts before it is checked, so sending many at once doesn't get around the limit.
   */
  async attempt(check: () => Promise<boolean>): Promise<"ok" | "wrong" | "blocked"> {
    if (this.blockedMs() > 0 || this.#guesses >= MAX_GUESSES) return "blocked";
    this.#guesses += 1;
    const last = this.#guesses === MAX_GUESSES;
    let ok: boolean;
    try {
      ok = await check();
    } catch (err) {
      this.#guesses = Math.max(0, this.#guesses - 1);
      throw err;
    }
    if (ok) {
      this.#guesses = 0;
      this.#blockedUntil = 0;
      return "ok";
    }
    if (last) {
      this.#guesses = 0;
      this.#blockedUntil = this.#now() + BLOCK_MS;
    }
    return "wrong";
  }
}
