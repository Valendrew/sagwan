// The whole of Sagwan over real HTTP, called by the official MCP client: a scripted sync.log
// stands in for `ob`, a bare repository for GitHub.
import {
  appendFile,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createHash } from "node:crypto";
import { request } from "node:http";
import type { AddressInfo } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { Client, StreamableHTTPClientTransport } from "@modelcontextprotocol/client";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { startApp, type App } from "./app.js";
import { hashPassword } from "./auth/password.js";
import { CLAUDE_REDIRECT } from "./auth/server.js";
import { parseEnv } from "./config/index.js";
import { FormatStore } from "./formats/store.js";
import type { Logger } from "./log.js";
import type { SaveReceipt } from "./receipts/index.js";
import { gitEnv, runGit } from "./writers/github.js";

const TOKEN = "test-token-test-token-test-token-test";
const CONFIG = `sources:
  vault: { type: obsidian }
  repo: { type: github, owner: someone, repo: scratch, branch: main }
destinations:
  - { source: vault, file: Notes/Tasks.md }
  - { source: repo, file: backlog.md }
`;
const VAULT = "vault:Notes/Tasks.md";
const REPO = "repo:backlog.md";
const START = "## Work\n- [ ] Fix CI\n- [x] Old\n\n### Deep\n\n## Home\n";

let dir: string;
let app: App;
let url: URL;
let logs: string;
const clients: Client[] = [];
const write = (msg: string, fields?: unknown): void => {
  logs += JSON.stringify([msg, fields], (_, v: unknown) => (v instanceof Error ? v.message : v));
};
const logger: Logger = { info: write, warn: write, error: write };
const note = (): string => path.join(dir, "data/sources/vault/Notes/Tasks.md");
const origin = (): string => path.join(dir, "origin.git");
const syncLog = (): string => path.join(dir, "data/obsidian-headless/sync/id/sync.log");
const stamp = (ago = 0): string => `[${new Date(Date.now() - ago).toISOString()}] `;

async function git(cwd: string, ...args: string[]): Promise<string> {
  const r = await runGit(cwd, args, gitEnv(undefined));
  if (r.code !== 0) throw new Error(r.stderr);
  return r.stdout;
}

/** Someone edits the repository on GitHub. */
async function editOnGitHub(change: (text: string) => string): Promise<void> {
  const seed = path.join(dir, "seed");
  await git(seed, "pull", "-q", "--ff-only", "origin", "main");
  const file = path.join(seed, "backlog.md");
  await writeFile(file, change(await readFile(file, "utf8")));
  await git(seed, "commit", "-q", "-am", "edit");
  await git(seed, "push", "-q", "origin", "HEAD:main");
}

async function start(env: Record<string, string> = {}): Promise<void> {
  app = await startApp({
    env: parseEnv({
      SAGWAN_DATA_DIR: path.join(dir, "data"),
      SAGWAN_CONFIG: path.join(dir, "config/sagwan.yaml"),
      SAGWAN_BEARER_TOKEN: TOKEN,
      SAGWAN_GITHUB_TOKEN: "ghp_test",
      ...env,
    }),
    logger,
    quietMs: 0,
    remoteUrl: origin,
  });
  await new Promise<void>((resolve) => app.http.listen(0, "127.0.0.1", resolve));
  url = new URL(`http://127.0.0.1:${String((app.http.address() as AddressInfo).port)}/mcp`);
}

async function connect(modern = true, token = TOKEN): Promise<Client> {
  const client = new Client(
    { name: "test-client", version: "0.0.0" },
    modern ? { versionNegotiation: { mode: { pin: "2026-07-28" } } } : {},
  );
  clients.push(client);
  const headers = { Authorization: `Bearer ${token}` };
  await client.connect(new StreamableHTTPClientTransport(url, { requestInit: { headers } }));
  return client;
}

interface Reply {
  text: string;
  isError: boolean;
  data: Record<string, unknown> | undefined;
}

