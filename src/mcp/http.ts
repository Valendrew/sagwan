// The local port (Q150): /mcp with the static token, and /healthz for monitoring, on Node's own server (R-MCP-01, R-MCP-02,
// R-DEP-04, Q139).
//
// In order: the Host and Origin must be this PC's (a web page the user visits must not be able
// to reach Sagwan through DNS rebinding), the path must be known, and the bearer token must be
// right, on every request. Only then does the MCP handler see it. /healthz answers without a
// token too, but then says nothing beyond the state (Q143): its reasons name files.
import { createServer, type Server, type ServerResponse } from "node:http";
import { localhostHostValidation, localhostOriginValidation } from "@modelcontextprotocol/node";
import { bearerMatches } from "../auth/index.js";
import type { Status } from "../config/index.js";
import type { Logger } from "../log.js";
import { tokenIdOf } from "../receipts/index.js";
import type { SyncHealth } from "../sync/index.js";
import { mcpHandler } from "./handler.js";
import type { ToolDeps } from "./tools.js";

/** What /healthz reports. */
export interface Health {
  readonly status: Status;
  /** Each vault's sync, by source name. */
  readonly sync: Readonly<Record<string, SyncHealth>>;
}

export interface HttpOptions {
  readonly token: string;
  readonly tools: ToolDeps;
  readonly health: () => Health;
  readonly logger: Logger;
}

export function createHttpServer({ token, tools, health, logger }: HttpOptions): Server {
  const tokenId = tokenIdOf(token);
  const handle = mcpHandler(tools, logger);
  const validHost = localhostHostValidation();
  const validOrigin = localhostOriginValidation();

  return createServer((req, res) => {
    if (!validHost(req, res) || !validOrigin(req, res)) return;
    const pathname = (req.url ?? "").split("?")[0];
    if (pathname === "/healthz") {
      if (req.method === "GET" || req.method === "HEAD")
        sendHealth(res, health(), bearerMatches(req.headers.authorization, token));
      else res.writeHead(405, { Allow: "GET, HEAD" }).end();
      return;
    }
    if (pathname !== "/mcp") {
      res.writeHead(404).end();
      return;
    }
    if (!bearerMatches(req.headers.authorization, token)) {
      logger.warn("auth", {
        port: "local",
        outcome: "refused",
        headerPresent: req.headers.authorization !== undefined,
        host: req.headers.host,
      });
      res.writeHead(401, { "WWW-Authenticate": 'Bearer realm="sagwan"' }).end();
      return;
    }
    const ip = req.socket.remoteAddress;
    handle(req, res, {
      auth: "bearer",
      tokenId,
      canWrite: true,
      ...(ip === undefined ? {} : { ip }),
    });
  });
}

/** 503 unless ready, so that `docker compose ps` shows the problem (Q143). */
function sendHealth(res: ServerResponse, { status, sync }: Health, full: boolean): void {
  const body = full ? { ...status, sync } : { state: status.state };
  res
    .writeHead(status.state === "ready" ? 200 : 503, {
      "Content-Type": "application/json",
      "Cache-Control": "no-store",
    })
    .end(JSON.stringify(body));
}
