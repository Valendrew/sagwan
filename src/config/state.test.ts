import { mkdir, mkdtemp, rm, unlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Logger } from "../log.js";
import { parseEnv } from "./env.js";
import { ConfigError } from "./load.js";
import type { SyncHealth } from "../sync/monitor.js";
import { ConfigState, type ConfigStateOptions } from "./state.js";

const yaml = (file: string): string => `sources:
  vault: { type: obsidian }
destinations:
  - { source: vault, file: ${file} }
`;

let dir: string;
let vault: string;
let configPath: string;
let state: ConfigState | undefined;
/** A vault's sync as the tests set it. */
let health: SyncHealth["state"];
let settled: boolean;
let synced: () => void;
const sync: ConfigStateOptions["sync"] = {
  health: () => ({ state: health }),
  settled: () => settled,
  onChange: (fn) => (synced = fn),
};
const logs: { level: string; msg: string; fields?: unknown }[] = [];
const logger: Logger = {
  info: (msg, fields) => logs.push({ level: "info", msg, fields }),
  warn: (msg, fields) => logs.push({ level: "warn", msg, fields }),
  error: (msg, fields) => logs.push({ level: "error", msg, fields }),
};

beforeEach(async () => {
  logs.length = 0;
  health = "ok";
  settled = true;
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
    sync,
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
  - { source: vault, file: Sagwan-test/Tasks.md }
  - { source: notes, file: Ideas.md }
  - { source: scratch, file: backlog.md }
`,
    );
    await writeFile(path.join(vault, "Sagwan-test", "Tasks.md"), "");
    state = new ConfigState({
      configPath,
      env: parseEnv({ SAGWAN_DATA_DIR: path.join(dir, "data"), SAGWAN_GITHUB_TOKEN: "ghp_x" }),
      logger,
      debounceMs: 20,
      sync,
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

describe("sync gating (R-WRT-09, Q93–Q95)", () => {
  it("is starting until the first sync is done, whatever files are there", async () => {
    health = "starting";
    settled = false;
    await writeFile(configPath, yaml("Sagwan-test/Tasks.md"));
    const s = create();
    await s.start();
    expect(s.status).toEqual({ state: "starting", reasons: ["vault: vault still syncing"] });
    await writeFile(path.join(vault, "Sagwan-test", "Tasks.md"), "");
    await s.recheck();
    expect(s.status.state).toBe("starting");
    health = "ok";
    settled = true;
    synced();
    await vi.waitFor(() => {
      expect(s.status).toEqual({ state: "ready" });
    });
  });

  it.each(["ok", "stalled"] as const)(
    "does not block on a file missing while sync is unsettled (%s)",
    async (state) => {
      health = state;
      settled = false;
      await writeFile(configPath, yaml("Sagwan-test/Tasks.md"));
      const s = create();
      await s.start();
      expect(s.status).toEqual({ state: "ready" });
      settled = true;
      synced();
      await vi.waitFor(() => {
        expect(s.status.state).toBe("blocked");
      });
    },
  );

  it("stays blocked through a sync that doesn't bring the file", async () => {
    await writeFile(configPath, yaml("Sagwan-test/Tasks.md"));
    const s = create();
    await s.start();
    expect(s.status.state).toBe("blocked");
    settled = false;
    await s.recheck();
    expect(s.status.state).toBe("blocked");
    await writeFile(path.join(vault, "Sagwan-test", "Tasks.md"), "");
    await s.recheck();
    expect(s.status).toEqual({ state: "ready" });
  });
});