async function call(name: string, args: Record<string, unknown> = {}, client?: Client) {
  const r = await (client ?? (await connect())).callTool({ name, arguments: args });
  const [c] = r.content as { type: string; text: string }[];
  return { text: c?.text ?? "", isError: r.isError === true, data: r.structuredContent } as Reply;
}

beforeEach(async () => {
  logs = "";
  dir = await mkdtemp(path.join(tmpdir(), "sagwan-app-"));
  for (const d of ["config", path.dirname(note()), path.dirname(syncLog())])
    await mkdir(path.resolve(dir, d), { recursive: true });
  await writeFile(path.join(dir, "config/sagwan.yaml"), CONFIG);
  await writeFile(note(), START);
  await writeFile(
    syncLog(),
    `${stamp()}Starting sync:\n${stamp()}  Location: ${path.join(dir, "data/sources/vault")}\n${stamp()}Fully synced\n`,
  );
  const seed = path.join(dir, "seed");
  await git(dir, "init", "-q", "--bare", "-b", "main", origin());
  await git(dir, "clone", "-q", origin(), seed);
  await git(seed, "checkout", "-q", "-b", "main");
  await writeFile(path.join(seed, "backlog.md"), START);
  await git(seed, "add", ".");
  await git(seed, "commit", "-q", "-m", "seed");
  await git(seed, "push", "-q", "origin", "main");
});

afterEach(async () => {
  vi.useRealTimers();
  for (const c of clients.splice(0)) await c.close();
  await app.close();
  expect(logs).not.toContain(TOKEN);
  await rm(dir, { recursive: true, force: true });
});

describe("the endpoint (R-MCP-01, R-MCP-02, R-AUTH-01)", () => {
  beforeEach(() => start());

  it.each([true, false])("serves both protocol eras (2026: %s)", async (modern) => {
    const client = await connect(modern);
    expect(client.getProtocolEra()).toBe(modern ? "modern" : "legacy");
    const { tools } = await client.listTools();
    expect(tools.map((t) => t.name).sort()).toEqual([
      "list_items",
      "read",
      "receipts",
      "save",
      "undo",
    ]);
    const r = await call("save", { file: VAULT, items: ["A"], agent: "Tester" }, client);
    const receipt = await savedReceipt(r);
    expect(receipt.provenance).toMatchObject({
      auth: "bearer",
      agent: "Tester",
      ip: "127.0.0.1",
    });
  });

  /** A hand-made request, to set headers `fetch` won't. */
  const status = (headers: Record<string, string>, pathname = "/mcp") =>
    new Promise<number>((resolve, reject) => {
      const req = request(new URL(pathname, url), { method: "POST", headers }, (res) => {
        res.resume();
        resolve(res.statusCode ?? 0);
      });
      req.on("error", reject);
      req.end("{}");
    });
  const auth = { Authorization: `Bearer ${TOKEN}` };

  it("refuses a missing or wrong token, on every request", async () => {
    expect(await status({})).toBe(401);
    expect(await status({ Authorization: "Bearer wrong" })).toBe(401);
    await expect(connect(true, "wrong")).rejects.toThrow();
    expect(await status(auth)).not.toBe(401);
    expect(await status({})).toBe(401);
  });

  it("refuses another Host or Origin, even with the token", async () => {
    expect(await status({ ...auth, Host: "evil.example" })).toBe(403);
    expect(await status({ ...auth, Origin: "https://evil.example" })).toBe(403);
  });

  it("has no other path", async () => {
    for (const p of ["/", "/mcp2", "/mcp/x", "/healthz/x"]) expect(await status(auth, p)).toBe(404);
  });
});

