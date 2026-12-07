// The whole login over real HTTP, through the public port: a browser with cookies, and Claude's
// servers swapping codes for tokens.
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, rm, stat } from "node:fs/promises";
import { request, type Server } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import type { Logger } from "../log.js";
import { createPublicServer, type ToolDeps } from "../mcp/index.js";
import { hashPassword, MAX_GUESSES } from "./password.js";
import { CLAUDE_REDIRECT, createOAuthServer } from "./server.js";
import { AuthStore } from "./store.js";

const HOST = "sagwan.example.ts.net";
const BASE = `https://${HOST}`;
const RESOURCE = `${BASE}/mcp`;
const CLIENT = "client-id-for-tests";
const SECRET = "client-secret-for-tests";
const PASSWORD = "correct horse battery";
const VERIFIER = randomBytes(32).toString("base64url");
const CHALLENGE = createHash("sha256").update(VERIFIER).digest("base64url");
const DAY = 86_400_000;

let passwordHash: string;
let dir: string;
let store: AuthStore;
let server: Server;
let logs: string;

beforeAll(async () => {
  passwordHash = await hashPassword(PASSWORD);
});

beforeEach(async () => {
  logs = "";
  dir = await mkdtemp(path.join(tmpdir(), "sagwan-auth-"));
  await start();
});

afterEach(async () => {
  vi.useRealTimers();
  stop();
  await rm(dir, { recursive: true, force: true });
  for (const secret of [PASSWORD, SECRET, VERIFIER]) expect(logs).not.toContain(secret);
});

async function start(): Promise<void> {
  const log = (msg: string, fields?: unknown): void => {
    logs += JSON.stringify([msg, fields], (_, v: unknown) => (v instanceof Error ? v.stack : v));
  };
  const logger: Logger = { info: log, warn: log, error: log };
  store = new AuthStore(path.join(dir, "auth/oauth.sqlite"));
  const tools = { status: () => ({ state: "ready" }), logger, readOnly: false } as ToolDeps;
  const oauth = createOAuthServer({
    url: BASE,
    clientId: CLIENT,
    clientSecret: SECRET,
    passwordHash,
    signingKey: "a-signing-key-for-tests",
    store,
    logger,
  });
  server = createPublicServer({ url: BASE, oauth, tools, logger });
  await new Promise<void>((resolve) => server.listen(0, "127.0.0.1", resolve));
}

function stop(): void {
  server.close();
  server.closeAllConnections();
  store.close();
}

interface Answer {
  status: number;
  headers: Record<string, string | string[] | undefined>;
  body: string;
}

function send(
  url: string,
  o: { method?: string; headers?: Record<string, string>; body?: string } = {},
): Promise<Answer> {
  return new Promise((resolve, reject) => {
    const { port } = server.address() as AddressInfo;
    const target = new URL(url, BASE);
    const req = request(
      {
        host: "127.0.0.1",
        port,
        path: target.pathname + target.search,
        method: o.method ?? "GET",
        headers: { Host: HOST, ...o.headers },
      },
      (res) => {
        let body = "";
        res.setEncoding("utf8").on("data", (d: string) => (body += d));
        res.on("end", () => {
          resolve({ status: res.statusCode ?? 0, headers: res.headers, body });
        });
      },
    );
    req.on("error", reject);
    req.end(o.body);
  });
}

const FORM = { "Content-Type": "application/x-www-form-urlencoded" };

class Browser {
  readonly cookies = new Map<string, string>();

  async go(url: string, form?: Record<string, string>, headers = {}): Promise<Answer> {
    const cookie = [...this.cookies].map(([k, v]) => `${k}=${v}`).join("; ");
    const r = await send(url, {
      headers: { ...(cookie ? { Cookie: cookie } : {}), ...(form ? FORM : {}), ...headers },
      ...(form ? { method: "POST", body: new URLSearchParams(form).toString() } : {}),
    });
    for (const line of [r.headers["set-cookie"] ?? []].flat()) {
      expect(line).toMatch(/; secure/i);
      expect(line).toMatch(/; httponly/i);
      expect(line).toMatch(/; samesite=lax/i);
      const [, name = "", value = ""] = /^([^=]+)=([^;]*)/.exec(line) ?? [];
      if (value === "" || /expires=Thu, 01 Jan 1970/i.test(line)) this.cookies.delete(name);
      else this.cookies.set(name, value);
    }
    return r;
  }
}

