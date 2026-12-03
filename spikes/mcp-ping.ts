// Ticket 1.2 spike: one `ping` tool over stateless Streamable HTTP with the MCP TypeScript SDK v2.
// Not part of Sagwan's server (that is ticket 2.9); kept to rerun the check when the SDK changes.
//
// Run:  npm run spike:mcp      then point MCP Inspector at http://127.0.0.1:3000/mcp
//
// createMcpHandler serves spec 2026-07-28 per request (no sessions) and, by default, answers
// 2025-era clients statelessly too, from the same server factory.
import { createServer } from "node:http";
import {
  type NodeIncomingMessageLike,
  localhostHostValidation,
  localhostOriginValidation,
  toNodeHandler,
} from "@modelcontextprotocol/node";
import { McpServer, createMcpHandler } from "@modelcontextprotocol/server";
import * as z from "zod/v4";

/** Builds a fresh server for each request: the stateless model keeps nothing between calls. */
export function buildPingServer(): McpServer {
  const server = new McpServer({ name: "sagwan-spike", version: "0.0.0" });
  server.registerTool(
    "ping",
    {
      description: "Returns 'pong', followed by the message if one is given. Changes nothing.",
      inputSchema: z.object({ message: z.string().optional() }),
    },
    ({ message }) => ({
      content: [{ type: "text", text: message === undefined ? "pong" : `pong: ${message}` }],
    }),
  );
  return server;
}

export const pingHandler = createMcpHandler(buildPingServer);

const isMain = import.meta.url === `file://${process.argv[1] ?? ""}`;
if (isMain) {
  const port = Number(process.env.SAGWAN_PORT ?? 3000);
  const validateHost = localhostHostValidation();
  const validateOrigin = localhostOriginValidation();
  const handle = toNodeHandler(pingHandler);

  createServer((req, res) => {
    // DNS-rebinding guard: the handler checks no Host or Origin itself.
    if (!validateHost(req, res) || !validateOrigin(req, res)) return;
    if (!req.url?.startsWith("/mcp")) {
      res.writeHead(404).end();
      return;
    }
    // The SDK types `method` as `method?: string`, which clashes with our
    // exactOptionalPropertyTypes; a real IncomingMessage always fits at runtime.
    void handle(req as NodeIncomingMessageLike, res);
  }).listen(port, "127.0.0.1", () => {
    console.log(`spike: MCP endpoint at http://127.0.0.1:${String(port)}/mcp`);
  });
}