describe("/healthz (R-DEP-04, Q143)", () => {
  const health = async (headers: Record<string, string> = {}) => {
    const res = await fetch(new URL("/healthz", url), { headers });
    return { code: res.status, body: await res.json() };
  };
  const auth = { Authorization: `Bearer ${TOKEN}` };

  it("says ready, with each vault's sync only for the token", async () => {
    await start();
    expect(await health()).toEqual({ code: 200, body: { state: "ready" } });
    expect(await health({ Authorization: "Bearer wrong" })).toEqual(await health());
    expect(await health(auth)).toEqual({
      code: 200,
      body: { state: "ready", sync: { vault: { state: "ok" } } },
    });
  });

  it("gives the reasons of a block only for the token", async () => {
    await rm(note());
    await start();
    expect(await health()).toEqual({ code: 503, body: { state: "blocked" } });
    const { code, body } = await health(auth);
    expect(code).toBe(503);
    expect(body).toMatchObject({
      state: "blocked",
      reasons: [expect.stringContaining(`${VAULT} is missing`)],
    });
  });

  it("says starting before the first sync", async () => {
    await rm(syncLog());
    await start();
    expect(await health()).toEqual({ code: 503, body: { state: "starting" } });
    expect((await health(auth)).body).toMatchObject({ sync: { vault: { state: "starting" } } });
  });

  it("only reads, and only for this PC", async () => {
    await start();
    const post = await fetch(new URL("/healthz", url), { method: "POST" });
    expect(post.status).toBe(405);
    expect((await health({ Origin: "https://evil.example" })).code).toBe(403);
  });
});