const location = (r: Answer): string => String(r.headers.location);

function authorizeUrl(change: Record<string, string | undefined> = {}): string {
  const params: Record<string, string | undefined> = {
    client_id: CLIENT,
    redirect_uri: CLAUDE_REDIRECT,
    response_type: "code",
    state: "some-state",
    code_challenge: CHALLENGE,
    code_challenge_method: "S256",
    resource: RESOURCE,
    scope: "read write",
    ...change,
  };
  const q = new URLSearchParams();
  for (const [k, v] of Object.entries(params)) if (v !== undefined) q.set(k, v);
  return `/authorize?${q.toString()}`;
}

/** From Claude's link to the login page. */
async function toLogin(browser: Browser, change = {}): Promise<string> {
  const r = await browser.go(authorizeUrl(change));
  expect(r.status, logs).toBe(303);
  expect(location(r)).toMatch(/^\/interaction\/[\w-]+$/);
  return location(r);
}

/** The whole way, to the address the browser is sent back to. */
async function login(browser = new Browser(), change = {}, access = "read"): Promise<URL> {
  const page = await toLogin(browser, change);
  const posted = await browser.go(page, { password: PASSWORD, access, action: "connect" });
  expect(posted.status).toBe(303);
  const back = await browser.go(location(posted));
  expect(back.status).toBe(303);
  return new URL(location(back));
}

async function getCode(change = {}, access = "read"): Promise<string> {
  const code = (await login(new Browser(), change, access)).searchParams.get("code");
  if (code === null) throw new Error("no code");
  return code;
}

interface Tokens {
  access_token: string;
  refresh_token: string;
  expires_in: number;
  scope: string;
  error?: string;
}

async function token(params: Record<string, string>): Promise<{ status: number; json: Tokens }> {
  const body = new URLSearchParams({ client_id: CLIENT, client_secret: SECRET, ...params });
  const r = await send("/token", { method: "POST", headers: FORM, body: body.toString() });
  return { status: r.status, json: JSON.parse(r.body) as Tokens };
}

const swap = (code: string, change = {}) =>
  token({
    grant_type: "authorization_code",
    code,
    redirect_uri: CLAUDE_REDIRECT,
    code_verifier: VERIFIER,
    resource: RESOURCE,
    ...change,
  });
const refresh = (t: string) => token({ grant_type: "refresh_token", refresh_token: t });

async function tools(accessToken: string, method = "tools/list", params = {}): Promise<Answer> {
  return send("/mcp", {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      Accept: "application/json, text/event-stream",
      Authorization: `Bearer ${accessToken}`,
    },
    body: JSON.stringify({ jsonrpc: "2.0", id: 1, method, params }),
  });
}

