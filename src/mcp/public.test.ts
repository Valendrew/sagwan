// The public port on its own: real HTTP, made-up tokens, and tools that must not be reached.
import { request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import type { AccessToken } from "../auth/index.js";
import type { Logger } from "../log.js";
import { createPublicServer } from "./public.js";
import type { ToolDeps } from "./tools.js";

const URL_ = "https://sagwan.example.ts.net";
const HOST = "sagwan.example.ts.net";
const good: AccessToken = {
  clientId: "claude",
  scopes: ["read", "write"],
  audience: `${URL_}/mcp`,
  expiresAt: Date.now() + 3_600_000,
};
const tokens = new Map<string, AccessToken>();
let server: Server;
let logs: [string, Record<string, unknown>][];
let verifyFails: boolean;

beforeEach(async () => {
  logs = [];
  verifyFails = false;
  tokens.clear();
  tokens.set("good-token", good);
  const log = (msg: string, fields = {}): void => {
    logs.push([msg, fields]);
  };
  const logger: Logger = { info: log, warn: log, error: log };
  const tools: ToolDeps = {
    status: () => ({ state: "blocked", reasons: ["test"] }),
    write: () => {
      throw new Error("a tool ran");
    },
    sync: undefined as never,
    logger,
    readOnly: false,
  };
  server = createPublicServer({
    url: URL_,
    oauth: {
      verify: (t) =>
        verifyFails ? Promise.reject(new Error("broken")) : Promise.resolve(tokens.get(t)),
      handle: () => false,
    },
    tools,
    logger,
  });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
});

afterEach(() => {
  server.close();
  expect(JSON.stringify(logs)).not.toContain("-token");
});

interface Answer {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

/** By hand, since `fetch` won't set a Host. */
function send(
  path: string,
  headers: Record<string, string> = {},
  method = "GET",
  body?: unknown,
): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const { port } = server.address() as AddressInfo;
    const req = request(
      { host: "127.0.0.1", port, path, method, headers: { Host: HOST, ...headers } },
      (res) => {
        let text = "";
        res.setEncoding("utf8").on("data", (d: string) => (text += d));
        res.on("end", () => {
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body: text });
        });
      },
    );
    req.on("error", reject);
    req.end(body === undefined ? undefined : JSON.stringify(body));
  });
}

const listTools = (token?: string, method = "tools/list", params = {}): Promise<Answer> =>
  send(
    "/mcp",
    {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      ...(token === undefined ? {} : { Authorization: `Bearer ${token}` }),
    },
    "POST",
    { jsonrpc: "2.0", id: 1, method, params },
  );

describe("the challenge and metadata (R-AUTH-02)", () => {
  it("sends a client without a token to the metadata", async () => {
    const r = await listTools();
    expect(r.status).toBe(401);
    expect(r.headers["www-authenticate"]).toBe(
      `Bearer resource_metadata="${URL_}/.well-known/oauth-protected-resource/mcp", scope="read write"`,
    );
    expect(r.body).toBe("");
  });

  it.each(["", "/mcp"])("serves the metadata, never cached (path%s)", async (suffix) => {
    const r = await send(`/.well-known/oauth-protected-resource${suffix}`);
    expect(r.status).toBe(200);
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(JSON.parse(r.body)).toMatchObject({
      resource: `${URL_}/mcp`,
      authorization_servers: [URL_],
      scopes_supported: ["read", "write"],
    });
  });
});

describe("tokens (R-AUTH-02, R-AUTH-13)", () => {
  it("lets a good token through, again on every request", async () => {
    const r = await listTools("good-token");
    expect(r.status).toBe(200);
    expect(r.body).toContain('"save"');
    tokens.delete("good-token");
    expect((await listTools("good-token")).status).toBe(401);
  });

  it.each([
    { name: "save", arguments: { file: "vault:Tasks.md", items: ["A"] } },
    { name: "undo", arguments: { receipt_id: "x" } },
  ])("refuses $name first of all without the write scope (R-AUTH-07)", async (params) => {
    tokens.set("read-token", { ...good, scopes: ["read"] });
    expect((await listTools("read-token")).body).toContain(`"${params.name}"`); // Q159
    expect((await listTools("read-token", "tools/call", params)).body).toContain("READ_ONLY: ");
    expect((await listTools("good-token", "tools/call", params)).body).toContain("BLOCKED: ");
  });

  it("refuses every tool that isn't marked as read-only", async () => {
    tokens.set("read-token", { ...good, scopes: ["read"] });
    const { body } = await listTools("read-token");
    const json = body.slice(body.indexOf("{"), body.lastIndexOf("}") + 1);
    const { result } = JSON.parse(json) as {
      result: { tools: { name: string; annotations: { readOnlyHint: boolean } }[] };
    };
    const writers = result.tools.filter((t) => !t.annotations.readOnlyHint).map((t) => t.name);
    expect(writers.sort()).toEqual(["save", "undo"]); // a new one needs a case above
  });

  it.each<[string, Partial<AccessToken>]>([
    ["wrong audience", { audience: URL_ }],
    ["wrong audience", { audience: "https://other.example/mcp" }],
    ["expired", { expiresAt: Date.now() - 1 }],
    ["no scope", { scopes: ["openid"] }],
  ])("refuses a token: %s", async (outcome, change) => {
    tokens.set("bad-token", { ...good, ...change });
    const r = await listTools("bad-token");
    expect(r.status).toBe(401);
    expect(r.headers["www-authenticate"]).toContain('error="invalid_token"');
    expect(logs).toContainEqual([
      "auth",
      expect.objectContaining({ port: "public", outcome, headerPresent: true, client: "claude" }),
    ]);
  });

  it("refuses when a token can't be checked", async () => {
    verifyFails = true;
    expect((await listTools("good-token")).status).toBe(500);
  });
});

describe("the address (R-AUTH-08)", () => {
  it.each(["localhost", "127.0.0.1:3001", "evil.example", `${HOST}.evil.example`, `${HOST}:8443`])(
    "refuses Host %s, whatever it claims to be forwarded for",
    async (Host) => {
      for (const path of ["/mcp", "/.well-known/oauth-protected-resource"]) {
        const headers = { Host, Authorization: "Bearer good-token", "X-Forwarded-Host": HOST };
        expect((await send(path, headers)).status).toBe(403);
      }
    },
  );

  it("refuses a web page from elsewhere", async () => {
    for (const Origin of ["https://evil.example", "null", `http://${HOST}`])
      expect((await send("/.well-known/oauth-protected-resource", { Origin })).status).toBe(403);
    expect((await send("/.well-known/oauth-protected-resource", { Origin: URL_ })).status).toBe(
      200,
    );
  });

  it("has no health page or anything else", async () => {
    for (const path of ["/", "/healthz", "/mcp/x", `https://${HOST}/mcp`])
      expect((await send(path, { Authorization: "Bearer good-token" })).status).toBe(404);
  });
});