describe("the public port (R-AUTH-13, Q150)", () => {
  const post = (server: App["http"], token: string, host?: string) =>
    new Promise<number>((resolve, reject) => {
      const req = request(
        {
          host: "127.0.0.1",
          port: (server.address() as AddressInfo).port,
          path: "/mcp",
          method: "POST",
          headers: {
            Authorization: `Bearer ${token}`,
            ...(host === undefined ? {} : { Host: host }),
          },
        },
        (res) => {
          res.resume();
          resolve(res.statusCode ?? 0);
        },
      );
      req.on("error", reject);
      req.end("{}");
    });

  it("is closed without a public address", async () => {
    await start();
    expect(app.publicHttp).toBeUndefined();
  });

  it("refuses the static token, which still works on the local port", async () => {
    await start({ SAGWAN_PUBLIC_URL: "https://sagwan.example.ts.net" });
    const { publicHttp } = app;
    if (!publicHttp) throw new Error("no public port");
    await new Promise<void>((resolve) => publicHttp.listen(0, "127.0.0.1", resolve));
    expect(await post(publicHttp, TOKEN, "sagwan.example.ts.net")).toBe(401);
    expect(await post(publicHttp, TOKEN, "localhost")).toBe(403);
    expect(await post(app.http, TOKEN)).not.toBe(401);
    expect(await post(app.http, TOKEN, "sagwan.example.ts.net")).toBe(403);
    await app.close();
    expect(publicHttp.listening).toBe(false);
  });

  it("won't start with Claude's login half set up", async () => {
    await start(); // for afterEach
    const env = { SAGWAN_BEARER_TOKEN: TOKEN, SAGWAN_DATA_DIR: dir, SAGWAN_OAUTH_CLIENT_ID: "id" };
    await expect(startApp({ env: parseEnv(env), logger })).rejects.toThrow("set all or none");
    const all = {
      ...env,
      SAGWAN_OAUTH_CLIENT_SECRET: "secret",
      SAGWAN_SIGNING_KEY: "key",
      SAGWAN_LOGIN_PASSWORD_HASH: "my password",
    };
    const wrong = startApp({ env: parseEnv(all), logger });
    await expect(wrong).rejects.toThrow("not a hash made by Sagwan");
  });

  it("saves for a Claude login, and the receipt says so (R-PRV-01)", async () => {
    const host = "sagwan.example.ts.net";
    const base = `https://${host}`;
    await start({
      SAGWAN_PUBLIC_URL: base,
      SAGWAN_OAUTH_CLIENT_ID: "test-id",
      SAGWAN_OAUTH_CLIENT_SECRET: "test-secret",
      SAGWAN_SIGNING_KEY: "test-key",
      SAGWAN_LOGIN_PASSWORD_HASH: await hashPassword("test password"),
    });
    const { publicHttp } = app;
    if (!publicHttp) throw new Error("no public port");
    await new Promise<void>((resolve) => publicHttp.listen(0, "127.0.0.1", resolve));
    const { port } = publicHttp.address() as AddressInfo;

    const cookies = new Map<string, string>();
    const send = (pathname: string, body?: string, headers: Record<string, string> = {}) =>
      new Promise<{ location: string; body: string }>((resolve, reject) => {
        const cookie = [...cookies].map(([k, v]) => `${k}=${v}`).join("; ");
        const type = { "Content-Type": "application/x-www-form-urlencoded" };
        const req = request(
          {
            host: "127.0.0.1",
            port,
            path: pathname.replace(base, ""),
            method: body === undefined ? "GET" : "POST",
            headers: { Host: host, Cookie: cookie, ...(body ? type : {}), ...headers },
          },
          (res) => {
            for (const c of res.headers["set-cookie"] ?? []) {
              const [, name = "", value = ""] = /^([^=]+)=([^;]*)/.exec(c) ?? [];
              cookies.set(name, value);
            }
            let text = "";
            res.setEncoding("utf8").on("data", (d: string) => (text += d));
            res.on("end", () => {
              resolve({ location: res.headers.location ?? "", body: text });
            });
          },
        );
        req.on("error", reject);
        req.end(body);
      });
    const form = (o: Record<string, string>) => new URLSearchParams(o).toString();

    const verifier = "v".repeat(43);
    const client = { client_id: "test-id", redirect_uri: CLAUDE_REDIRECT, resource: `${base}/mcp` };
    const asked = await send(
      `/authorize?${form({
        ...client,
        response_type: "code",
        code_challenge: createHash("sha256").update(verifier).digest("base64url"),
        code_challenge_method: "S256",
      })}`,
    );
    const answer = form({ password: "test password", access: "write", action: "connect" });
    const back = await send((await send(asked.location, answer)).location);
    const swapped = await send(
      "/token",
      form({
        ...client,
        grant_type: "authorization_code",
        client_secret: "test-secret",
        code: new URL(back.location).searchParams.get("code") ?? "",
        code_verifier: verifier,
      }),
    );
    const { access_token } = JSON.parse(swapped.body) as { access_token: string };

    const params = { name: "save", arguments: { file: VAULT, items: ["A"], agent: "Claude" } };
    const r = await send(
      "/mcp",
      JSON.stringify({ jsonrpc: "2.0", id: 1, method: "tools/call", params }),
      {
        "Content-Type": "application/json",
        Accept: "application/json, text/event-stream",
        Authorization: `Bearer ${access_token}`,
      },
    );
    const [, id] = /"receipt_id":"([^"]+)"/.exec(r.body) ?? [];
    const receipt = await savedReceipt({ text: r.body, isError: false, data: { receipt_id: id } });
    expect(receipt.provenance).toMatchObject({
      auth: "oauth",
      oauthClient: "claude",
      agent: "Claude",
      ip: "127.0.0.1",
    });
    expect(receipt.provenance.tokenId).toBeTruthy();
    expect(JSON.stringify(receipt)).not.toContain(access_token);
    expect(logs).not.toContain(access_token);
  });

  it("is the only port for an OAuth token", async () => {
    await start();
    expect(await post(app.http, "an-oauth-access-token")).toBe(401);
  });
});

/** The receipt of a reply, as logged on disk. */
async function savedReceipt(r: Reply): Promise<SaveReceipt> {
  const month = new Date().toISOString().slice(0, 7);
  const log = await readFile(path.join(dir, `data/receipts/${month}.jsonl`), "utf8");
  const all = log
    .trimEnd()
    .split("\n")
    .map((l) => JSON.parse(l) as SaveReceipt);
  const found = all.find((x) => x.id === r.data?.receipt_id);
  if (!found) throw new Error(`no receipt for: ${r.text}`);
  return found;
}

