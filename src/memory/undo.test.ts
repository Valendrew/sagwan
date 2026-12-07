// Retries (R-WRT-05, Q128) and undo (R-RCP-04, Q129–Q131), on both kinds of source.
import { mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { DestinationError } from "../config/destinations.js";
import { parseConfig } from "../config/load.js";
import type { FileFormat } from "../formats/schema.js";
import { ReceiptLog } from "../receipts/log.js";
import { receiptText, type Provenance, type Receipt } from "../receipts/receipt.js";
import { GitHubWriter, gitEnv, runGit } from "../writers/github.js";
import { prepareTmpDir, VaultWriter } from "../writers/vault.js";
import { newReceiptId } from "./ids.js";
import { readReceipts } from "./read.js";
import { save } from "./save.js";
import { TargetLocks, type WriteDeps } from "./target.js";
import { undo, UndoError } from "./undo.js";

const CONFIG = `
sources:
  vault:
    type: obsidian
  repo:
    type: github
    owner: someone
    repo: scratch
    branch: main
destinations:
  - source: vault
    file: Tasks.md
  - source: vault
    file: Other.md
  - source: repo
    file: Tasks.md
  - source: repo
    file: Other.md
`;
const PROV: Provenance = { auth: "bearer" };
const START = "## Work\n- [ ] Fix CI\n";
const env = gitEnv(undefined);

let dir: string;
let origin: string;
let seed: string;
let deps: TestDeps;

async function git(cwd: string, ...args: string[]): Promise<string> {
  const r = await runGit(cwd, args, env);
  if (r.code !== 0) throw new Error(r.stderr);
  return r.stdout;
}

/** A log whose next append can be held, or made to fail, like a crash before it. */
class TestLog extends ReceiptLog {
  hold: Promise<void> | undefined;
  reached: (() => void) | undefined;
  crash = false;
  override async append(receipt: Receipt): Promise<void> {
    this.reached?.();
    await this.hold;
    if (this.crash) throw new Error("crash before the receipt was logged");
    await super.append(receipt);
  }
}

type TestDeps = WriteDeps & { readonly log: TestLog };

/** Fresh process state over the same files, as after a restart. */
async function start(): Promise<TestDeps> {
  const sourceDir = (name: string): string => path.join(dir, "sources", name);
  const tmp = path.join(dir, "tmp");
  await prepareTmpDir(tmp, [sourceDir("vault")]);
  const github = new GitHubWriter();
  await github.prepare({ name: "repo", dir: sourceDir("repo"), url: origin, branch: "main" });
  return {
    config: parseConfig(CONFIG).config,
    sourceDir,
    vault: new VaultWriter({ tmpDir: tmp, quietMs: 0 }),
    github,
    log: new TestLog(path.join(dir, "receipts")),
    locks: new TargetLocks(),
    formats: { get: () => Promise.resolve(undefined) },
    sync: { settled: () => true, health: () => ({ state: "ok" }), mergeFailedAt: () => undefined },
    remoteUrl: () => origin,
  };
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "sagwan-undo-"));
  origin = path.join(dir, "origin.git");
  seed = path.join(dir, "seed");
  await mkdir(path.join(dir, "sources", "vault"), { recursive: true });
  await git(dir, "init", "-q", "--bare", "-b", "main", origin);
  await git(dir, "clone", "-q", origin, seed);
  await git(seed, "checkout", "-q", "-b", "main");
  for (const file of ["Tasks.md", "Other.md"]) {
    await writeFile(path.join(dir, "sources", "vault", file), START);
    await writeFile(path.join(seed, file), START);
  }
  await git(seed, "add", ".");
  await git(seed, "commit", "-q", "-m", "seed");
  await git(seed, "push", "-q", "origin", "main");
  deps = await start();
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function undoError(id: string): Promise<UndoError> {
  const err = await undo(deps, { receiptId: id, provenance: PROV }).catch((e: unknown) => e);
  expect(err).toBeInstanceOf(UndoError);
  return err as UndoError;
}

const doUndo = (id: string) => undo(deps, { receiptId: id, provenance: PROV });