describe("the login (R-AUTH-03)", () => {
  it("gives Claude read access after the password", async () => {
    const back = await login();
    expect(back.origin + back.pathname).toBe(CLAUDE_REDIRECT);
    expect(back.searchParams.get("state")).toBe("some-state");
    expect(back.searchParams.get("iss")).toBe(BASE); // RFC 9207

    const { status, json } = await swap(back.searchParams.get("code") ?? "");
    expect(status).toBe(200);
    expect(json).toMatchObject({ token_type: "Bearer", expires_in: 3600, scope: "read" });
    expect(json.refresh_token).toBeTruthy();

    const r = await tools(json.access_token);
    expect(r.status).toBe(200);
    expect(r.body).toContain('"list_items"');
  });

  it.each(["read", "write", "read write offline_access", "openid", undefined])(
    "gives what the user chose, whatever scope Claude asks for: %s (R-AUTH-06)",
    async (scope) => {
      expect((await swap(await getCode({ scope }, "read"))).json.scope).toBe("read");
      const { json } = await swap(await getCode({ scope }, "write"));
      expect(json.scope).toBe("read write");
      expect((await refresh(json.refresh_token)).json.scope).toBe("read write");
    },
  );

  it.each(["", "admin", "read write", "WRITE"])("takes the choice %j as read", async (access) => {
    expect((await swap(await getCode({}, access))).json.scope).toBe("read");
  });

  it("lets only a write login reach the write tools (R-AUTH-07)", async () => {
    const call = { name: "undo", arguments: { receipt_id: "x" } };
    const read = (await swap(await getCode())).json.access_token;
    expect((await tools(read)).body).toContain('"save"'); // visible, but refuses (Q159)
    expect((await tools(read, "tools/call", call)).body).toContain("READ_ONLY");
    const write = (await swap(await getCode({}, "write"))).json.access_token;
    expect((await tools(write, "tools/call", call)).body).not.toContain("READ_ONLY");
  });

  it("works without a resource, which is then Sagwan's", async () => {
    const r = await swap(await getCode({ resource: undefined }), { resource: RESOURCE });
    expect((await tools(r.json.access_token)).status).toBe(200);
  });

  it("asks for the password each time (Q155)", async () => {
    const browser = new Browser();
    await login(browser);
    await toLogin(browser);
  });

  it("describes itself, never cached (RFC 8414)", async () => {
    const r = await send("/.well-known/oauth-authorization-server");
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(JSON.parse(r.body)).toMatchObject({
      issuer: BASE,
      authorization_endpoint: `${BASE}/authorize`,
      token_endpoint: `${BASE}/token`,
      response_types_supported: ["code"],
      code_challenge_methods_supported: ["S256"],
      authorization_response_iss_parameter_supported: true,
    });
    expect(r.body).not.toContain("registration_endpoint");
  });
});

describe("the login page", () => {
  it("can't be framed, cached or scripted", async () => {
    const browser = new Browser();
    const r = await browser.go(await toLogin(browser));
    expect(r.status).toBe(200);
    expect(r.body).toContain("Your Sagwan password");
    expect(r.headers["x-frame-options"]).toBe("DENY");
    expect(r.headers["cache-control"]).toBe("no-store");
    expect(r.headers["content-security-policy"]).toContain("default-src 'none'");
  });

  it("refuses a wrong password, then everyone after 5 (Q156)", async () => {
    const browser = new Browser();
    const page = await toLogin(browser);
    for (let i = 1; i <= MAX_GUESSES; i++) {
      const r = await browser.go(page, { password: `wrong ${String(i)}`, action: "connect" });
      expect(r.status).toBe(401);
      expect(r.body).toContain(i < MAX_GUESSES ? "Wrong password" : "Try again in 15 minutes");
    }
    const other = new Browser();
    const r = await other.go(await toLogin(other), { password: PASSWORD, action: "connect" });
    expect(r.status).toBe(429);
    expect(logs).toContain("blocked");
  });

  it("keeps an existing login working while new ones are blocked", async () => {
    const { json } = await swap(await getCode());
    const browser = new Browser();
    const page = await toLogin(browser);
    for (let i = 0; i < MAX_GUESSES; i++) await browser.go(page, { password: "x" });
    expect((await tools(json.access_token)).status).toBe(200);
    expect((await refresh(json.refresh_token)).status).toBe(200);
  });

  it("starts at read only, and keeps the choice after a wrong password (Q157)", async () => {
    const browser = new Browser();
    const page = await toLogin(browser);
    expect((await browser.go(page)).body).toContain('value="read" checked');
    const r = await browser.go(page, { password: "wrong", access: "write", action: "connect" });
    expect(r.body).toContain('value="write" checked');
    expect(r.body).not.toContain('value="read" checked');
  });

  it("can be cancelled", async () => {
    const browser = new Browser();
    const r = await browser.go(await toLogin(browser), { action: "cancel" });
    const back = new URL(location(await browser.go(location(r))));
    expect(back.searchParams.get("error")).toBe("access_denied");
    expect(back.searchParams.has("code")).toBe(false);
  });

  it("works only in the browser that started, and only once", async () => {
    const browser = new Browser();
    const page = await toLogin(browser);
    const form = { password: PASSWORD, action: "connect" };
    expect((await new Browser().go(page, form)).status).toBe(400);
    const evil = await browser.go(page, form, { Origin: "https://evil.example" });
    expect(evil.status).toBe(403);
    const ok = await browser.go(page, form, { Origin: BASE });
    await browser.go(location(ok));
    expect((await browser.go(page, form)).status).toBe(400);
  });

  it("ignores a form that is too big", async () => {
    const browser = new Browser();
    const page = await toLogin(browser);
    const r = await browser.go(page, { password: "x".repeat(10_000), action: "connect" });
    expect(r.status).toBe(401);
  });
});