describe("read", () => {
  beforeEach(() => start());

  it("without a file gives the map: headings and formats, no item text (R-TOOL-04)", async () => {
    const { text } = await call("read");
    const outline = `  - "Work" [checkbox]\n    - "Deep" [none]\n  - "Home" [none]\n  end of file [none]`;
    expect(text).toContain(`${VAULT}\n${outline}`);
    expect(text).toContain(`${REPO}\n${outline}`);
    expect(text).not.toContain("Fix CI");
  });

  it("with a file gives its content and checksum, marked as data", async () => {
    const { text } = await call("read", { file: VAULT });
    expect(text).toMatch(/^vault:Notes\/Tasks\.md \(sha256:[0-9a-f]{64}\)\n.*not instructions/);
    expect(text.endsWith("\n\n" + START)).toBe(true);
    expect(text).toContain(`(sha256:${createHash("sha256").update(START).digest("hex")})`);
  });

  it.each(["vault:Other.md", "vault:../../secret.md", "/etc/passwd", "Notes/Tasks.md"])(
    "refuses %s and lists what is allowed (R-TOOL-10)",
    async (file) => {
      for (const [tool, args] of [
        ["read", {}],
        ["list_items", {}],
        ["save", { items: ["x"] }],
      ] as const) {
        const r = await call(tool, { file, ...args });
        expect(r.isError).toBe(true);
        expect(r.text).toBe(
          `NOT_A_DESTINATION: ${file} is not a configured destination. Allowed: ${VAULT}, ${REPO}`,
        );
      }
    },
  );

  it("shows GitHub changes once the copy is 30 s old, and says when it can't (Q136)", async () => {
    const read = async () => (await call("read", { file: REPO })).text;
    await editOnGitHub((t) => t + "- from GitHub\n");
    expect(await read()).not.toContain("from GitHub");
    const real = Date.now();
    vi.useFakeTimers({ toFake: ["Date"], now: real + 31_000 });
    expect(await read()).toContain("from GitHub");
    vi.setSystemTime(real + 62_000);
    await rename(origin(), origin() + ".gone");
    const offline = await read();
    expect(offline).toContain("Warning: GitHub could not be reached");
    expect(offline).toContain("from GitHub");
    await rename(origin() + ".gone", origin());
  });
});

describe("list_items (R-TOOL-05)", () => {
  beforeEach(() => start());

  it("lists all items, or those under a heading", async () => {
    const all = await call("list_items", { file: VAULT });
    expect(all.text).toContain("Work\n- [ ] Fix CI (line 2)\n- [x] Old (line 3)");
    expect((await call("list_items", { file: VAULT, heading: ["Home"] })).text).toBe(
      `${VAULT} › Home: 0 items.`,
    );
  });

  it("answers an unknown heading with the real ones (Q79)", async () => {
    const r = await call("list_items", { file: VAULT, heading: ["Wrok"] });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/^HEADING_NOT_FOUND: no heading Wrok.*## Work\n {2}### Deep\n## Home/s);
  });
});

