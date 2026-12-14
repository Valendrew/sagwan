import {
  chmod,
  mkdir,
  mkdtemp,
  readFile,
  rename,
  rm,
  stat,
  symlink,
  writeFile,
} from "node:fs/promises";
import { createServer, type AddressInfo, type Server } from "node:net";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { PathError } from "../config/paths.js";
import { appendItems, MarkdownError } from "../markdown/index.js";
import { newReceiptId } from "../memory/ids.js";
import {
  AUTHOR,
  GitHubWriter,
  gitEnv,
  isOutOfDate,
  runGit,
  saveSubject,
  type GitHubWriterOptions,
  type GitSource,
} from "./github.js";
import { WriteError } from "./text.js";

const NOTE = "Sagwan/Tasks.md";
const env = gitEnv(undefined);
let dir: string;
let origin: string;
let other: string;
let source: GitSource;

async function git(cwd: string, ...args: string[]): Promise<string> {
  const r = await runGit(cwd, args, env);
  if (r.code !== 0) throw new Error(`git ${args.join(" ")}: ${r.stderr}`);
  return r.stdout.trim();
}

/** Someone else changes the note on the remote: commit and push from another clone. */
async function pushFromElsewhere(line: string): Promise<void> {
  await git(other, "pull", "-q", "--ff-only", "origin", "main");
  const file = path.join(other, NOTE);
  await writeFile(file, (await readFile(file, "utf8")) + line + "\n");
  await git(other, "commit", "-q", "-am", `elsewhere: ${line}`);
  await git(other, "push", "-q", "origin", "HEAD:main");
}

/** Someone else edits the note on the remote. */
async function editElsewhere(from: string, to: string): Promise<void> {
  await git(other, "pull", "-q", "--ff-only", "origin", "main");
  const file = path.join(other, NOTE);
  await writeFile(file, (await readFile(file, "utf8")).replace(from, to));
  await git(other, "commit", "-q", "-am", "edit elsewhere");
  await git(other, "push", "-q", "origin", "HEAD:main");
}

beforeEach(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "sagwan-github-"));
  origin = path.join(dir, "origin.git");
  other = path.join(dir, "other");
  await git(dir, "init", "-q", "--bare", "-b", "main", origin);
  await git(dir, "clone", "-q", origin, other);
  await git(other, "checkout", "-q", "-b", "main");
  await mkdir(path.join(other, "Sagwan"));
  await writeFile(path.join(other, NOTE), "## Tasks\n- [ ] first\n");
  await git(other, "add", ".");
  await git(other, "commit", "-q", "-m", "seed");
  await git(other, "push", "-q", "origin", "main");
  source = { name: "repo", dir: path.join(dir, "sources", "repo"), url: origin, branch: "main" };
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function ready(options: GitHubWriterOptions = {}): Promise<GitHubWriter> {
  const w = new GitHubWriter(options);
  await w.prepare(source);
  return w;
}

function add(text: string) {
  return (file: string) => {
    const r = appendItems(file, { heading: ["Tasks"], items: [{ text }] });
    return { text: r.text, result: r };
  };
}

function addUnder(heading: string, text: string) {
  return (file: string) => {
    const r = appendItems(file, { heading: [heading], items: [{ text }] });
    return { text: r.text, result: r };
  };
}

function info(receiptId = newReceiptId()) {
  return () => ({
    subject: saveSubject(NOTE, 1, ["Tasks"]),
    receiptId,
  });
}

const originNote = async (): Promise<string> =>
  (await runGit(origin, ["show", `main:${NOTE}`], env)).stdout;
const originHead = (): Promise<string> => git(origin, "rev-parse", "main");
const status = (): Promise<string> => git(source.dir, "status", "--porcelain", "--ignored");

async function errorOf(p: Promise<unknown>): Promise<unknown> {
  try {
    await p;
  } catch (err) {
    return err;
  }
  throw new Error("expected a rejection");
}

