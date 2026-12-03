// R-MCP-01 spike check: a client pinned to spec 2026-07-28 lists and calls `ping` without sessions.
import {
  Client,
  StreamableHTTPClientTransport,
  type VersionNegotiationOptions,
} from "@modelcontextprotocol/client";
import { describe, expect, it } from "vitest";
import { pingHandler } from "./mcp-ping.js";

const connect = async (versionNegotiation?: VersionNegotiationOptions) => {
  const client = new Client(
    { name: "spike-test", version: "0.0.0" },
    versionNegotiation ? { versionNegotiation } : {},
  );
  const transport = new StreamableHTTPClientTransport(new URL("http://localhost/mcp"), {
    fetch: (url, init) => pingHandler.fetch(new Request(url, init)),
  });
  await client.connect(transport);
  return client;
};

describe("MCP SDK v2 spike", () => {
  it("speaks 2026-07-28 when the client pins it", async () => {
    const client = await connect({ mode: { pin: "2026-07-28" } });
    expect(client.getProtocolEra()).toBe("modern");
    expect(client.getNegotiatedProtocolVersion()).toBe("2026-07-28");

    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name)).toEqual(["ping"]);

    const result = await client.callTool({ name: "ping", arguments: { message: "hi" } });
    expect(result.content).toEqual([{ type: "text", text: "pong: hi" }]);
    await client.close();
  });

  it("still answers a 2025-era client statelessly", async () => {
    const client = await connect();
    expect(client.getProtocolEra()).toBe("legacy");
    const result = await client.callTool({ name: "ping", arguments: {} });
    expect(result.content).toEqual([{ type: "text", text: "pong" }]);
    await client.close();
  });
});