describe.each([VAULT, REPO])("save, undo and receipts on %s", (file) => {
  beforeEach(() => start());
  const content = async (): Promise<string> =>
    file === VAULT ? readFile(note(), "utf8") : git(origin(), "show", "main:backlog.md");

  it("saves, shows the receipt, and takes it back (R-TOOL-01, R-TOOL-09)", async () => {
    const s = await call("save", { file, heading: ["Work"], items: ["A", "B"], agent: "Codex" });
    const id = String(s.data?.receipt_id);
    expect(s.text).toContain(`Saved 2 items to ${file} › Work (receipt ${id}).`);
    expect(s.data).toMatchObject({
      op: "save",
      file,
      heading: ["Work"],
      changed: true,
      delivery: file === VAULT ? "unverified" : "confirmed",
    });
    expect(await content()).toContain(`- [x] Old\n- [ ] A\n- [ ] B\n`);

    const listed = await call("receipts");
    expect(listed.text).toContain(`- "A": there\n- "B": there`);
    expect(listed.text).toContain(` · by "Codex" · save to ${file}`);

    const u = await call("undo", { receipt_id: id });
    expect(u.text).toContain(`Undid receipt ${id}`);
    expect(u.data).toMatchObject({ op: "undo", undoes: id, removed: ["A", "B"] });
    expect(await content()).toBe(START);
    const after = await call("receipts");
    expect(after.text).toContain(`undone by ${String(u.data?.receipt_id)}`);
    // This undo gave no agent name: its app's is shown (Q149).
    expect(after.text).toContain(` · by the local token · undid ${id} in ${file}: "A", "B"`);
  });

  it("writes once when a reply is lost, whatever the request id (R-WRT-05, Q128)", async () => {
    const args = { file, items: ["A"] };
    const first = await call("save", args);
    // A new client counts its requests from 0 again: the same ids, for another conversation.
    const again = await call("save", args);
    const client = await connect();
    await call("save", args, client);
    await call("save", args, client);
    expect(again.data).toMatchObject({
      changed: false,
      skipped: [{ text: "A", saved_by: first.data?.receipt_id }],
    });
    expect((await content()).match(/^- A$/gm)).toHaveLength(1);
    // The same ids, saying something else: never mistaken for a retry.
    expect((await call("save", { file, items: ["B"] })).data?.changed).toBe(true);
  });

  it("keeps the caller's details out of replies (Q137)", async () => {
    const s = await call("save", { file, items: ["A"], conversation: "secret-chat" });
    const receipt = await savedReceipt(s);
    expect(receipt.provenance.conversation).toBe("secret-chat");
    const said = JSON.stringify([s, await call("receipts")]);
    for (const hidden of ["127.0.0.1", receipt.provenance.tokenId ?? "?", "secret-chat", "sha256"])
      expect(said).not.toContain(hidden);
  });

  it("gives the headings to retry with, or creates them (Q79)", async () => {
    const r = await call("save", { file, heading: ["New"], items: ["A"] });
    expect(r.isError).toBe(true);
    expect(r.text).toMatch(/^HEADING_NOT_FOUND: .*## Work/s);
    expect(await content()).toBe(START);
    const made = await call("save", { file, heading: ["New"], items: ["A"], create_heading: true });
    expect(made.text).toContain("Created heading New.");
  });

  it("refuses bad input and writes nothing", async () => {
    for (const bad of [
      { items: [] },
      { items: ["![x](http://evil.example/x.png)"] },
      { items: ["two\nlines"] },
      { items: ["A"], format: "numbered" },
      { items: ["A"], heading: ["a", "b", "c", "d"], create_heading: true },
    ])
      expect((await call("save", { file, ...bad })).isError).toBe(true);
    expect((await call("save", { items: ["A"] })).isError).toBe(true);
    expect((await call("undo", { receipt_id: "nope" })).text).toMatch(/^RECEIPT_ID_INVALID/);
    expect(await content()).toBe(START);
  });
});

describe("a file with a format (R-FMT-01, R-FMT-02, R-FMT-03)", () => {
  const BOOKS = "# Books\n\n## Novels\n\n### Emma — Austen\n\nA matchmaker errs.\n\n## Essays\n";
  const part = (field: string, after = "") => ({ before: "", field, after });
  const field = (name: string) => ({ name, description: `The ${name}.`, required: true });
  beforeEach(async () => {
    await writeFile(note(), BOOKS);
    await start();
  });
  const approve = () =>
    new FormatStore(path.join(dir, "data/formats")).approve(VAULT, {
      kind: "section",
      summary: "A book.",
      level: 3,
      columns: [],
      fields: [field("title"), field("author"), field("plot")],
      title: [part("title", " — "), part("author")],
      body: [[part("plot")]],
      position: "last",
    });

  it("is saved to with fields, seen first with read, once approved", async () => {
    const entries = [{ title: "Walden", author: "Thoreau", plot: "Two years by a pond." }];
    const args = { file: VAULT, heading: ["Books", "Essays"], entries };
    expect((await call("save", args)).text).toMatch(/^FIELDS_INVALID: .* has no format/);
    await approve();

    const map = (await call("read")).text;
    expect(map).toContain(
      `${VAULT}\n  - "Books"\n    - "Novels"\n    - "Essays"\n  Has a format: before saving here`,
    );
    expect(map).not.toContain("Emma");
    const fields = (await call("read", { file: VAULT, fields: true })).text;
    expect(fields).toContain("- title: The title.\n- author: The author.\n- plot: The plot.");
    expect(fields).toContain('- ["Books","Novels"]');
    expect(fields).toContain("Don't reuse the examples' sentences");
    expect(fields).toContain('{"title":"Emma","author":"Austen","plot":"A matchmaker errs."}');
    expect((await call("read", { file: REPO, fields: true })).text).toContain("No format");

    const wrong = await call("save", { file: VAULT, items: ["Walden"] });
    expect(wrong.text).toMatch(/^FIELDS_INVALID: .*`entries`/);
    const missing = await call("save", { ...args, entries: [{ title: "Walden" }] });
    expect(missing.text).toMatch(/^FIELDS_INVALID: missing author, plot/);

    const s = await call("save", args);
    expect(s.text).toContain(`Saved 1 item to ${VAULT} › Books › Essays`);
    expect(await readFile(note(), "utf8")).toBe(
      BOOKS + "\n### Walden — Thoreau\n\nTwo years by a pond.\n",
    );
    expect((await call("receipts")).text).toContain('- "### Walden — Thoreau": there');
    await call("undo", { receipt_id: s.data?.receipt_id });
    expect(await readFile(note(), "utf8")).toBe(BOOKS);
  });
});

it("receipts says what is missing, for a vault edited by hand (Q135)", async () => {
  await start();
  await call("save", { file: VAULT, items: ["A", "B", "C"], format: "checkbox" });
  const text = await readFile(note(), "utf8");
  await writeFile(note(), text.replace("- [ ] B", "- [x] B").replace(/^.*\] C\n/m, ""));
  expect((await call("receipts")).text).toContain(`- "A": there\n- "B": missing\n- "C": missing`);
});

