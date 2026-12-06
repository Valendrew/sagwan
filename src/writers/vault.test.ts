import {
  chmod,
  mkdir,
  mkdtemp,
  readdir,
  readFile,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PathError } from "../config/paths.js";
import { appendItems, MarkdownError } from "../markdown/index.js";
import { newReceiptId } from "../memory/ids.js";
import { KeyedLock } from "./lock.js";
import { WriteError } from "./text.js";
import { prepareTmpDir, VaultWriter, type VaultWriterOptions } from "./vault.js";

let dir: string;
let vault: string;
let tmp: string;
const NOTE = "Sagwan-test/Tasks.md";
const notePath = (): string => path.join(vault, NOTE);

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "sagwan-vault-"));
  vault = path.join(dir, "sources", "vault");
  tmp = path.join(dir, "tmp");
  await mkdir(path.join(vault, "Sagwan-test"), { recursive: true });
  await writeFile(notePath(), "## Tasks\n- [ ] first\n");
  await prepareTmpDir(tmp, [vault]);
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

/** A writer with no quiet period unless a test sets one: setup has just written the note. */
function writer(options: Partial<VaultWriterOptions> = {}): VaultWriter {
  return new VaultWriter({ tmpDir: tmp, quietMs: 0, ...options });
}

/** A transform that appends `text` under `## Tasks`, as `save` will. */
function add(text: string, receiptId = newReceiptId()) {
  return (file: string) => {
    const r = appendItems(file, { heading: ["Tasks"], items: [{ text }], receiptId });
    return { text: r.text, result: r };
  };
}

async function errorOf(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (err) {
    return err;
  }
  throw new Error("expected a rejection");
}