describe("GitHub writer (R-GH-01, R-GH-02, R-GH-03, Q120–Q123)", () => {
  it("clones with core.symlinks=false and no credentials in the clone", async () => {
    await ready({ token: "tok-secret-123" });
    expect(await readFile(path.join(source.dir, NOTE), "utf8")).toBe("## Tasks\n- [ ] first\n");
    const config = await readFile(path.join(source.dir, ".git", "config"), "utf8");
    expect(config).toMatch(/symlinks = false/);
    expect(config).not.toContain("tok-secret-123");
  });

  it("commits as Sagwan with the receipt trailer and pushes (R-GH-03)", async () => {
    const w = await ready();
    const id = newReceiptId();
    const out = await w.update(source, NOTE, add("second"), info(id));
    expect(out.changed).toBe(true);
    expect(out.attempts).toBe(1);
    expect(out.commit).toBe(await originHead());
    expect(await originNote()).toBe(`## Tasks\n- [ ] first\n- [ ] second\n`);
    const log = await git(origin, "log", "-1", "--format=%an <%ae>|%cn <%ce>|%B", "main");
    const [author, committer, body] = log.split("|");
    expect(author).toBe(`${AUTHOR.name} <${AUTHOR.email}>`);
    expect(committer).toBe(author);
    expect(body).toBe(`sagwan: save 1 item to ${NOTE} (Tasks)\n\nSagwan-Receipt: ${id}`);
    expect(await status()).toBe("");
  });

  it("rebuilds on the fresh text when a push is rejected (Q122)", async () => {
    let pushed = false;
    const w = await ready({
      beforePush: async () => {
        if (pushed) return;
        pushed = true;
        await pushFromElsewhere("- [ ] from elsewhere");
      },
    });
    const id = newReceiptId();
    const out = await w.update(source, NOTE, add("from Sagwan"), info(id));
    expect(out.attempts).toBe(2);
    expect(out.before).toBe("## Tasks\n- [ ] first\n- [ ] from elsewhere\n");
    expect(await originNote()).toBe(
      `## Tasks\n- [ ] first\n- [ ] from elsewhere\n- [ ] from Sagwan\n`,
    );
    expect(await status()).toBe("");
  });

  it("re-runs the duplicate check on the fresh text", async () => {
    let pushed = false;
    const w = await ready({
      beforePush: async () => {
        if (pushed) return;
        pushed = true;
        await pushFromElsewhere("- [ ] same thing");
      },
    });
    const head = await originHead();
    const out = await w.update(source, NOTE, add("same thing"), info());
    expect(out.changed).toBe(false);
    expect(out.result.skipped).toHaveLength(1);
    expect(await git(origin, "rev-parse", "main~0")).not.toBe(head); // only the other push
    expect(await git(origin, "log", "-1", "--format=%s", "main")).toBe(
      "elsewhere: - [ ] same thing",
    );
  });

  it("gives up with CONFLICT and leaves the clone clean at the remote", async () => {
    let n = 0;
    const w = await ready({
      beforePush: async () => pushFromElsewhere(`- [ ] elsewhere ${String(n++)}`),
    });
    const err = await errorOf(w.update(source, NOTE, add("lost"), info()));
    expect((err as WriteError).code).toBe("CONFLICT");
    expect(await originNote()).not.toContain("lost");
    expect(await status()).toBe("");
    expect(await git(source.dir, "rev-parse", "HEAD")).toBe(await originHead());
  });

  it("runs writes to one repository one at a time (R-GH-02)", async () => {
    const w = await ready();
    const texts = Array.from({ length: 8 }, (_, i) => `parallel ${String(i)}`);
    const outs = await Promise.all(texts.map((t) => w.update(source, NOTE, add(t), info())));
    const final = await originNote();
    for (const t of texts) expect(final).toContain(`- [ ] ${t}\n`);
    expect(outs.every((o) => o.attempts === 1)).toBe(true);
    expect(await git(origin, "rev-list", "--count", "main")).toBe("9");
  });

  it("writes nothing when the text is unchanged", async () => {
    const w = await ready();
    const head = await originHead();
    const out = await w.update(source, NOTE, add("first"), info());
    expect(out.changed).toBe(false);
    expect(out.commit).toBeUndefined();
    expect(await originHead()).toBe(head);
  });

  describe("a clone behind the remote", () => {
    it("saves an item ticked on GitHub since, instead of calling it a duplicate", async () => {
      const w = await ready();
      await editElsewhere("- [ ] first", "- [x] first");
      const id = newReceiptId();
      const out = await w.update(source, NOTE, add("first"), info(id));
      expect(out.changed).toBe(true);
      expect(out.attempts).toBe(2);
      expect(await originNote()).toBe(`## Tasks\n- [x] first\n- [ ] first\n`);
    });

    it("finds a heading added on GitHub since", async () => {
      const w = await ready();
      await editElsewhere("## Tasks", "## New\n\n## Tasks");
      const out = await w.update(source, NOTE, addUnder("New", "x"), info());
      expect(out.changed).toBe(true);
      expect(await originNote()).toBe("## New\n- x\n\n## Tasks\n- [ ] first\n");
    });

    it("finds a file added on GitHub since", async () => {
      const w = await ready();
      await writeFile(path.join(other, "Sagwan", "New.md"), "## Tasks\n");
      await git(other, "add", ".");
      await git(other, "commit", "-q", "-m", "new file");
      await git(other, "push", "-q", "origin", "HEAD:main");
      expect((await w.update(source, "Sagwan/New.md", add("x"), info())).changed).toBe(true);
    });

    it("still refuses when the fresh text gives the same answer", async () => {
      const w = await ready();
      await pushFromElsewhere("- [ ] unrelated");
      const err = await errorOf(w.update(source, NOTE, addUnder("Nope", "x"), info()));
      expect((err as MarkdownError).code).toBe("HEADING_NOT_FOUND");
      const out = await w.update(source, NOTE, add("unrelated"), info());
      expect(out.changed).toBe(false);
      expect(await status()).toBe("");
    });

    it("doesn't say 'already there' when GitHub can't be reached", async () => {
      const w = await ready();
      await rename(origin, origin + ".gone");
      const dup = await errorOf(w.update(source, NOTE, add("first"), info()));
      expect((dup as WriteError).code).toBe("GIT_FAILED");
      // A refusal stays the refusal: nothing was written either way.
      const refused = await errorOf(w.update(source, NOTE, addUnder("Nope", "x"), info()));
      expect((refused as MarkdownError).code).toBe("HEADING_NOT_FOUND");
      expect(await status()).toBe("");
    });
  });

  it("never runs a hook from the clone", async () => {
    const w = await ready();
    const hook = path.join(source.dir, ".git", "hooks", "pre-commit");
    const marker = path.join(dir, "hook-ran");
    await writeFile(hook, `#!/bin/sh\ntouch ${marker}\n`);
    await chmod(hook, 0o755);
    await w.update(source, NOTE, add("second"), info());
    await expect(stat(marker)).rejects.toThrow();
  });

  it("refuses files and folders git records as links (Q82)", async () => {
    await symlink("Tasks.md", path.join(other, "Sagwan", "Link.md"));
    await symlink("Sagwan", path.join(other, "linked"));
    await git(other, "add", ".");
    await git(other, "commit", "-q", "-m", "links");
    await git(other, "push", "-q", "origin", "main");
    const w = await ready();
    for (const rel of ["Sagwan/Link.md", "linked/Tasks.md"]) {
      const err = await errorOf(w.update(source, rel, add("x"), info()));
      expect(err).toBeInstanceOf(PathError);
      expect((err as PathError).code).toBe("SYMLINK");
    }
    expect(await git(origin, "log", "-1", "--format=%s", "main")).toBe("links");
  });

  it("never creates a missing file (Q87)", async () => {
    const w = await ready();
    const err = await errorOf(w.update(source, "Sagwan/New.md", add("x"), info()));
    expect((err as WriteError).code).toBe("FILE_MISSING");
    expect(await status()).toBe("");
  });

  it("passes transform errors through and leaves the clone clean", async () => {
    const w = await ready();
    const err = await errorOf(
      w.update(
        source,
        NOTE,
        (text) => {
          const r = appendItems(text, { heading: ["Nope"], items: [{ text: "x" }] });
          return { text: r.text, result: r };
        },
        info(),
      ),
    );
    expect((err as MarkdownError).code).toBe("HEADING_NOT_FOUND");
    expect(await status()).toBe("");
  });

  it("says a push that got no answer may have landed, token scrubbed (Q128)", async () => {
    const token = "tok-secret-456";
    const w = await ready({
      token,
      beforePush: async () => rename(origin, origin + ".gone"),
    });
    const err = await errorOf(w.update(source, NOTE, add("x"), info()));
    expect((err as WriteError).code).toBe("PUSH_UNCERTAIN");
    expect((err as Error).message).not.toContain(token);
    expect(await status()).toBe(""); // the local commit is dropped
    await rename(origin + ".gone", origin);
    expect(await originNote()).not.toContain("- [ ] x");
  });

  it("fails with GIT_FAILED when the remote itself refuses the push", async () => {
    const w = await ready();
    await git(origin, "config", "receive.denyCurrentBranch", "refuse");
    await git(origin, "config", "core.bare", "false"); // main is now "checked out" there
    const err = await errorOf(w.update(source, NOTE, add("x"), info()));
    expect((err as WriteError).code).toBe("GIT_FAILED");
    expect((err as Error).message).toContain("[remote rejected]"); // the remote's reason
    expect(await status()).toBe("");
  });

  // What GitHub really answers (ticket 2.11); two local pushes don't reproduce it reliably.
  it.each([
    ["[rejected] (fetch first)", true],
    ["[rejected] (non-fast-forward)", true],
    [
      "[remote rejected] (cannot lock ref 'refs/heads/main': is at 16d4ef30 but expected 69e4f75a)",
      true,
    ],
    ["[remote rejected] (cannot lock ref 'refs/heads/main': Permission denied)", false],
    ["[remote rejected] (protected branch hook declined)", false],
    ["[remote rejected] (pre-receive hook declined)", false],
  ])("retries only a push that came too late: %s → %s", (answer, retry) => {
    const line = `!\tHEAD:refs/heads/main\t${answer}`;
    expect(isOutOfDate(`To https://github.com/o/r.git\n${line}\nDone\n`)).toBe(retry);
  });

  it("writes once when a push lands but its answer is lost (R-WRT-05, Q128)", async () => {
    let lost = false;
    const w = await ready({
      beforePush: async () => {
        if (lost) return;
        lost = true;
        // Sagwan's commit reaches the remote, then the remote goes away.
        await git(other, "pull", "-q", source.dir, "main");
        await git(other, "push", "-q", "origin", "HEAD:main");
        await rename(origin, origin + ".gone");
      },
    });
    const id = newReceiptId();
    const err = await errorOf(w.update(source, NOTE, add("once"), info(id)));
    expect((err as WriteError).code).toBe("PUSH_UNCERTAIN");
    expect((err as Error).message).toContain(id);
    await rename(origin + ".gone", origin);
    const retry = await w.update(source, NOTE, add("once"), info());
    expect(retry.changed).toBe(false);
    expect(retry.result.skipped).toHaveLength(1);
    expect(await originNote()).toBe(`## Tasks\n- [ ] first\n- [ ] once\n`);
  });
});

