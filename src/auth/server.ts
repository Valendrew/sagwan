// The OAuth server (R-AUTH-03, R-AUTH-12, Q152–Q156): oidc-provider, with one client, Claude,
// registered by hand, and one user, who logs in with a password each time Claude is connected.
//
// 1. Claude sends the user to /authorize, with a challenge (PKCE) only it can answer later.
// 2. On /interaction/<id>, the user chooses what Claude may do and gives the password.
// 3. oidc-provider sends the user back to Claude with a code that works once, for a minute.
// 4. Claude swaps the code at /token, with its client secret and the answer to the challenge,
//    for an access token (1 hour) and a refresh token (30 days, replaced at each use).
//    Any earlier login ends (Q158).
import { generateKeyPairSync } from "node:crypto";
import type { IncomingMessage, ServerResponse } from "node:http";
import Provider, { errors, type Configuration } from "oidc-provider";
import type { Logger } from "../log.js";
import { loginPage, messagePage, PAGE_HEADERS, type Access } from "./login-page.js";
import { GuessLimit, passwordMatches } from "./password.js";
import type { AuthStore } from "./store.js";
import type { VerifyToken } from "./verify.js";

/** Where Claude (web, desktop and mobile) takes its users back (Q154). */
export const CLAUDE_REDIRECT = "https://claude.ai/api/mcp/auth_callback";

const ACCOUNT = "owner";
const SCOPES = "read write";
const MINUTE = 60;
const HOUR = 60 * MINUTE;
const DAY = 24 * HOUR;
const MAX_FORM_BYTES = 4096;

/** The only parameters of /authorize that get through. The rest are ours to set. */
const AUTHORIZE_PARAMS = [
  "client_id",
  "redirect_uri",
  "response_type",
  "state",
  "code_challenge",
  "code_challenge_method",
  "resource",
];

export interface OAuthSettings {
  readonly clientId: string;
  readonly clientSecret: string;
  readonly passwordHash: string;
  /** Signs the login cookies. */
  readonly signingKey: string;
}

export interface OAuthOptions extends OAuthSettings {
  /** SAGWAN_PUBLIC_URL. */
  readonly url: string;
  readonly store: AuthStore;
  readonly logger: Logger;
}

export interface OAuthServer {
  readonly verify: VerifyToken;
  /** Answers the request if its path is one of ours; false if not. */
  handle(req: IncomingMessage, res: ServerResponse, pathname: string): boolean;
}