describe("when Sagwan can't serve", () => {
  const tools: [string, Record<string, unknown>][] = [
    ["read", {}],
    ["list_items", { file: REPO }],
    ["receipts", {}],
    ["save", { file: REPO, items: ["A"] }],
    ["undo", { receipt_id: "x" }],
  ];

  it("every call says it is starting until the first sync is done (R-WRT-09)", async () => {
    await writeFile(syncLog(), "");
    await start();
    for (const [tool, args] of tools) {
      const r = await call(tool, args);
      expect([r.isError, r.text]).toEqual([true, "STARTING: vault: vault still syncing"]);
    }
    await appendFile(
      syncLog(),
      `${stamp()}  Location: ${path.join(dir, "data/sources/vault")}\n${stamp()}Fully synced\n`,
    );
    await vi.waitFor(async () => {
      expect((await call("read")).isError).toBe(false);
    });
  });

  it("every call says what is missing (R-CFG-07)", async () => {
    await rm(note());
    await start();
    for (const [tool, args] of tools)
      expect((await call(tool, args)).text).toBe(
        `BLOCKED: ${VAULT} is missing; create it, or remove it from sagwan.yaml`,
      );
  });

  it("warns when sync has stalled, and still saves (Q134)", async () => {
    await start();
    await call("read");
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 10 * 60_000 });
    const s = await call("save", { file: VAULT, items: ["A"] });
    expect(s.data).toMatchObject({ changed: true, sync: "stalled" });
    expect(s.text).toContain("Warning: no sync progress for 10 min");
    expect((await call("list_items", { file: VAULT })).text).toContain("no sync progress");
  });

  it("starts without GitHub, and recovers when it is back (Q123)", async () => {
    await rename(origin(), origin() + ".gone");
    await start();
    const map = await call("read");
    expect(map.text).toContain(`${REPO}\n  Cannot be read: git clone failed`);
    expect(map.text).toContain(`${VAULT}\n  - "Work"`);
    await rename(origin() + ".gone", origin());
    expect((await call("save", { file: REPO, items: ["A"] })).data?.changed).toBe(true);
  });
});