describe("vault writer (R-WRT-03, Q115–Q118)", () => {
  it("replaces the note with the new text and leaves no temp file", async () => {
    const w = writer();
    const out = await w.update(vault, NOTE, add("second"));
    expect(out.changed).toBe(true);
    expect(out.attempts).toBe(1);
    expect(out.before).toBe("## Tasks\n- [ ] first\n");
    expect(await readFile(notePath(), "utf8")).toBe(out.after);
    expect(out.after).toMatch(/^- \[ \] second \^sg-[0-9a-z]{26}-1$/m);
    expect(await readdir(tmp)).toEqual([]);
    expect(out.durationMs).toBeGreaterThanOrEqual(out.lockWaitMs);
  });

  it("lands every one of many parallel writes to one file", async () => {
    const w = writer();
    const texts = Array.from({ length: 25 }, (_, i) => `parallel ${String(i)}`);
    const outs = await Promise.all(texts.map((t) => w.update(vault, NOTE, add(t))));
    const final = await readFile(notePath(), "utf8");
    for (const t of texts) expect(final).toContain(`- [ ] ${t} ^sg-`);
    expect(final.split("\n").filter((l) => l.startsWith("- [ ]"))).toHaveLength(26);
    // Serialised, not rebuilt: each saw the one before it.
    expect(outs.every((o) => o.attempts === 1)).toBe(true);
    expect(Math.max(...outs.map((o) => o.lockWaitMs))).toBeGreaterThan(0);
    expect(await readdir(tmp)).toEqual([]);
  });

  it("does not hold one file's lock for another file", async () => {
    await writeFile(path.join(vault, "Sagwan-test", "Ideas.md"), "## Tasks\n");
    let release!: () => void;
    const held = new Promise<void>((r) => (release = r));
    const w = writer({
      beforeFinalRead: async (file) => {
        if (file.endsWith("Tasks.md")) await held;
      },
    });
    const slow = w.update(vault, NOTE, add("slow"));
    const other = await w.update(vault, "Sagwan-test/Ideas.md", add("fast"));
    expect(other.changed).toBe(true);
    release();
    expect((await slow).changed).toBe(true);
  });

  it("keeps the note's permission bits", async () => {
    await chmod(notePath(), 0o640);
    await writer().update(vault, NOTE, add("second"));
    expect((await stat(notePath())).mode & 0o777).toBe(0o640);
  });

  it("writes nothing when the text is unchanged", async () => {
    const before = await stat(notePath());
    const out = await writer().update(vault, NOTE, add("first"));
    expect(out.changed).toBe(false);
    expect(out.result.skipped).toHaveLength(1);
    expect((await stat(notePath())).ino).toBe(before.ino);
  });

  it("rebuilds from the new text when sync changes the note before the rename (Q117)", async () => {
    let calls = 0;
    const w = writer({
      beforeFinalRead: async (file) => {
        if (calls++ === 0) await writeFile(file, "## Tasks\n- [ ] first\n- [ ] from the phone");
      },
    });
    const id = newReceiptId();
    const out = await w.update(vault, NOTE, add("from Sagwan", id));
    expect(out.attempts).toBe(2);
    const final = await readFile(notePath(), "utf8");
    expect(final).toBe(
      `## Tasks\n- [ ] first\n- [ ] from the phone\n- [ ] from Sagwan ^sg-${id}-1\n`,
    );
    expect(await readdir(tmp)).toEqual([]);
  });

  it("gives up with CONFLICT and writes nothing when the note keeps changing", async () => {
    let n = 0;
    const w = writer({
      beforeFinalRead: async (file) => writeFile(file, `## Tasks\n- [ ] phone ${String(n++)}\n`),
    });
    const err = await errorOf(w.update(vault, NOTE, add("lost")));
    expect(err).toBeInstanceOf(WriteError);
    expect((err as WriteError).code).toBe("CONFLICT");
    expect(await readFile(notePath(), "utf8")).toBe("## Tasks\n- [ ] phone 2\n");
    expect(await readdir(tmp)).toEqual([]);
  });

  it("refuses with FILE_MISSING when the note disappears before the rename", async () => {
    const w = writer({
      beforeFinalRead: async (file) => rm(file),
    });
    const err = await errorOf(w.update(vault, NOTE, add("x")));
    expect((err as WriteError).code).toBe("FILE_MISSING");
    expect(await readdir(tmp)).toEqual([]);
  });

  it("never creates a missing note (Q87)", async () => {
    const err = await errorOf(writer().update(vault, "Sagwan-test/New.md", add("x")));
    expect((err as WriteError).code).toBe("FILE_MISSING");
    expect(await readdir(path.join(vault, "Sagwan-test"))).toEqual(["Tasks.md"]);
  });

  it("refuses a symlinked note (Q82)", async () => {
    await writeFile(path.join(dir, "outside.md"), "## Tasks\n");
    await symlink(path.join(dir, "outside.md"), path.join(vault, "Sagwan-test", "Link.md"));
    const err = await errorOf(writer().update(vault, "Sagwan-test/Link.md", add("x")));
    expect(err).toBeInstanceOf(PathError);
    expect(await readFile(path.join(dir, "outside.md"), "utf8")).toBe("## Tasks\n");
  });

  it("refuses a note that is not UTF-8 and leaves it alone", async () => {
    const bytes = Buffer.from([0x23, 0x20, 0xff, 0x0a]);
    await writeFile(notePath(), bytes);
    const err = await errorOf(writer().update(vault, NOTE, add("x")));
    expect((err as WriteError).code).toBe("FILE_UNREADABLE");
    expect((await readFile(notePath())).equals(bytes)).toBe(true);
  });

  it("keeps a byte-order mark", async () => {
    await writeFile(notePath(), "\uFEFF## Tasks\n");
    await writer().update(vault, NOTE, add("x"));
    expect((await readFile(notePath(), "utf8")).startsWith("\uFEFF## Tasks\n- ")).toBe(true);
  });

  it("passes transform errors through and writes nothing", async () => {
    const err = await errorOf(
      writer().update(vault, NOTE, (text) => {
        const r = appendItems(text, { heading: ["Nope"], items: [{ text: "x" }] });
        return { text: r.text, result: r };
      }),
    );
    expect((err as MarkdownError).code).toBe("HEADING_NOT_FOUND");
    expect(await readFile(notePath(), "utf8")).toBe("## Tasks\n- [ ] first\n");
    expect(await readdir(tmp)).toEqual([]);
  });
});