export function createOAuthServer(opts: OAuthOptions): OAuthServer {
  const { url, logger } = opts;
  const { host } = new URL(url);
  const resource = `${url}/mcp`;
  const limit = new GuessLimit();
  const provider = new Provider(url, configuration(opts, resource));
  // Cookies are then marked Secure; `handle` sets the headers this trusts.
  provider.proxy = true;
  logEvents(provider, logger);
  provider.on("grant.success", (ctx) => {
    const grantId = ctx.oidc.entities.AuthorizationCode?.grantId; // not on a refresh
    if (grantId !== undefined) opts.store.keepOnly(grantId);
  });
  const callback = provider.callback();

  const toProvider = (req: IncomingMessage, res: ServerResponse): void => {
    req.headers["x-forwarded-proto"] = "https";
    req.headers["x-forwarded-host"] = host;
    delete req.headers["x-forwarded-for"];
    res.setHeader("Cache-Control", "no-store"); // R-AUTH-08
    void callback(req, res);
  };

  const interaction = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    // Throws unless the browser has the cookie set by /authorize for this very page.
    const { params, prompt } = await provider.interactionDetails(req, res);
    if (prompt.name !== "login") throw new errors.SessionNotFound("not at the login step");
    if (req.method !== "POST") {
      const ms = limit.blockedMs();
      send(res, 200, loginPage(ms > 0 ? blockedText(ms) : undefined));
      return;
    }
    const form = await readForm(req);
    if (form?.get("action") === "cancel") {
      logger.info("login", { outcome: "cancelled" });
      await provider.interactionFinished(req, res, { error: "access_denied" });
      return;
    }
    const access: Access = form?.get("access") === "write" ? "write" : "read";
    const password = form?.get("password") ?? "";
    const outcome = await limit.attempt(() => passwordMatches(password, opts.passwordHash));
    logger[outcome === "ok" ? "info" : "warn"]("login", { outcome, access });
    if (outcome !== "ok") {
      const ms = limit.blockedMs();
      const text = ms > 0 || outcome === "blocked" ? blockedText(ms) : "Wrong password. Try again.";
      send(res, outcome === "blocked" ? 429 : 401, loginPage(text, access));
      return;
    }
    const grant = new provider.Grant({ accountId: ACCOUNT, clientId: String(params.client_id) });
    // What the user chose, whatever Claude asked for (Q50).
    grant.addResourceScope(resource, "read");
    if (access === "write") grant.addResourceScope(resource, "write");
    else grant.rejectResourceScope(resource, "write");
    const grantId = await grant.save();
    await provider.interactionFinished(
      req,
      res,
      { login: { accountId: ACCOUNT, remember: false }, consent: { grantId } },
      { mergeWithLastSubmission: false },
    );
  };

  return {
    verify: async (token) => {
      const found = await provider.AccessToken.find(token);
      if (found?.clientId !== opts.clientId || typeof found.aud !== "string") return undefined;
      // A token made while its login was being ended is no good either (Q158).
      if (!found.grantId || !(await provider.Grant.find(found.grantId))) return undefined;
      return {
        clientId: "claude",
        scopes: [...found.scopes],
        audience: found.aud,
        expiresAt: (found.exp ?? 0) * 1000,
      };
    },

    handle: (req, res, pathname) => {
      const allow = (...methods: string[]): boolean => {
        if (methods.includes(req.method ?? "")) return true;
        res.writeHead(405, { Allow: methods.join(", ") }).end();
        return false;
      };
      if (
        pathname === "/.well-known/oauth-authorization-server" ||
        pathname === "/.well-known/openid-configuration" ||
        /^\/authorize\/[\w-]+$/.test(pathname)
      ) {
        if (allow("GET")) toProvider(req, res);
      } else if (pathname === "/authorize") {
        if (!allow("GET")) return true;
        req.url = `/authorize?${authorizeQuery(new URL(req.url ?? "", url).searchParams).toString()}`;
        toProvider(req, res);
      } else if (pathname === "/token") {
        if (allow("POST")) toProvider(req, res);
      } else if (/^\/interaction\/[\w-]+$/.test(pathname)) {
        if (!allow("GET", "POST")) return true;
        interaction(req, res).catch((error: unknown) => {
          if (error instanceof errors.SessionNotFound) {
            const text = "This page has expired. Go back to Claude and connect again.";
            send(res, 400, messagePage(text));
            return;
          }
          logger.error("login failed", { error });
          send(res, 500, messagePage("Something went wrong. See Sagwan's log."));
        });
      } else return false;
      return true;
    },
  };
}