it("reads its copy after a restart without GitHub (Q136)", async () => {
  await start();
  await app.close();
  // As a crash in the middle of a write would leave it.
  await writeFile(path.join(dir, "data/sources/repo/backlog.md"), "half-written");
  await rename(origin(), origin() + ".gone");
  await start();
  const { text, isError } = await call("read", { file: REPO });
  expect(isError).toBe(false);
  expect(text).toContain("Warning: GitHub could not be reached");
  expect(text.endsWith(START)).toBe(true);
  // A write needs GitHub itself.
  expect((await call("save", { file: REPO, items: ["A"] })).text).toMatch(/^GIT_FAILED/);
  await rename(origin() + ".gone", origin());
  expect((await call("read", { file: REPO })).text).not.toContain("Warning");
});

describe("the parts are wired together", () => {
  beforeEach(() => start());
  const log = (...lines: string[]) =>
    appendFile(syncLog(), lines.map((l) => `${stamp()}${l}\n`).join(""));

  it("doesn't write a note ob is downloading (Q134)", async () => {
    await log("Downloading Notes/Tasks.md");
    const r = await call("save", { file: VAULT, items: ["A"] });
    expect(r.text).toMatch(/^CONFLICT/);
    expect(await readFile(note(), "utf8")).toBe(START);
  });

  it("says when ob failed to merge the note (Q135)", async () => {
    await log("Merging conflicted file Notes/Tasks.md", "Merge failed. Error: x", "Fully synced");
    await vi.waitFor(async () => {
      expect((await call("read", { file: VAULT })).text).toMatch(/Warning: .*merge/i);
    });
  });

  it("a note missing while sync is under way is SYNC_PENDING (Q95)", async () => {
    await log("Disconnected from server");
    await new Promise((r) => setTimeout(r, 200));
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 10 * 60_000 });
    await rm(note());
    expect((await call("read", { file: VAULT })).text).toMatch(/^SYNC_PENDING/);
  });

  it("uses a changed sagwan.yaml without a restart", async () => {
    await writeFile(path.join(path.dirname(note()), "Ideas.md"), "- idea\n");
    await writeFile(
      path.join(dir, "config/sagwan.yaml"),
      CONFIG + "  - { source: vault, file: Notes/Ideas.md }\n",
    );
    await vi.waitFor(
      async () => {
        expect((await call("read", { file: "vault:Notes/Ideas.md" })).text).toContain("- idea");
      },
      { timeout: 4000, interval: 100 },
    );
  });

  it("refuses to read a link in a repository (R-WRT-04)", async () => {
    const seed = path.join(dir, "seed");
    await rm(path.join(seed, "backlog.md"));
    await symlink("/etc/passwd", path.join(seed, "backlog.md"));
    await git(seed, "commit", "-q", "-am", "link");
    await git(seed, "push", "-q", "origin", "HEAD:main");
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 31_000 });
    expect((await call("read", { file: REPO })).text).toMatch(/^SYMLINK/);
  });

  it("counts a push as fresh (Q136)", async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: Date.now() + 31_000 });
    await call("save", { file: REPO, items: ["A"] });
    await rename(origin(), origin() + ".gone");
    expect((await call("read", { file: REPO })).text).not.toContain("Warning");
  });
});

it("hides and refuses the write tools in read-only mode (R-WRT-07)", async () => {
  await start({ SAGWAN_READ_ONLY: "true" });
  const client = await connect();
  const { tools } = await client.listTools();
  expect(tools.map((t) => t.name).sort()).toEqual(["list_items", "read", "receipts"]);
  for (const [name, args] of [
    ["save", { file: VAULT, items: ["A"] }],
    ["undo", { receipt_id: "x" }],
  ] as const)
    await expect(client.callTool({ name, arguments: args })).rejects.toThrow(/not found/);
  expect(await readFile(note(), "utf8")).toBe(START);
});

it("refuses to start without a proper token (R-AUTH-01)", async () => {
  await start(); // for afterEach
  for (const t of ["", "short"])
    await expect(start({ SAGWAN_BEARER_TOKEN: t })).rejects.toThrow(/SAGWAN_BEARER_TOKEN/);
});

it("never logs what is saved", async () => {
  await start();
  await call("save", { file: VAULT, items: ["very private thing"] });
  await call("save", { file: VAULT, items: ["private <b>html</b>"] });
  expect(logs).toContain('"tool":"save"');
  expect(logs).not.toMatch(/private/);
});