describe("quiet period (Q119)", () => {
  it("waits when someone else changed the note just now, then writes", async () => {
    await writeFile(notePath(), "## Tasks\n- [ ] from the phone\n");
    const out = await writer({ quietMs: 300 }).update(vault, NOTE, add("after the phone"));
    expect(out.attempts).toBe(2);
    expect(out.durationMs).toBeGreaterThanOrEqual(200);
    expect(await readFile(notePath(), "utf8")).toMatch(/from the phone\n- \[ \] after the phone/);
  });

  it("does not wait for Sagwan's own last write", async () => {
    const w = writer({ quietMs: 300 });
    await new Promise((r) => setTimeout(r, 300)); // let setup's write go quiet
    const first = await w.update(vault, NOTE, add("one"));
    const second = await w.update(vault, NOTE, add("two"));
    expect([first.attempts, second.attempts]).toEqual([1, 1]);
    expect(second.durationMs).toBeLessThan(200);
  });

  it("waits again when sync rewrites Sagwan's last version in place", async () => {
    const w = writer({ quietMs: 300 });
    await new Promise((r) => setTimeout(r, 300));
    await w.update(vault, NOTE, add("one"));
    // `ob` keeps the inode: open with O_TRUNC, write, close.
    const text = await readFile(notePath(), "utf8");
    await writeFile(notePath(), text.replace("one", "ONE"));
    const out = await w.update(vault, NOTE, add("two"));
    expect(out.attempts).toBe(2);
  });

  it("never builds on a note sync has emptied mid-download", async () => {
    const full = "## Tasks\n- [ ] first\n- [ ] from the phone\n";
    let reads = 0;
    const w = writer({
      quietMs: 200,
      // Between Sagwan's two reads, `ob` empties the note and fills it 50 ms later.
      beforeFinalRead: async (file) => {
        if (reads++ > 0) return;
        await writeFile(file, "");
        setTimeout(() => void writeFile(file, full), 50);
      },
    });
    await new Promise((r) => setTimeout(r, 200));
    const id = newReceiptId();
    const out = await w.update(vault, NOTE, add("from Sagwan", id));
    // 1: read, then the note is emptied before the rename; 2: refilled 50 ms ago, still
    // not quiet; 3: quiet, written on top of the full note.
    expect(out.attempts).toBe(3);
    expect(await readFile(notePath(), "utf8")).toBe(`${full}- [ ] from Sagwan ^sg-${id}-1\n`);
  });
});

describe("a note being replaced by `ob` (Q134)", () => {
  it("is left alone until the download is over, and the save survives it", async () => {
    let asked = 0;
    const w = writer({
      replacing: async (root, rel) => {
        expect([root, rel]).toEqual([vault, NOTE]);
        if (asked++ > 0) return false;
        // `ob` was mid-download; by the next look it has overwritten the note.
        await writeFile(notePath(), "## Tasks\n- [ ] from the phone\n");
        return true;
      },
    });
    const id = newReceiptId();
    const out = await w.update(vault, NOTE, add("mine", id));
    expect(out.attempts).toBe(2);
    expect(await readFile(notePath(), "utf8")).toBe(
      `## Tasks\n- [ ] from the phone\n- [ ] mine ^sg-${id}-1\n`,
    );
    expect(await readdir(tmp)).toEqual([]);
  });

  it("gives CONFLICT, with nothing written, when the download doesn't end", async () => {
    const w = writer({ attempts: 2, replacing: () => Promise.resolve(true) });
    const err = await errorOf(w.update(vault, NOTE, add("mine")));
    expect((err as WriteError).code).toBe("CONFLICT");
    expect(await readFile(notePath(), "utf8")).toBe("## Tasks\n- [ ] first\n");
    expect(await readdir(tmp)).toEqual([]);
  });
});

describe("prepareTmpDir (Q115)", () => {
  it("removes temp files a crash left behind, and nothing else", async () => {
    await writeFile(path.join(tmp, "Tasks.md.0123.sagwan.tmp"), "half");
    await writeFile(path.join(tmp, "keep.txt"), "other");
    await prepareTmpDir(tmp, [vault]);
    expect(await readdir(tmp)).toEqual(["keep.txt"]);
  });

  it("refuses a vault on another filesystem", async () => {
    // /proc is always its own filesystem on Linux.
    const err = await errorOf(prepareTmpDir(tmp, [vault, "/proc"]));
    expect((err as WriteError).code).toBe("CROSS_DEVICE");
  });
});

describe("KeyedLock (Q116)", () => {
  it("runs one key in order and forgets keys once free", async () => {
    const lock = new KeyedLock();
    const order: number[] = [];
    await Promise.all(
      [3, 1, 2].map((ms, i) =>
        lock.run("a", async () => {
          await new Promise((r) => setTimeout(r, ms));
          order.push(i);
        }),
      ),
    );
    expect(order).toEqual([0, 1, 2]);
    expect(lock.size).toBe(0);
  });

  it("releases the lock when the holder throws", async () => {
    const lock = new KeyedLock();
    await expect(lock.run("a", () => Promise.reject(new Error("boom")))).rejects.toThrow("boom");
    const { value } = await lock.run("a", () => Promise.resolve(1));
    expect(value).toBe(1);
    expect(lock.size).toBe(0);
  });
});