describe.each(["vault", "repo"])("on %s", (source) => {
  const file = `${source}:Tasks.md`;
  const add = (texts: string[], heading = ["Work"], on = file) =>
    save(deps, {
      file: on,
      heading,
      createHeading: true,
      items: texts.map((text) => ({ text })),
      provenance: PROV,
    });
  const read = async (name = "Tasks.md"): Promise<string> =>
    source === "vault"
      ? readFile(path.join(dir, "sources", "vault", name), "utf8")
      : (await runGit(origin, ["show", `main:${name}`], env)).stdout;
  /** The user edits the file: in Obsidian, or on GitHub. */
  const edit = async (change: (text: string) => string): Promise<void> => {
    if (source === "vault") {
      const note = path.join(dir, "sources", "vault", "Tasks.md");
      await writeFile(note, change(await readFile(note, "utf8")));
      return;
    }
    await git(seed, "pull", "-q", "--ff-only", "origin", "main");
    const note = path.join(seed, "Tasks.md");
    await writeFile(note, change(await readFile(note, "utf8")));
    await git(seed, "commit", "-q", "-am", "edit");
    await git(seed, "push", "-q", "origin", "HEAD:main");
  };

  describe("retries (R-WRT-05, Q128)", () => {
    it.each([false, true])("write once when the reply was lost (restart: %s)", async (restart) => {
      const first = await add(["A"]);
      if (restart) deps = await start();
      const retry = await add(["A"]);
      expect(retry.changed).toBe(false);
      expect(retry.id).not.toBe(first.id);
      expect(retry.skipped[0]?.savedBy).toBe(first.id);
      expect(receiptText(retry)).toContain(`saved by receipt ${first.id}`);
      expect(await read()).toBe(START + `- [ ] A\n`);
      expect((await deps.log.recent(10)).map((r) => [r.id, r.changed])).toEqual([
        [retry.id, false],
        [first.id, true],
      ]);
    });

    it("write once when twenty arrive together", async () => {
      const all = await Promise.all(Array.from({ length: 20 }, () => add(["A"])));
      const wrote = all.filter((r) => r.changed);
      expect(wrote).toHaveLength(1);
      for (const r of all) if (!r.changed) expect(r.skipped[0]?.savedBy).toBe(wrote[0]?.id);
      expect((await read()).match(/- \[ \] A$/gm)).toHaveLength(1);
    });

    it("wait for the first save's receipt, so they can name it", async () => {
      const { log } = deps;
      let release!: () => void;
      log.hold = new Promise((r) => (release = r));
      const reached = new Promise<void>((r) => (log.reached = r));
      const first = add(["A"]);
      await reached; // written, not yet logged
      const second = add(["A"]);
      let done = false;
      void second.then(() => (done = true));
      await new Promise((r) => setTimeout(r, 50));
      expect(done).toBe(false);
      release();
      expect((await second).skipped[0]?.savedBy).toBe((await first).id);
      expect((await second).lockWaitMs).toBeGreaterThan(30);
    });

    it.each([
      ["ticked", (t: string) => t.replace("- [ ] A", "- [x] A")],
      ["deleted", (t: string) => t.replace(/^.*\] A\n/m, "")],
      ["reworded", (t: string) => t.replace("- [ ] A", "- [ ] A2")],
    ])("a new save lands after the item was %s", async (_, change) => {
      const first = await add(["A"]);
      await edit(change);
      const again = await add(["A"]);
      expect(again.changed).toBe(true);
      expect(await read()).toContain(`- [ ] A\n`);
      expect(again.id).not.toBe(first.id);
    });

    it("another text or another file is never taken for a retry", async () => {
      await add(["A"]);
      expect((await add(["B"])).changed).toBe(true);
      expect((await add(["A"], ["Work"], `${source}:Other.md`)).changed).toBe(true);
      // The same text under another heading is a duplicate (Q83).
      expect((await add(["A"], ["Elsewhere"])).changed).toBe(false);
    });

    it("of a part of a batch write the rest, and undo only that", async () => {
      const one = await add(["A", "A2"]);
      const two = await add(["B"]);
      const mixed = await add(["A", "B", "Fix CI", "C"]);
      expect(mixed.written.map((w) => w.text)).toEqual(["C"]);
      expect(mixed.skipped.map((s) => s.savedBy)).toEqual([one.id, two.id, undefined]);
      expect(receiptText(mixed)).toContain(
        "Undoing an earlier receipt removes everything that save wrote.",
      );
      await doUndo(mixed.id);
      expect(await read()).toBe(START + `- [ ] A\n- [ ] A2\n- [ ] B\n`);
    });

    it("name only a save to the same file that wasn't undone", async () => {
      await add(["Elsewhere"], ["Work"], `${source}:Other.md`);
      await doUndo((await add(["Undone"])).id);
      await edit((t) => t + "- [ ] Elsewhere\n- [ ] Undone\n");
      const r = await add(["Elsewhere", "Undone"]);
      expect(r.changed).toBe(false);
      expect(r.skipped.map((s) => s.savedBy)).toEqual([undefined, undefined]);
      expect(receiptText(r)).not.toContain("Undoing");
    });

    it("write once after a crash between the write and its receipt", async () => {
      deps.log.crash = true;
      await expect(add(["A"])).rejects.toThrow("crash");
      deps = await start();
      const retry = await add(["A"]);
      expect(retry.changed).toBe(false);
      expect(retry.skipped[0]?.savedBy).toBeUndefined();
      expect((await read()).match(/- \[ \] A$/gm)).toHaveLength(1);
    });
  });

  describe("undo (R-RCP-04, Q129–Q131)", () => {
    it("takes back a save and logs its own receipt", async () => {
      const s = await add(["A", "B"], ["New"]);
      const u = await doUndo(s.id);
      expect(await read()).toBe(START);
      expect(u).toMatchObject({
        op: "undo",
        undoes: s.id,
        changed: true,
        removed: ["A", "B"],
        removedHeadings: [["New"]],
        keptHeadings: [],
        provenance: PROV,
      });
      expect(u.change?.before).toContain("- A\n- B\n");
      expect(await deps.log.find(u.id)).toEqual(u);
      expect(receiptText(u)).toContain(`Undid receipt ${s.id} in ${file}: removed "A", "B"`);
    });

    it("works after a restart, with edits elsewhere in the file", async () => {
      const s = await add(["A"]);
      await edit((t) => "intro\n\n" + t + "- [ ] mine\n");
      deps = await start();
      await doUndo(s.id);
      expect(await read()).toBe("intro\n\n" + START + "- [ ] mine\n");
    });

    it("refuses when a line changed, leaves the file alone and says where to look", async () => {
      const s = await add(["A", "B"]);
      await edit((t) => t.replace("- [ ] A", "- [x] A"));
      const before = await read();
      const err = await undoError(s.id);
      expect(err.code).toBe("LINES_CHANGED");
      expect(err.message).toContain('"A" is no longer there as it was saved');
      expect(err.message).toContain(
        source === "vault" ? "version history in Obsidian" : (s.target.commitUrl ?? "?"),
      );
      expect(await read()).toBe(before);
      expect(await deps.log.recent(10)).toHaveLength(1);
    });

    it("keeps a created heading that is in use", async () => {
      const s = await add(["A"], ["New"]);
      await edit((t) => t + "- mine\n");
      const u = await doUndo(s.id);
      expect(u.keptHeadings).toEqual([["New"]]);
      expect(receiptText(u)).toContain("Kept heading New");
      expect(await read()).toBe(START + "\n## New\n- mine\n");
    });

    it("a second undo returns the first one's receipt, even after saving again", async () => {
      const s = await add(["A"]);
      const u = await doUndo(s.id);
      const again = await add(["A"]);
      expect(again.changed).toBe(true);
      deps = await start();
      expect(await doUndo(s.id)).toEqual(u);
      expect(await read()).toContain("- [ ] A\n");
    });

    it("never takes back the same text saved again later (Q174)", async () => {
      const first = await add(["A"]);
      await edit((t) => t.replace("- [ ] A", "- [x] A"));
      const second = await add(["A"]);
      const before = await read();
      expect((await undoError(first.id)).message).toContain(`saved again by receipt ${second.id}`);
      expect(await read()).toBe(before);
    });

    it("two undos at once run once", async () => {
      const s = await add(["A"]);
      const [a, b] = await Promise.all([doUndo(s.id), doUndo(s.id)]);
      expect(a).toEqual(b);
      expect(await read()).toBe(START);
    });

    it("gives one clear result whichever of a retry and an undo goes first", async () => {
      const s = await add(["A"]);
      const [retry] = await Promise.all([add(["A"]), doUndo(s.id)]);
      expect(retry.changed).toBe(false); // the retry was first: skipped, then undone
      expect(await read()).toBe(START);

      const s2 = await add(["B"]);
      const { log } = deps;
      let release!: () => void;
      log.hold = new Promise((r) => (release = r));
      const reached = new Promise<void>((r) => (log.reached = r));
      const undone = doUndo(s2.id);
      await reached; // removed, not yet logged
      const pending = add(["B"]);
      release();
      await undone;
      const late = await pending;
      expect(late.changed).toBe(true); // the undo was first: a new save
      expect(await read()).toBe(START + `- [ ] B\n`);
    });

    it("does not guess after a crash between the undo and its receipt", async () => {
      const s = await add(["A"]);
      deps.log.crash = true;
      await expect(doUndo(s.id)).rejects.toThrow("crash");
      deps = await start();
      expect(await read()).toBe(START);
      const err = await undoError(s.id);
      expect(err.code).toBe("LINES_CHANGED");
      expect(err.message).toContain("no longer there");
    });

    it("refuses an undo, a save that wrote nothing, and an unknown receipt", async () => {
      const s = await add(["A"]);
      const dup = await add(["A"]);
      const nothing = await undoError(dup.id);
      expect(nothing.code).toBe("NOTHING_TO_UNDO");
      expect(nothing.message).toContain(s.id);
      const u = await doUndo(s.id);
      expect((await undoError(u.id)).code).toBe("CANNOT_UNDO_UNDO");
      expect((await undoError(newReceiptId())).code).toBe("RECEIPT_NOT_FOUND");
      for (const id of ["nope", "z".repeat(26)])
        await expect(doUndo(id)).rejects.toMatchObject({ code: "RECEIPT_ID_INVALID" });
    });

    it("never writes to a file that is no longer a destination", async () => {
      const s = await add(["A"]);
      deps = { ...deps, config: { ...deps.config, destinations: [] } };
      await expect(doUndo(s.id)).rejects.toBeInstanceOf(DestinationError);
    });
  });
});