describe("a connection that goes silent", () => {
  let silent: Server;
  let url: string;

  beforeEach(async () => {
    // Takes connections and never answers. git hanging up is not an error here.
    silent = createServer((socket) => socket.on("error", () => undefined).resume());
    await new Promise<void>((resolve) => silent.listen(0, "127.0.0.1", resolve));
    url = `http://127.0.0.1:${String((silent.address() as AddressInfo).port)}/repo.git`;
  });

  afterEach(async () => {
    await new Promise((resolve) => silent.close(resolve));
  });

  it("ends a clone", async () => {
    const w = new GitHubWriter({ silentSeconds: 1 });
    const err = await errorOf(w.prepare({ ...source, url }));
    expect((err as WriteError).code).toBe("GIT_FAILED");
  }, 10_000);

  it("ends a push, and the next write to the repository works", async () => {
    let stalled = false;
    const w = await ready({
      silentSeconds: 1,
      beforePush: async () => {
        if (stalled) return;
        stalled = true;
        await git(source.dir, "config", "remote.origin.pushurl", url);
      },
    });
    const err = await errorOf(w.update(source, NOTE, add("once"), info()));
    expect((err as WriteError).code).toBe("PUSH_UNCERTAIN");
    await git(source.dir, "config", "--unset", "remote.origin.pushurl");
    expect((await w.update(source, NOTE, add("once"), info())).changed).toBe(true);
    expect(await originNote()).toBe(`## Tasks\n- [ ] first\n- [ ] once\n`);
  }, 10_000);
});