describe("only Claude (R-AUTH-12)", () => {
  it.each([
    { client_id: "someone-else" },
    { client_id: undefined },
    { redirect_uri: "https://evil.example/callback" },
    { redirect_uri: `${CLAUDE_REDIRECT}/x` },
    { redirect_uri: "http://claude.ai/api/mcp/auth_callback" },
  ])("shows no login page and redirects nowhere for %o", async (change) => {
    const r = await new Browser().go(authorizeUrl(change));
    expect(r.status).toBe(400);
    expect(r.headers.location).toBeUndefined();
    expect(r.body).not.toContain('name="password"');
    expect(r.body).not.toContain("evil.example");
  });

  it.each([
    [{ code_challenge: undefined, code_challenge_method: undefined }, "invalid_request"],
    [{ code_challenge_method: "plain" }, "invalid_request"],
    [{ resource: "https://other.example/mcp" }, "invalid_target"],
    [{ response_type: "token" }, "unsupported_response_type"],
  ])("refuses %o", async (change, error) => {
    const r = await new Browser().go(authorizeUrl(change));
    const target = new URL(location(r));
    expect(target.origin + target.pathname).toBe(CLAUDE_REDIRECT);
    expect(target.search + target.hash).toContain(`error=${error}`);
  });

  it.each([
    [{ client_secret: "wrong" }, "invalid_client"],
    [{ client_secret: "" }, "invalid_client"],
    [{ client_id: "someone-else" }, "invalid_client"],
    [{ code_verifier: randomBytes(32).toString("base64url") }, "invalid_grant"],
    [{ redirect_uri: "https://evil.example/callback" }, "invalid_grant"],
    [{ resource: "https://other.example/mcp" }, "invalid_target"],
  ])("gives no token for %o", async (change, error) => {
    const { status, json } = await swap(await getCode(), change);
    expect(status).toBeGreaterThanOrEqual(400);
    expect(json.error).toBe(error);
    expect(json.access_token).toBeUndefined();
  });

  it("offers nothing else", async () => {
    for (const p of [
      "/reg",
      "/register",
      "/me",
      "/session/end",
      "/jwks",
      "/request",
      "/device/auth",
    ])
      for (const method of ["GET", "POST"]) expect((await send(p, { method })).status).toBe(404);
    expect((await send(authorizeUrl(), { method: "POST" })).status).toBe(405);
    expect((await send("/token")).status).toBe(405);
  });
});

