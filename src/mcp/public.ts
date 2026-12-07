// The public port (Q150), which Tailscale Funnel forwards to: /mcp with an OAuth access token,
// the metadata that tells a client where to get one, and the OAuth server that gives it
// (R-AUTH-02, R-AUTH-08, R-AUTH-09).
//
// It never sees the static token, so a leaked one is useless from the internet. Anyone can send
// anything here: the Host must be the public name, the Origin (if any) the public address, and
// every address in a reply is built from SAGWAN_PUBLIC_URL, never from the request.
import { createServer, type IncomingMessage, type Server, type ServerResponse } from "node:http";
import { bearerToken, refuseAll, type OAuthServer } from "../auth/index.js";
import type { Logger } from "../log.js";
import { tokenIdOf } from "../receipts/index.js";
import { mcpHandler } from "./handler.js";
import type { ToolDeps } from "./tools.js";

const METADATA = "/.well-known/oauth-protected-resource";
const SCOPES = ["read", "write"];

export interface PublicOptions {
  /** SAGWAN_PUBLIC_URL: `https://<name>`, no slash at the end. */
  readonly url: string;
  /** Undefined when Claude's login isn't set up: every call is refused. */
  readonly oauth: Pick<OAuthServer, "verify" | "handle"> | undefined;
  readonly tools: ToolDeps;
  readonly logger: Logger;
}

export function createPublicServer({ url, oauth, tools, logger }: PublicOptions): Server {
  const handle = mcpHandler(tools, logger);
  const verify = oauth?.verify ?? refuseAll;
  const { host } = new URL(url);
  const resource = `${url}/mcp`;
  const metadata = JSON.stringify({
    resource,
    resource_name: "Sagwan",
    authorization_servers: [url],
    scopes_supported: SCOPES,
    bearer_methods_supported: ["header"],
  });
  const challenge = `Bearer resource_metadata="${url}${METADATA}/mcp", scope="${SCOPES.join(" ")}"`;

  const mcp = async (req: IncomingMessage, res: ServerResponse): Promise<void> => {
    const token = bearerToken(req.headers.authorization);
    const access = token === undefined ? undefined : await verify(token);
    const reason =
      token === undefined
        ? "no token"
        : access === undefined
          ? "unknown token"
          : access.audience !== resource
            ? "wrong audience"
            : access.expiresAt <= Date.now()
              ? "expired"
              : !access.scopes.some((s) => SCOPES.includes(s))
                ? "no scope"
                : undefined;
    logger[reason === undefined ? "info" : "warn"]("auth", {
      port: "public",
      outcome: reason ?? "ok",
      headerPresent: req.headers.authorization !== undefined,
      host: req.headers.host,
      audience: access?.audience,
      client: access?.clientId,
    });
    if (token === undefined || access === undefined || reason !== undefined) {
      const error = token === undefined ? "" : ', error="invalid_token"';
      res.writeHead(401, { "WWW-Authenticate": challenge + error }).end();
      return;
    }
    const ip = req.socket.remoteAddress;
    handle(req, res, {
      auth: "oauth",
      tokenId: tokenIdOf(token),
      canWrite: access.scopes.includes("write"),
      oauthClient: access.clientId,
      ...(ip === undefined ? {} : { ip }),
    });
  };

  return createServer((req, res) => {
    const { origin } = req.headers;
    if (req.headers.host?.toLowerCase() !== host || (origin !== undefined && origin !== url)) {
      logger.warn("auth", {
        port: "public",
        outcome: "wrong address",
        host: req.headers.host,
        origin,
      });
      res.writeHead(403).end();
      return;
    }
    const pathname = (req.url ?? "").split("?")[0] ?? "";
    if (pathname === "/mcp") {
      mcp(req, res).catch((error: unknown) => {
        logger.error("cannot check a token", { error });
        if (!res.headersSent) res.writeHead(500);
        res.end();
      });
    } else if (pathname === METADATA || pathname === `${METADATA}/mcp`) {
      if (req.method === "GET" || req.method === "HEAD")
        res
          .writeHead(200, { "Content-Type": "application/json", "Cache-Control": "no-store" })
          .end(metadata);
      else res.writeHead(405, { Allow: "GET, HEAD" }).end();
    } else if (!oauth?.handle(req, res, pathname)) res.writeHead(404).end();
  });
}