describe("prepare (Q123)", () => {
  it("resets an existing clone: drops unpushed commits and stray files, takes new commits", async () => {
    const w = await ready();
    await writeFile(path.join(source.dir, NOTE), "half-written");
    await writeFile(path.join(source.dir, "stray.md"), "x");
    await pushFromElsewhere("- [ ] newer");
    await w.prepare(source);
    expect(await readFile(path.join(source.dir, NOTE), "utf8")).toBe(
      "## Tasks\n- [ ] first\n- [ ] newer\n",
    );
    expect(await status()).toBe("");
  });

  it("refuses a clone of another remote", async () => {
    await ready();
    const err = await errorOf(new GitHubWriter().prepare({ ...source, url: other }));
    expect((err as WriteError).code).toBe("SOURCE_MISMATCH");
  });

  it("refuses a folder that is not empty and not a clone", async () => {
    await mkdir(source.dir, { recursive: true });
    await writeFile(path.join(source.dir, "notes.md"), "mine");
    const err = await errorOf(new GitHubWriter().prepare(source));
    expect((err as WriteError).code).toBe("SOURCE_MISMATCH");
    expect(await readFile(path.join(source.dir, "notes.md"), "utf8")).toBe("mine");
  });
});

describe("git environment (Q120, Q121)", () => {
  it("gives the token only through the credential helper", async () => {
    const token = "tok-secret-789";
    const e = gitEnv(token);
    const values = Object.entries(e)
      .filter(([k]) => k.startsWith("GIT_"))
      .map(([, v]) => v ?? "");
    expect(values.some((v) => v.includes(token))).toBe(false);
    const r = await runGit(dir, ["credential", "fill"], e, "protocol=https\nhost=github.com\n\n");
    expect(r.code).toBe(0);
    expect(r.stdout).toContain("username=x-access-token\n");
    expect(r.stdout).toContain(`password=${token}\n`);
  });

  it("survives git exiting without reading its input (EPIPE)", async () => {
    // A command that never reads stdin, given more than a pipe buffer: the write fails.
    for (let i = 0; i < 20; i++) {
      const r = await runGit(dir, ["--version"], env, "x".repeat(1 << 20));
      expect(r.code).toBe(0);
    }
  });

  it("leaves other host variables out", () => {
    process.env.SAGWAN_TEST_OTHER_SECRET = "x";
    try {
      expect(gitEnv("t").SAGWAN_TEST_OTHER_SECRET).toBeUndefined();
    } finally {
      delete process.env.SAGWAN_TEST_OTHER_SECRET;
    }
  });

  it("names the file, the count and the heading in the subject", () => {
    expect(saveSubject("A/Tasks.md", 2, ["Work", "CI"])).toBe(
      "sagwan: save 2 items to A/Tasks.md (Work › CI)",
    );
    expect(saveSubject("Tasks.md", 1, [])).toBe("sagwan: save 1 item to Tasks.md");
  });
});
