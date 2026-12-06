// Checking an OAuth access token. Ticket 3.2 adds the real check; the public port applies the
// result (R-AUTH-02).

/** What a genuine access token says. */
export interface AccessToken {
  readonly clientId: string;
  readonly scopes: readonly string[];
  /** The address it was issued for (RFC 8707): the public /mcp URL, or it isn't for us. */
  readonly audience: string;
  /** Milliseconds since 1970. */
  readonly expiresAt: number;
}

/** Undefined for a token Sagwan didn't issue or has revoked. */
export type VerifyToken = (token: string) => Promise<AccessToken | undefined>;

export const refuseAll: VerifyToken = () => Promise.resolve(undefined);
