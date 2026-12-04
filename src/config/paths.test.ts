import { constants } from "node:fs";
import { mkdir, mkdtemp, rm, symlink, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { DestinationError, findDestination } from "./destinations.js";
import { parseConfig } from "./load.js";
import { openNoFollow, PathError, readInside, resolveInside } from "./paths.js";

let dir: string;
let vault: string;

beforeAll(async () => {
  dir = await mkdtemp(path.join(tmpdir(), "sagwan-paths-"));
  vault = path.join(dir, "vault");
  await mkdir(path.join(vault, "Sagwan-test"), { recursive: true });
  await writeFile(path.join(vault, "Sagwan-test", "Tasks.md"), "# Tasks\n");
  await writeFile(path.join(dir, "secret.env"), "TOKEN=outside\n");
  await mkdir(path.join(dir, "elsewhere"));
  await writeFile(path.join(dir, "elsewhere", "Tasks.md"), "outside\n");
  // A symlinked file and a symlinked parent folder, both pointing out of the vault.
  await symlink(path.join(dir, "secret.env"), path.join(vault, "Sagwan-test", "notes.md"));
  await symlink(path.join(dir, "elsewhere"), path.join(vault, "linked"));
});

afterAll(async () => {
  await rm(dir, { recursive: true, force: true });
});

async function refusal(rel: string): Promise<PathError> {
  try {
    await resolveInside(vault, rel);
  } catch (err) {
    if (err instanceof PathError) return err;
    throw err;
  }
  throw new Error(`expected ${rel} to be refused`);
}

describe("path guard (R-WRT-04, Q82)", () => {
  it("resolves a file inside the source", async () => {
    const r = await resolveInside(vault, "Sagwan-test/Tasks.md");
    expect(r.exists).toBe(true);
    expect(await readInside(vault, "Sagwan-test/Tasks.md")).toBe("# Tasks\n");
  });

  it("reports a missing file without failing", async () => {
    expect((await resolveInside(vault, "Sagwan-test/Missing.md")).exists).toBe(false);
    expect((await resolveInside(vault, "No-folder/Missing.md")).exists).toBe(false);
  });

  it.each(["../secret.env", "Sagwan-test/../../secret.env", "/etc/passwd", "C:/x.md"])(
    "refuses %s before touching the disk",
    async (rel) => {
      expect((await refusal(rel)).code).toBe("PATH_INVALID");
    },
  );

  it("refuses a symlinked file", async () => {
    const err = await refusal("Sagwan-test/notes.md");
    expect(err.code).toBe("SYMLINK");
    await expect(readInside(vault, "Sagwan-test/notes.md")).rejects.toThrow(/symlink/);
  });

  it("refuses a symlinked parent folder", async () => {
    const err = await refusal("linked/Tasks.md");
    expect(err.code).toBe("SYMLINK");
    expect(err.message).toBe("linked is a symlink; Sagwan never follows links");
  });

  it("refuses a folder where a file is expected", async () => {
    expect((await refusal("Sagwan-test")).code).toBe("PATH_INVALID");
  });

  it("opens with O_NOFOLLOW, so a link at the last step is refused by the kernel", async () => {
    await expect(
      openNoFollow(path.join(vault, "Sagwan-test", "notes.md"), constants.O_RDONLY),
    ).rejects.toMatchObject({ code: "SYMLINK" });
  });
});

describe("findDestination (R-TOOL-10)", () => {
  const { config } = parseConfig(`sources:
  vault: { type: obsidian }
destinations:
  - { source: vault, file: Sagwan-test/Tasks.md, kinds: [task, idea] }
  - { source: vault, file: Sagwan-test/Ideas.md, kinds: [idea] }
`);

  it("finds a configured file that accepts the kind", () => {
    expect(findDestination(config, "vault:Sagwan-test/Ideas.md", "idea").file).toBe(
      "Sagwan-test/Ideas.md",
    );
  });

  it("refuses an unconfigured file and lists the allowed ones", () => {
    try {
      findDestination(config, "vault:Private/Diary.md", "task");
      expect.unreachable();
    } catch (err) {
      expect(err).toBeInstanceOf(DestinationError);
      expect(err).toMatchObject({
        code: "NOT_A_DESTINATION",
        allowed: ["vault:Sagwan-test/Tasks.md"],
      });
    }
  });

  it("refuses a file that doesn't accept the kind", () => {
    expect(() => findDestination(config, "vault:Sagwan-test/Ideas.md", "task")).toThrow(
      "vault:Sagwan-test/Ideas.md does not accept task. Files that do: vault:Sagwan-test/Tasks.md",
    );
  });
});
