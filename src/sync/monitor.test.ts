// Scripted sync.log files, in the shape `ob` 0.0.14 writes them.
import { appendFile, mkdir, mkdtemp, rename, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Logger } from "../log.js";
import { SyncMonitor } from "./monitor.js";

const VAULT = "/data/sources/vault";
const NOTE = "Sagwan-test/My tasks.md";
const T0 = Date.parse("2026-12-06T10:00:00.000Z");

let dir: string;
let now: number;
let monitor: SyncMonitor;
const errors: unknown[] = [];
const logger: Logger = {
  info: () => undefined,
  warn: () => undefined,
  error: (msg, fields) => errors.push([msg, fields]),
};

const at = (seconds: number): string => `[${new Date(T0 + seconds * 1000).toISOString()}] `;
const run = (s: number, location = VAULT): string =>
  `${at(s)}Starting sync:\n${at(s)}  Vault: V (id)\n${at(s)}  Location: ${location}\n${at(s)}Connecting...\n`;
const logFile = (id = "id1"): string => path.join(dir, "sync", id, "sync.log");

async function write(text: string, id = "id1"): Promise<void> {
  await mkdir(path.dirname(logFile(id)), { recursive: true });
  await writeFile(logFile(id), text);
}

async function start(seconds: number): Promise<void> {
  now = T0 + seconds * 1000;
  monitor = new SyncMonitor({ dir: path.join(dir, "sync"), logger, now: () => now });
  await monitor.start();
}

/** Time passes to `seconds`, and `ob` logs `text` then. */
async function then(seconds: number, ...messages: string[]): Promise<void> {
  now = T0 + seconds * 1000;
  for (const m of messages) await appendFile(logFile(), `${at(seconds)}${m}\n`);
  await monitor.refresh();
}

beforeEach(async () => {
  errors.length = 0;
  dir = await mkdtemp(path.join(tmpdir(), "sagwan-sync-"));
});

afterEach(async () => {
  monitor.close();
  await rm(dir, { recursive: true, force: true });
  expect(errors).toEqual([]);
});

describe("startup (R-WRT-09, Q93, Q94)", () => {
  it("is starting until the first Fully synced", async () => {
    await write(run(0));
    await start(1);
    expect(monitor.health(VAULT)).toEqual({ state: "starting" });
    await then(2, "Connection successful. Detecting changes...", `Downloading ${NOTE}`);
    expect(monitor.health(VAULT)).toEqual({ state: "starting" });
    await then(3, `Downloaded ${NOTE}`, "Fully synced");
    expect(monitor.health(VAULT)).toEqual({ state: "ok" });
    expect(monitor.settled(VAULT)).toBe(true);
  });

  it("is ready at once when `ob` was already running", async () => {
    await write(run(0) + `${at(5)}Fully synced\n`);
    await start(90);
    expect(monitor.health(VAULT)).toEqual({ state: "ok" });
  });

  it("ignores an old log, and an earlier run's last words", async () => {
    await write(run(0) + `${at(5)}Fully synced\n`);
    await start(96);
    expect(monitor.health(VAULT)).toEqual({ state: "starting" });
    await write(run(0) + `${at(5)}Fully synced\n` + run(96));
    await monitor.refresh();
    expect(monitor.health(VAULT)).toEqual({ state: "starting" });
    expect(monitor.settled(VAULT)).toBe(false);
  });

  it("ignores an earlier run's Fully synced, however recent", async () => {
    await write(run(0) + `${at(5)}Fully synced\n` + run(10));
    await start(12);
    expect(monitor.health(VAULT)).toEqual({ state: "starting" });
  });

  it("waits for a vault with no log, and notices one appearing", async () => {
    await start(0);
    const changed = vi.fn();
    monitor.onChange(changed);
    expect(monitor.health(VAULT)).toEqual({ state: "starting" });
    await write(run(0) + `${at(0)}Fully synced\n`);
    await vi.waitFor(() => {
      expect(monitor.health(VAULT)).toEqual({ state: "ok" });
      expect(changed).toHaveBeenCalled();
    });
  });

  it("stays ready when `ob` restarts later", async () => {
    await write(run(0) + `${at(1)}Fully synced\n`);
    await start(2);
    expect(monitor.health(VAULT).state).toBe("ok");
    await appendFile(logFile(), run(10));
    await then(200);
    expect(monitor.health(VAULT)).toEqual({ state: "stalled", forMs: 199_000 });
  });
});

describe("health (R-RCP-05, Q134)", () => {
  beforeEach(async () => {
    await write(run(0) + `${at(0)}Fully synced\n`);
    await start(0);
    monitor.health(VAULT);
  });

  it("is stalled after 90 s of silence, as when the sync service is stopped", async () => {
    await then(90);
    expect(monitor.health(VAULT)).toEqual({ state: "ok" });
    await then(91);
    expect(monitor.health(VAULT)).toEqual({ state: "stalled", forMs: 91_000 });
    expect(monitor.settled(VAULT)).toBe(false);
    await then(92, "Fully synced");
    expect(monitor.health(VAULT)).toEqual({ state: "ok" });
  });

  it("does not take reconnecting for progress", async () => {
    await then(30, "Disconnected from server", "Waiting to connect to server");
    await then(60, "Connecting...");
    await then(91, "Waiting to connect to server");
    expect(monitor.health(VAULT).state).toBe("stalled");
  });

  it("takes moving files for progress", async () => {
    for (const s of [60, 120, 180]) await then(s, "Downloaded other.png");
    expect(monitor.health(VAULT)).toEqual({ state: "ok" });
    expect(monitor.settled(VAULT)).toBe(false);
  });

  it("survives a clock set back", async () => {
    await then(-3600);
    expect(monitor.health(VAULT)).toEqual({ state: "ok" });
  });

  it("is stalled when the log disappears", async () => {
    await rm(path.dirname(logFile()), { recursive: true });
    await monitor.refresh();
    expect(monitor.health(VAULT)).toEqual({ state: "stalled" });
  });
});