describe("one login at a time (Q158)", () => {
  it("ends the earlier login once Claude has the new one, and not before", async () => {
    const old = (await swap(await getCode({}, "write"))).json;
    const unused = await getCode({}, "write");

    const browser = new Browser();
    const page = await toLogin(browser);
    await browser.go(page, { password: "wrong", action: "connect" });
    await browser.go(page, { action: "cancel" });
    const code = await getCode();
    expect((await tools(old.access_token)).status).toBe(200);
    const renewed = (await refresh(old.refresh_token)).json;

    const { json } = await swap(code);
    for (const t of [old, renewed]) {
      expect((await tools(t.access_token)).status).toBe(401);
      expect((await refresh(t.refresh_token)).json.error).toBe("invalid_grant");
    }
    expect((await swap(unused)).json.error).toBe("invalid_grant");
    expect((await tools(json.access_token)).status).toBe(200);
    expect((await refresh(json.refresh_token)).status).toBe(200);
  });

  it("an access token without its login is refused", async () => {
    const { json } = await swap(await getCode());
    const found = await store.adapter("AccessToken").find(json.access_token);
    await store.adapter("Grant").destroy(found?.grantId ?? "");
    expect((await tools(json.access_token)).status).toBe(401);
  });
});

describe("tokens (R-AUTH-03, Q153)", () => {
  it("a code works once, and using it again ends the login", async () => {
    const code = await getCode();
    const { json } = await swap(code);
    expect((await swap(code)).json.error).toBe("invalid_grant");
    expect((await tools(json.access_token)).status).toBe(401);
    expect((await refresh(json.refresh_token)).status).toBe(400);
  });

  it("a refresh token is replaced, and using an old one ends the login", async () => {
    const first = (await swap(await getCode())).json;
    const second = (await refresh(first.refresh_token)).json;
    expect(second.scope).toBe("read");
    expect(second.refresh_token).not.toBe(first.refresh_token);
    expect((await tools(second.access_token)).status).toBe(200);

    expect((await refresh(first.refresh_token)).json.error).toBe("invalid_grant");
    expect((await tools(second.access_token)).status).toBe(401);
    expect((await refresh(second.refresh_token)).json.error).toBe("invalid_grant");
  });

  it("one refresh token used twice at once gives at most one new one", async () => {
    const { json } = await swap(await getCode());
    const both = await Promise.all([refresh(json.refresh_token), refresh(json.refresh_token)]);
    expect(both.filter((r) => r.status === 200).length).toBeLessThanOrEqual(1);
  });

  it("can't be widened by asking for more on refresh", async () => {
    const { json } = await swap(await getCode());
    const asked = { grant_type: "refresh_token", refresh_token: json.refresh_token };
    expect((await token({ ...asked, scope: "read write" })).json.error).toBe("invalid_scope");
  });

  it("an access token ends after an hour; refreshing works for 30 days from the last use", async () => {
    const start = Date.now();
    vi.useFakeTimers({ toFake: ["Date"], now: start });
    let { json } = await swap(await getCode());
    vi.setSystemTime(start + 3_599_000);
    expect((await tools(json.access_token)).status).toBe(200);
    vi.setSystemTime(start + 3_601_000);
    expect((await tools(json.access_token)).status).toBe(401);

    let now = start;
    for (let i = 0; i < 4; i++) {
      now += 29 * DAY; // well past 30 days in all
      vi.setSystemTime(now);
      const r = await refresh(json.refresh_token);
      expect(r.status).toBe(200);
      json = r.json;
    }
    expect((await tools(json.access_token)).status).toBe(200);
    vi.setSystemTime(now + 31 * DAY);
    expect((await refresh(json.refresh_token)).json.error).toBe("invalid_grant");
  });

  it("survives a restart, in a file only the user can read", async () => {
    const { json } = await swap(await getCode());
    stop();
    await start();
    expect((await tools(json.access_token)).status).toBe(200);
    expect((await refresh(json.refresh_token)).status).toBe(200);
    const file = path.join(dir, "auth/oauth.sqlite");
    expect((await stat(file)).mode & 0o777).toBe(0o600);
    expect((await stat(path.dirname(file))).mode & 0o777).toBe(0o700);
  });

  it("other strings from the login aren't access tokens", async () => {
    const code = await getCode();
    expect((await tools(code)).status).toBe(401);
    const { json } = await swap(code);
    expect((await tools(json.refresh_token)).status).toBe(401);
  });
});
