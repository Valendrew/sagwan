// Hands a request to the MCP tools, once a port has decided who is calling.
import type { IncomingMessage, ServerResponse } from "node:http";
import { toNodeHandler, type NodeIncomingMessageLike } from "@modelcontextprotocol/node";
import { createMcpHandler } from "@modelcontextprotocol/server";
import type { Logger } from "../log.js";
import { buildServer, type Caller, type ToolDeps } from "./tools.js";

export type McpHandler = (
  req: IncomingMessage,
  res: ServerResponse,
  caller: Omit<Caller, "userAgent">,
  /** False hides the write tools. */
  canWrite: boolean,
) => void;

export function mcpHandler(tools: ToolDeps, logger: Logger): McpHandler {
  const onerror = (error: Error): void => {
    logger.warn("MCP request refused", { error });
  };
  const handle = toNodeHandler(
    createMcpHandler(
      (ctx) => {
        const extra = ctx.authInfo?.extra;
        if (!extra) throw new Error("a request reached the tools without a caller");
        const userAgent = ctx.requestInfo?.headers.get("user-agent");
        const caller = { ...(extra.caller as Caller), ...(userAgent ? { userAgent } : {}) };
        const readOnly = tools.readOnly || extra.canWrite !== true;
        return buildServer({ ...tools, readOnly }, caller);
      },
      { onerror },
    ),
    { onerror },
  );

  return (req, res, caller, canWrite) => {
    // The token itself goes no further: tools only ever need to tell tokens apart.
    const auth = {
      token: caller.tokenId,
      clientId: caller.auth,
      scopes: canWrite ? ["read", "write"] : ["read"],
      extra: { caller, canWrite },
    };
    // The SDK's type clashes with exactOptionalPropertyTypes; a real request always fits.
    handle(Object.assign(req, { auth }) as NodeIncomingMessageLike, res).catch((error: unknown) => {
      logger.error("MCP request failed", { error });
      if (!res.headersSent) res.writeHead(500);
      res.end();
    });
  };
}
