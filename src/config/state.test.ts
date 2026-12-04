import { mkdir, mkdtemp, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Logger } from "../log.js";
import { parseEnv } from "./env.js";
import { ConfigError } from "./load.js";
import { ConfigState } from "./state.js";

const yaml = (file: string): string => `sources:
  vault: { type: obsidian }
destinations:
  - { source: vault, file: ${file}, kinds: [task, idea] }
`;

let dir: string;
let vault: string;
let configPath: string;
let state: ConfigState | undefined;
const logs: { level: string; msg: string; fields?: unknown }[] = [];
const logger: Logger = {
  info: (msg, fields) => logs.push({ level: "info", msg, fields }),
  warn: (msg, fields) => logs.push({ level: "warn", msg, fields }),
  error: (msg, fields) => logs.push({ level: "error", msg, fields }),
};

beforeEach(async () => {
  logs.length = 0;
  dir = await mkdtemp(path.join(tmpdir(), "sagwan-state-"));
  vault = path.join(dir, "data", "sources", "vault");
  await mkdir(path.join(vault, "Sagwan-test"), { recursive: true });
  await mkdir(path.join(dir, "config"));
  configPath = path.join(dir, "config", "sagwan.yaml");
});

afterEach(async () => {
  state?.close();
  state = undefined;
  await rm(dir, { recursive: true, force: true });
});

function create(): ConfigState {
  state = new ConfigState({
    configPath,
    env: parseEnv({ SAGWAN_DATA_DIR: path.join(dir, "data") }),
    logger,
    debounceMs: 20,
  });
  return state;
}

describe("ConfigState (R-CFG-07, Q87)", () => {
  it("is ready when every configured file exists", async () => {
    await writeFile(configPath, yaml("Sagwan-test/Tasks.md"));
    await writeFile(path.join(vault, "Sagwan-test", "Tasks.md"), "");
    const s = create();
    await s.start();
    expect(s.status).toEqual({ state: "ready" });
  });

  it("refuses to start on an invalid sagwan.yaml", async () => {
    await writeFile(configPath, yaml("Sagwan-test/Tasks.txt"));
    await expect(create().start()).rejects.toBeInstanceOf(ConfigError);
  });

  it("blocks on a missing file, logs it, never creates it, and unblocks when it appears", async () => {
    await writeFile(configPath, yaml("Sagwan-test/Tasks.md"));
    const s = create();
    await s.start();
    expect(s.status).toEqual({
      state: "blocked",
      reasons: ["vault:Sagwan-test/Tasks.md is missing; create it, or remove it from sagwan.yaml"],
    });
    expect(logs).toContainEqual(expect.objectContaining({ level: "warn", msg: "blocked" }));

    // The watcher notices the file being created in the vault.
    await writeFile(path.join(vault, "Sagwan-test", "Tasks.md"), "");
    await vi.waitFor(() => {
      expect(s.status).toEqual({ state: "ready" });
    });
  });

  it("checks every vault, and one missing file blocks everything (Q97, Q100)", async () => {
    const notes = path.join(dir, "data", "sources", "notes");
    await mkdir(notes, { recursive: true });
    await writeFile(
      configPath,
      `sources:
  vault: { type: obsidian }
  notes: { type: obsidian }
  scratch: { type: github, owner: o, repo: r, branch: main }
destinations:
  - { source: vault, file: Sagwan-test/Tasks.md, kinds: [task] }
  - { source: notes, file: Ideas.md, kinds: [idea] }
  - { source: scratch, file: backlog.md, kinds: [task] }
`,
    );
    await writeFile(path.join(vault, "Sagwan-test", "Tasks.md"), "");
    state = new ConfigState({
      configPath,
      env: parseEnv({ SAGWAN_DATA_DIR: path.join(dir, "data"), SAGWAN_GITHUB_TOKEN: "ghp_x" }),
      logger,
      debounceMs: 20,
    });
    await state.start();
    // The GitHub clone doesn't exist until ticket 2.5, so only notes:Ideas.md is reported.
    expect(state.status).toEqual({
      state: "blocked",
      reasons: ["notes:Ideas.md is missing; create it, or remove it from sagwan.yaml"],
    });
    await writeFile(path.join(notes, "Ideas.md"), "");
    await vi.waitFor(() => {
      expect(state?.status).toEqual({ state: "ready" });
    });
  });

  it("blocks when a file is deleted while running", async () => {
    await writeFile(configPath, yaml("Sagwan-test/Tasks.md"));
    await writeFile(path.join(vault, "Sagwan-test", "Tasks.md"), "");
    const s = create();
    await s.start();
    await unlink(path.join(vault, "Sagwan-test", "Tasks.md"));
    await vi.waitFor(() => {
      expect(s.status.state).toBe("blocked");
    });
  });

  it("unblocks when the missing file is removed from sagwan.yaml", async () => {
    await writeFile(configPath, yaml("Sagwan-test/Gone.md"));
    await writeFile(path.join(vault, "Sagwan-test", "Tasks.md"), "");
    const s = create();
    await s.start();
    expect(s.status.state).toBe("blocked");
    await writeFile(configPath, yaml("Sagwan-test/Tasks.md"));
    await vi.waitFor(() => {
      expect(s.status).toEqual({ state: "ready" });
    });
    expect(s.config?.destinations[0]?.file).toBe("Sagwan-test/Tasks.md");
  });

  it("blocks, keeping the last good config, when sagwan.yaml breaks while running", async () => {
    await writeFile(configPath, yaml("Sagwan-test/Tasks.md"));
    await writeFile(path.join(vault, "Sagwan-test", "Tasks.md"), "");
    const s = create();
    await s.start();
    await writeFile(configPath, yaml("Sagwan-test/Tasks.txt"));
    await s.recheck();
    expect(s.status.state).toBe("blocked");
    expect(s.status.state === "blocked" && s.status.reasons[0]).toMatch(
      /^sagwan\.yaml: destinations\[0\]\.file/,
    );
    expect(s.config?.destinations[0]?.file).toBe("Sagwan-test/Tasks.md");
  });
});
