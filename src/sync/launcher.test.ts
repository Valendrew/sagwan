import { chmod, mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, expect, it, vi } from "vitest";
import { Launcher } from "./launcher.js";

let dir: string;
let lines: string[];
let launcher: Launcher | undefined;

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "sagwan-launcher-"));
  lines = [];
});

afterEach(async () => {
  await launcher?.close();
  launcher = undefined;
  await rm(dir, { recursive: true, force: true });
});

/** Starts a launcher whose `ob` is this shell script. */
async function start(script: string, names: string[], killAfterMs = 5000): Promise<void> {
  const command = path.join(dir, "ob");
  await writeFile(command, `#!/bin/sh\n${script}\n`);
  await chmod(command, 0o755);
  launcher = new Launcher({
    vaults: Object.fromEntries(names.map((n) => [n, path.join(dir, n)])),
    write: (line) => lines.push(line),
    command,
    minPauseMs: 20,
    killAfterMs,
  });
  launcher.start();
}

const count = (line: string): number => lines.filter((l) => l === line).length;

it("R-DEP-02: runs one ob per vault and prefixes its output", async () => {
  await mkdir(path.join(dir, "one"));
  await mkdir(path.join(dir, "two"));
  await start('echo "$@"; echo oops >&2; exec sleep 60', ["one", "two"]);
  await vi.waitFor(() => {
    for (const name of ["one", "two"]) {
      expect(count(`[${name}] sync --continuous --path ${path.join(dir, name)}`)).toBe(1);
      expect(count(`[${name}] oops`)).toBe(1);
    }
  });
});

it("R-DEP-02: starts an ob that dies again, without touching the others", async () => {
  await mkdir(path.join(dir, "bad"));
  await mkdir(path.join(dir, "good"));
  await start('echo up; case "$4" in */bad) exit 3;; esac; exec sleep 60', ["bad", "good"]);
  await vi.waitFor(() => {
    expect(count("[bad] up")).toBeGreaterThan(2);
    expect(lines.some((l) => l.startsWith("[bad] ob ended (exit code 3)"))).toBe(true);
    expect(count("[good] up")).toBe(1);
  });
});

it("waits for a vault's folder instead of creating it", async () => {
  await start("echo up; exec sleep 60", ["later"]);
  await vi.waitFor(() => {
    expect(lines[0]).toContain("run ob sync-setup");
  });
  expect(count("[later] up")).toBe(0);
  await mkdir(path.join(dir, "later"));
  await vi.waitFor(() => {
    expect(count("[later] up")).toBe(1);
  });
});

it("stops every ob on close, even one that ignores SIGTERM", async () => {
  await mkdir(path.join(dir, "stuck"));
  await start("trap '' TERM; echo $$; exec sleep 60", ["stuck"], 100);
  await vi.waitFor(() => {
    expect(lines).toHaveLength(1);
  });
  const pid = Number(lines[0]?.split(" ")[1]);
  await launcher?.close();
  expect(() => process.kill(pid, 0)).toThrow("ESRCH");
  expect(lines).toHaveLength(1); // no restart
});

it("reports an ob that isn't installed", async () => {
  await mkdir(path.join(dir, "v"));
  launcher = new Launcher({
    vaults: { v: path.join(dir, "v") },
    write: (line) => lines.push(line),
    command: path.join(dir, "missing"),
    minPauseMs: 20,
  });
  launcher.start();
  await vi.waitFor(() => {
    expect(lines[0]).toContain("ENOENT");
  });
});