describe.each(["vault", "repo"])("entries with a format on %s (R-FMT-03, R-FMT-04)", (source) => {
  const file = `${source}:Tasks.md`;
  const read = async (): Promise<string> =>
    source === "vault"
      ? readFile(path.join(dir, "sources", "vault", "Tasks.md"), "utf8")
      : (await runGit(origin, ["show", "main:Tasks.md"], env)).stdout;
  const write = async (text: string): Promise<void> => {
    await writeFile(path.join(dir, "sources", "vault", "Tasks.md"), text);
    await writeFile(path.join(seed, "Tasks.md"), text);
    await git(seed, "commit", "-q", "-am", "format");
    await git(seed, "push", "-q", "origin", "HEAD:main");
  };
  const base = { summary: "", level: 0, columns: [], title: [], body: [], position: "last" };
  const field = (name: string) => ({ name, description: name, required: true });
  const part = (name: string) => ({ before: "", field: name, after: "" });
  const FORMATS = {
    item: {
      text: "## A\n\n- one: two\n",
      added: "## A\n\n- one: two\n- x: y\n",
      format: { ...base, title: [{ ...part("a"), after: ": " }, part("b")] },
    },
    row: {
      text: "| A | B |\n|---|---|\n| one | two |\n",
      added: "| A | B |\n|---|---|\n| one | two |\n| x | y |\n",
      format: { ...base, columns: ["A", "B"], body: [[part("a")], [part("b")]] },
    },
    section: {
      text: "# T\n\n## one\n\ntwo\n",
      added: "# T\n\n## one\n\ntwo\n\n## x\n\ny\n",
      format: { ...base, level: 2, title: [part("a")], body: [[part("b")]] },
    },
  };

  it.each(["item", "row", "section"] as const)("saves and undoes: %s", async (kind) => {
    const { text, added, format } = FORMATS[kind];
    await write(text);
    const full = { ...format, kind, fields: [field("a"), field("b")] } as FileFormat;
    deps = { ...deps, formats: { get: () => Promise.resolve(full) } };
    const req = { file, entries: [{ a: "x", b: "y" }], provenance: PROV };
    const s = await save(deps, req);
    expect(await read()).toBe(added);

    const again = await save(deps, req);
    expect(again.changed).toBe(false);
    expect(again.skipped[0]?.savedBy).toBe(s.id);
    expect((await readReceipts(deps, 10)).receipts.at(-1)?.lines).toEqual(["there"]);

    await doUndo(s.id);
    expect(await read()).toBe(text);
    await expect(save(deps, { file, items: [{ text: "x" }], provenance: PROV })).rejects.toThrow(
      "has a format",
    );
  });

  it("refuses entries where no format was approved (R-FMT-01)", async () => {
    await expect(save(deps, { file, entries: [{ a: "x" }], provenance: PROV })).rejects.toThrow(
      "has no format",
    );
    expect(await read()).toBe(START);
  });
});

it("an undo on GitHub is a commit of its own", async () => {
  const s = await save(deps, {
    file: "repo:Tasks.md",
    items: [{ text: "A" }, { text: "B" }],
    provenance: PROV,
  });
  const u = await doUndo(s.id);
  expect(u.target.commit).toBe((await git(origin, "rev-parse", "main")).trim());
  expect(u.target.commitUrl).toContain("/someone/scratch/commit/");
  expect(await git(origin, "log", "-1", "--format=%B", "main")).toBe(
    `sagwan: undo 2 items in Tasks.md\n\nSagwan-Receipt: ${u.id}\n\n`,
  );
});

it("undoes a save logged before 2.8, which stored a sync state", async () => {
  const s = await save(deps, { file: "vault:Tasks.md", items: [{ text: "A" }], provenance: PROV });
  await deps.log.append({ ...s, sync: { state: "not_checked" } } as Receipt);
  await doUndo(s.id);
  expect(await readFile(path.join(dir, "sources/vault/Tasks.md"), "utf8")).toBe(START);
});
