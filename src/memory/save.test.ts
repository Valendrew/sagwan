import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DestinationError } from "../config/destinations.js";
import { parseConfig } from "../config/load.js";
import { MarkdownError } from "../markdown/index.js";
import { ReceiptLog } from "../receipts/log.js";
import { tokenIdOf, type Provenance } from "../receipts/receipt.js";
import { GitHubWriter, gitEnv, runGit } from "../writers/github.js";
import { prepareTmpDir, VaultWriter } from "../writers/vault.js";
import { save } from "./save.js";
import { TargetLocks, type WriteDeps } from "./target.js";

const CONFIG = `
sources:
  vault:
    type: obsidian
  scratch:
    type: github
    owner: someone
    repo: scratch
    branch: main
destinations:
  - source: vault
    file: Sagwan-test/Tasks.md
  - source: scratch
    file: backlog.md
`;

const PROV: Provenance = {
  auth: "bearer",
  tokenId: tokenIdOf("test-token"),
  client: "claude-code\n",
  agent: "Claude‮ Code",
  conversation: "c-1",
  ip: "100.64.0.7",
};

let dir: string;
let origin: string;
let deps: WriteDeps;
const env = gitEnv(undefined);

async function git(cwd: string, ...args: string[]): Promise<string> {
  const r = await runGit(cwd, args, env);
  if (r.code !== 0) throw new Error(r.stderr);
  return r.stdout;
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "sagwan-save-"));
  const sources = path.join(dir, "sources");
  await mkdir(path.join(sources, "vault", "Sagwan-test"), { recursive: true });
  await writeFile(
    path.join(sources, "vault", "Sagwan-test", "Tasks.md"),
    "## Work\n- [ ] Fix CI\n",
  );

  origin = path.join(dir, "origin.git");
  const seed = path.join(dir, "seed");
  await git(dir, "init", "-q", "--bare", "-b", "main", origin);
  await git(dir, "clone", "-q", origin, seed);
  await git(seed, "checkout", "-q", "-b", "main");
  await writeFile(path.join(seed, "backlog.md"), "## Ideas\n");
  await git(seed, "add", ".");
  await git(seed, "commit", "-q", "-m", "seed");
  await git(seed, "push", "-q", "origin", "main");

  const tmp = path.join(dir, "tmp");
  await prepareTmpDir(tmp, [path.join(sources, "vault")]);
  const github = new GitHubWriter();
  const sourceDir = (name: string): string => path.join(sources, name);
  await github.prepare({ name: "scratch", dir: sourceDir("scratch"), url: origin, branch: "main" });
  deps = {
    config: parseConfig(CONFIG).config,
    sourceDir,
    vault: new VaultWriter({ tmpDir: tmp, quietMs: 0 }),
    github,
    log: new ReceiptLog(path.join(dir, "receipts")),
    locks: new TargetLocks(),
    sync: { settled: () => true, health: () => ({ state: "ok" }), mergeFailedAt: () => undefined },
    now: () => new Date("2026-12-04T18:00:00.000Z"),
    remoteUrl: () => origin,
  };
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe("save (R-RCP-01, R-RCP-02, R-PRV-01, R-PRV-02)", () => {
  it("writes to the vault, returns the receipt and logs the same receipt", async () => {
    const r = await save(deps, {
      file: "vault:Sagwan-test/Tasks.md",
      heading: ["Work"],
      items: [{ text: "Rotate keys" }],
      provenance: PROV,
    });
    const note = await readFile(path.join(dir, "sources/vault/Sagwan-test/Tasks.md"), "utf8");
    expect(note).toBe(`## Work\n- [ ] Fix CI\n- [ ] Rotate keys ^sg-${r.id}-1\n`);
    expect(await deps.log.find(r.id)).toEqual(r);
    expect(r.principal).toBe("owner");
    expect(r.space).toBe("personal");
    expect(r.change?.after).toBe(`- [ ] Rotate keys ^sg-${r.id}-1\n`);
    // Self-reports are cleaned before they are stored (Q126).
    expect(r.provenance).toEqual({ ...PROV, client: "claude-code", agent: "Claude Code" });
  });

  it("logs a call where every item was already there", async () => {
    const r = await save(deps, {
      file: "vault:Sagwan-test/Tasks.md",
      items: [{ text: "Fix CI" }],
      provenance: PROV,
    });
    expect(r.changed).toBe(false);
    expect(await deps.log.find(r.id)).toEqual(r);
  });

  it("commits to GitHub with the receipt and client trailers and links the commit", async () => {
    const r = await save(deps, {
      file: "scratch:backlog.md",
      heading: ["Ideas"],
      items: [{ text: "One" }, { text: "Two" }, { text: "One" }],
      provenance: PROV,
    });
    const head = (await git(origin, "rev-parse", "main")).trim();
    expect(r.target.commit).toBe(head);
    expect(r.target.commitUrl).toBe(`https://github.com/someone/scratch/commit/${head}`);
    expect(await git(origin, "log", "-1", "--format=%B", "main")).toBe(
      `sagwan: save 2 items to backlog.md (Ideas)\n\nSagwan-Receipt: ${r.id}\nSagwan-Client: claude-code\n\n`,
    );
    expect(await deps.log.find(r.id)).toEqual(r);
  });

  it("gives no receipt for a refused call", async () => {
    await expect(
      save(deps, { file: "vault:Other.md", items: [{ text: "x" }], provenance: PROV }),
    ).rejects.toBeInstanceOf(DestinationError);
    await expect(
      save(deps, {
        file: "vault:Sagwan-test/Tasks.md",
        heading: ["Nope"],
        items: [{ text: "x" }],
        provenance: PROV,
      }),
    ).rejects.toBeInstanceOf(MarkdownError);
    expect(await deps.log.recent(10)).toEqual([]);
  });

  it("says SYNC_PENDING for a note missing while sync is unsettled (R-WRT-09, Q95)", async () => {
    await rm(path.join(dir, "sources/vault/Sagwan-test/Tasks.md"));
    const req = { file: "vault:Sagwan-test/Tasks.md", items: [{ text: "x" }], provenance: PROV };
    await expect(save(deps, req)).rejects.toMatchObject({ code: "FILE_MISSING" });
    const syncing = { ...deps, sync: { ...deps.sync, settled: () => false } };
    await expect(save(syncing, req)).rejects.toMatchObject({ code: "SYNC_PENDING" });
    expect(await deps.log.recent(10)).toEqual([]);
  });
});
