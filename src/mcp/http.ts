// The HTTP side: one endpoint, /mcp, on Node's own server (R-MCP-01, R-MCP-02, Q139).
//
// In order: the Host and Origin must be this PC's (a web page the user visits must not be able
// to reach Sagwan through DNS rebinding), the path must be /mcp, and the bearer token must be
// right, on every request. Only then does the MCP handler see it.
import { createServer, type Server } from "node:http";
import {
  localhostHostValidation,
  localhostOriginValidation,
  toNodeHandler,
  type NodeIncomingMessageLike,
} from "@modelcontextprotocol/node";
import { createMcpHandler } from "@modelcontextprotocol/server";
import { bearerMatches } from "../auth/index.js";
import type { Logger } from "../log.js";
import { tokenIdOf } from "../receipts/index.js";
import { buildServer, type Caller, type ToolDeps } from "./tools.js";

export interface HttpOptions {
  readonly token: string;
  readonly tools: ToolDeps;
  readonly logger: Logger;
}

export function createHttpServer({ token, tools, logger }: HttpOptions): Server {
  const tokenId = tokenIdOf(token);
  const onerror = (error: Error): void => {
    logger.warn("MCP request refused", { error });
  };
  const handle = toNodeHandler(
    createMcpHandler(
      (ctx) => {
        const ip = ctx.authInfo?.extra?.ip;
        const userAgent = ctx.requestInfo?.headers.get("user-agent");
        const caller: Caller = {
          auth: "bearer",
          tokenId,
          ...(typeof ip === "string" ? { ip } : {}),
          ...(userAgent ? { userAgent } : {}),
        };
        return buildServer(tools, caller);
      },
      { onerror },
    ),
    { onerror },
  );
  const validHost = localhostHostValidation();
  const validOrigin = localhostOriginValidation();

  return createServer((req, res) => {
    if (!validHost(req, res) || !validOrigin(req, res)) return;
    if ((req.url ?? "").split("?")[0] !== "/mcp") {
      res.writeHead(404).end();
      return;
    }
    if (!bearerMatches(req.headers.authorization, token)) {
      logger.warn("refused: no valid bearer token", {
        headerPresent: req.headers.authorization !== undefined,
      });
      res.writeHead(401, { "WWW-Authenticate": 'Bearer realm="sagwan"' }).end();
      return;
    }
    // The token itself goes no further: tools only ever need to tell tokens apart.
    const auth = {
      token: tokenId,
      clientId: "bearer",
      scopes: ["write"],
      extra: { ip: req.socket.remoteAddress },
    };
    // The SDK's type clashes with exactOptionalPropertyTypes; a real request always fits.
    handle(Object.assign(req, { auth }) as NodeIncomingMessageLike, res).catch((error: unknown) => {
      logger.error("MCP request failed", { error });
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  });
}