describe("a note being replaced (Q134)", () => {
  beforeEach(async () => {
    await write(run(0) + `${at(0)}Fully synced\n`);
    await start(0);
  });

  it.each([
    ["a download", "Downloading", "Downloaded"],
    ["a download with no base", "Downloading", "Accepted"],
    ["a merge", "Merging conflicted file", "Merge successful"],
    ["a failed merge", "Merging conflicted file", "Merge failed. Error: x"],
  ])("is busy during %s only", async (_, begin, end) => {
    expect(await monitor.replacing(VAULT, NOTE)).toBe(false);
    await then(1, `Push: ${NOTE} (updated)`, `${begin} ${NOTE}`);
    expect(await monitor.replacing(VAULT, NOTE)).toBe(true);
    expect(await monitor.replacing(VAULT, "Sagwan-test/Other.md")).toBe(false);
    expect(await monitor.replacing(VAULT, "tasks.md")).toBe(false);
    await then(2, "Push: something else.md (updated)");
    expect(await monitor.replacing(VAULT, NOTE)).toBe(true);
    await then(3, `${end} ${NOTE}`);
    expect(await monitor.replacing(VAULT, NOTE)).toBe(false);
  });

  it.each(["Disconnected from server", "Starting sync:", "Downloading other.md", "Fully synced"])(
    "is never busy for good: freed by %s",
    async (message) => {
      await then(1, `Downloading ${NOTE}`);
      await then(2, message);
      expect(await monitor.replacing(VAULT, NOTE)).toBe(false);
    },
  );

  it("sees a line written just before it is asked", async () => {
    for (let i = 0; i < 20; i++) {
      await appendFile(logFile(), `${at(1)}Downloading ${NOTE}\n`);
      void monitor.refresh();
      expect(await monitor.replacing(VAULT, NOTE)).toBe(true);
      await appendFile(logFile(), `${at(1)}Downloaded ${NOTE}\n`);
      expect(await monitor.replacing(VAULT, NOTE)).toBe(false);
    }
  });
});

describe("failed merges (Q135)", () => {
  it("are remembered for their file until `ob`'s next run", async () => {
    await write(run(0));
    await start(0);
    await then(1, `Merging conflicted file ${NOTE}`, `Merge failed. Error: gone ${NOTE}`);
    await then(2, "Fully synced");
    expect(monitor.mergeFailedAt(VAULT, NOTE)).toEqual(new Date(T0 + 1000));
    expect(monitor.mergeFailedAt(VAULT, "Sagwan-test/Other.md")).toBeUndefined();
    await appendFile(logFile(), run(3));
    await monitor.refresh();
    expect(monitor.mergeFailedAt(VAULT, NOTE)).toBeUndefined();
  });
});

describe("log files", () => {
  it("tells several vaults apart by the folder their log names (Q97, Q99)", async () => {
    await write(run(0) + `${at(1)}Fully synced\n`, "id1");
    await write(run(0, "/data/sources/notes/"), "id2");
    await start(2);
    expect(monitor.health(VAULT).state).toBe("ok");
    expect(monitor.health("/data/sources/notes").state).toBe("starting");
  });

  it("uses the latest log when a vault was set up twice in one folder", async () => {
    await write(run(50) + `${at(51)}Fully synced\n`, "new");
    await write(run(0) + `${at(1)}Fully synced\n`, "old");
    await start(92);
    expect(monitor.health(VAULT).state).toBe("ok");
  });

  it("follows a vault that moved folder", async () => {
    await write(run(0, "/old") + `${at(1)}Fully synced\n` + run(2) + `${at(3)}Fully synced\n`);
    await start(4);
    expect(monitor.health(VAULT).state).toBe("ok");
    expect(monitor.health("/old").state).toBe("starting");
  });

  it("waits for the end of a half-written line, even inside a character", async () => {
    await write(run(0));
    await start(1);
    const line = Buffer.from(`${at(1)}Downloading Città.md\n`);
    const cut = line.indexOf(0xc3) + 1;
    await appendFile(logFile(), line.subarray(0, cut));
    expect(await monitor.replacing(VAULT, "Città.md")).toBe(false);
    await appendFile(logFile(), line.subarray(cut));
    expect(await monitor.replacing(VAULT, "Città.md")).toBe(true);
  });

  it.each(["replaced", "cut short"])("starts over on a log that was %s", async (how) => {
    await write(run(0) + `${at(1)}Fully synced\n`.repeat(50));
    await start(2);
    expect(monitor.settled(VAULT)).toBe(true);
    if (how === "replaced") {
      await writeFile(logFile() + ".new", run(3));
      await rename(logFile() + ".new", logFile());
    } else await writeFile(logFile(), run(3));
    await monitor.refresh();
    expect(monitor.settled(VAULT)).toBe(false);
  });

  it("reads a log far longer than one chunk, and skips what it can't read", async () => {
    const noise = `\nReceived signal\nnot a line\n[bad time] Fully synced\n`;
    await write(run(0) + noise + `${at(1)}Fully synced\n`.repeat(10_000) + `${at(5)}Push: x\n`);
    await start(6);
    expect(monitor.health(VAULT).state).toBe("ok");
    expect(monitor.settled(VAULT)).toBe(false);
  });
});
