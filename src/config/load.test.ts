import { readFile } from "node:fs/promises";
import { describe, expect, it } from "vitest";
import { ConfigError, parseConfig } from "./load.js";

const base = `sources:
  vault:
    type: obsidian
  scratch:
    type: github
    owner: someone
    repo: sagwan-scratch
    branch: main
destinations:
  - source: vault
    file: Sagwan-test/Tasks.md
  - source: scratch
    file: backlog.md
`;

function problems(text: string): readonly string[] {
  try {
    parseConfig(text);
  } catch (err) {
    if (err instanceof ConfigError) return err.problems;
    throw err;
  }
  throw new Error("expected a ConfigError");
}

describe("parseConfig (R-CFG-01)", () => {
  it("loads a valid configuration with destination ids and lines", () => {
    const { config, warnings } = parseConfig(base);
    expect(warnings).toEqual([]);
    expect(config.destinations).toEqual([
      {
        id: "vault:Sagwan-test/Tasks.md",
        source: "vault",
        file: "Sagwan-test/Tasks.md",
        line: 10,
      },
      {
        id: "scratch:backlog.md",
        source: "scratch",
        file: "backlog.md",
        line: 12,
      },
    ]);
  });

  it("accepts the committed example", async () => {
    const text = await readFile(new URL("../../sagwan.example.yaml", import.meta.url), "utf8");
    expect(() => parseConfig(text)).not.toThrow();
  });

  it("refuses kinds, which release 1 doesn't have (Q114)", () => {
    const [p] = problems(
      base.replace("file: backlog.md\n", "file: backlog.md\n    kinds: [task]\n"),
    );
    expect(p).toMatch(/^destinations\[1\]\.kinds: .*kinds.* \(line 14\)$/);
  });

  it("names a missing field at its parent's line", () => {
    const [p] = problems(base.replace("    branch: main\n", ""));
    expect(p).toMatch(/^sources\.scratch\.branch: .* \(line 5\)$/);
  });

  it("names an unknown key at its own line", () => {
    const [p] = problems(
      base.replace("file: backlog.md\n", "file: backlog.md\n    heading: Inbox\n"),
    );
    expect(p).toMatch(/^destinations\[1\]\.heading: .*heading.* \(line 14\)$/);
  });

  it("refuses a destination on an undefined source", () => {
    const [p] = problems(base.replace("- source: scratch", "- source: other"));
    expect(p).toMatch(
      /^destinations\[1\]\.source: unknown source "other"; defined: vault, scratch/,
    );
  });

  it.each([
    ["/etc/passwd.md", /absolute/],
    ["../outside.md", /'\.\.'/],
    ["Sagwan-test/../x.md", /'\.\.'/],
    ["Sagwan-test/", /not a folder/],
    ["Sagwan-test/Tasks.txt", /\.md file/],
    ["Sagwan-test//Tasks.md", /empty/],
  ])("refuses the file path %s", (file, message) => {
    const [p] = problems(base.replace("file: backlog.md", `file: "${file}"`));
    expect(p).toMatch(/^destinations\[1\]\.file: /);
    expect(p).toMatch(message);
  });

  it("allows several vaults and repositories (Q97)", () => {
    const text = base.replace(
      "sources:\n",
      "sources:\n  notes:\n    type: obsidian\n  other:\n    type: github\n    owner: x\n    repo: y\n    branch: main\n",
    );
    expect(Object.keys(parseConfig(text).config.sources)).toEqual([
      "notes",
      "other",
      "vault",
      "scratch",
    ]);
  });

  it("reports a YAML syntax error with its line", () => {
    const [p] = problems(base.replace("file: backlog.md", "file: [backlog.md"));
    expect(p).toMatch(/\(line \d+\)$/);
  });

  it("refuses an empty file", () => {
    expect(problems("")).toEqual(["the file is empty"]);
  });

  it("merges an identical duplicate with a warning (Q88)", () => {
    const text = base + "  - source: scratch\n    file: backlog.md\n";
    const { config, warnings } = parseConfig(text);
    expect(config.destinations).toHaveLength(2);
    expect(warnings).toEqual([
      "destinations[1] (line 12) and destinations[2] (line 14) list scratch:backlog.md twice; merged into one",
    ]);
  });
});