function configuration(opts: OAuthOptions, resource: string): Configuration {
  const key = generateKeyPairSync("ec", { namedCurve: "P-256" }).privateKey;
  return {
    adapter: opts.store.adapter,
    clients: [
      {
        client_id: opts.clientId,
        client_secret: opts.clientSecret,
        client_name: "Claude",
        redirect_uris: [CLAUDE_REDIRECT],
        response_types: ["code"],
        grant_types: ["authorization_code", "refresh_token"],
        token_endpoint_auth_method: "client_secret_post",
        id_token_signed_response_alg: "ES256", // never used, but checked against `jwks`
      },
    ],
    clientAuthMethods: ["client_secret_post"],
    responseTypes: ["code"],
    pkce: { required: () => true },
    scopes: [],
    cookies: {
      keys: [opts.signingKey],
      long: { signed: true, httpOnly: true, sameSite: "lax" },
      short: { signed: true, httpOnly: true, sameSite: "lax" },
    },
    // oidc-provider wants a signing key, but tokens here are random strings looked up in the
    // store, and no ID token is issued: nothing it signs outlives the process.
    jwks: { keys: [{ ...key.export({ format: "jwk" }), alg: "ES256", use: "sig" }] },
    features: {
      devInteractions: { enabled: false },
      userinfo: { enabled: false },
      rpInitiatedLogout: { enabled: false },
      dPoP: { enabled: false },
      pushedAuthorizationRequests: { enabled: false },
      resourceIndicators: {
        enabled: true,
        defaultResource: () => resource,
        useGrantedResource: () => true,
        getResourceServerInfo: (_ctx, asked) => {
          if (asked !== resource) throw new errors.InvalidTarget();
          return {
            scope: SCOPES,
            audience: resource,
            accessTokenFormat: "opaque",
            accessTokenTTL: HOUR,
          };
        },
      },
    },
    findAccount: (_ctx, id) =>
      id === ACCOUNT ? { accountId: id, claims: () => ({ sub: id }) } : undefined,
    interactions: { url: (_ctx, interaction) => `/interaction/${interaction.uid}` },
    issueRefreshToken: () => true,
    rotateRefreshToken: true,
    // Without this, tokens would end with the login session.
    expiresWithSession: () => false,
    routes: { authorization: "/authorize", token: "/token" },
    renderError: (ctx, out) => {
      opts.logger.warn("login page refused", { error: out.error, why: out.error_description });
      ctx.set(PAGE_HEADERS);
      ctx.body = messagePage(
        "This connection request isn't valid. Go back to Claude and try again.",
      );
    },
    ttl: {
      AccessToken: HOUR,
      AuthorizationCode: MINUTE,
      Interaction: 10 * MINUTE,
      Session: 10 * MINUTE,
      RefreshToken: 30 * DAY, // from its last use: each use gives a new one (Q153)
      Grant: 3650 * DAY, // ends when its last refresh token does
    },
  };
}

/**
 * Both scopes are always asked for, because oidc-provider never grants more than was asked and
 * the user's choice decides (Q50). And always the password, even just after a login (Q155).
 */
function authorizeQuery(given: URLSearchParams): URLSearchParams {
  const query = new URLSearchParams();
  for (const name of AUTHORIZE_PARAMS)
    for (const value of given.getAll(name)) query.append(name, value);
  query.set("scope", SCOPES);
  query.set("prompt", "login consent");
  return query;
}

function logEvents(provider: Provider, logger: Logger): void {
  const refused =
    (what: string) =>
    (_ctx: unknown, error: errors.OIDCProviderError): void => {
      logger.warn("auth", {
        port: "public",
        outcome: "refused",
        step: what,
        error: error.message,
        detail: error.error_detail,
      });
    };
  provider.on("authorization.error", refused("authorize"));
  provider.on("grant.error", refused("token"));
  provider.on("grant.success", (ctx) => {
    const type = ctx.oidc.params?.grant_type;
    logger.info("auth", { port: "public", outcome: "ok", step: "token", grant: type });
  });
  provider.on("server_error", (_ctx, error) => {
    logger.error("OAuth server failed", { error });
  });
}

function blockedText(ms: number): string {
  const minutes = Math.max(1, Math.ceil(ms / 60_000));
  return `Too many wrong passwords. Try again in ${String(minutes)} minute${minutes === 1 ? "" : "s"}.`;
}

function send(res: ServerResponse, status: number, html: string): void {
  if (res.headersSent) res.end();
  else res.writeHead(status, PAGE_HEADERS).end(html);
}

/** Undefined for anything but a small form. */
async function readForm(req: IncomingMessage): Promise<URLSearchParams | undefined> {
  if (!req.headers["content-type"]?.startsWith("application/x-www-form-urlencoded"))
    return undefined;
  const chunks: Buffer[] = [];
  let size = 0;
  for await (const chunk of req as AsyncIterable<Buffer>) {
    size += chunk.length;
    if (size > MAX_FORM_BYTES) return undefined;
    chunks.push(chunk);
  }
  return new URLSearchParams(Buffer.concat(chunks).toString("utf8"));
}
