// The static bearer token for CLI clients (R-AUTH-01), checked on every request (R-MCP-02).
import { createHash, timingSafeEqual } from "node:crypto";

/** `openssl rand -base64 32` gives 44 characters. */
export const MIN_TOKEN_LENGTH = 32;

/** The token in an `Authorization: Bearer` header. */
export function bearerToken(header: string | undefined): string | undefined {
  return /^Bearer +(\S+)$/i.exec(header ?? "")?.[1];
}

/** True if an `Authorization` header carries `token`. */
export function bearerMatches(header: string | undefined, token: string): boolean {
  const given = bearerToken(header);
  if (given === undefined) return false;
  // Hashing first gives equal lengths, so the comparison's time says nothing about either.
  const digest = (s: string): Buffer => createHash("sha256").update(s, "utf8").digest();
  return timingSafeEqual(digest(given), digest(token));
}
