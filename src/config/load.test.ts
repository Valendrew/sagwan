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
    kinds: [task, idea]
  - source: scratch
    file: backlog.md
    kinds: [task]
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
        kinds: ["task", "idea"],
        line: 10,
      },
      {
        id: "scratch:backlog.md",
        source: "scratch",
        file: "backlog.md",
        kinds: ["task"],
        line: 13,
      },
    ]);
  });

  it("accepts the committed example", async () => {
    const text = await readFile(new URL("../../sagwan.example.yaml", import.meta.url), "utf8");
    expect(() => parseConfig(text)).not.toThrow();
  });

  it("names the field and the line of an unknown kind", () => {
    const [p] = problems(base.replace("kinds: [task]", "kinds: [todo]"));
    expect(p).toMatch(/^destinations\[1\]\.kinds\[0\]: .*"task".*"idea".* \(line 15\)$/);
  });

  it("refuses the release 2 kinds (Q92)", () => {
    expect(problems(base.replace("kinds: [task]", "kinds: [fact]"))[0]).toMatch(/kinds\[0\]/);
  });

  it("names a missing field at its parent's line", () => {
    const [p] = problems(base.replace("    branch: main\n", ""));
    expect(p).toMatch(/^sources\.scratch\.branch: .* \(line 5\)$/);
  });

  it("names an unknown key at its own line", () => {
    const [p] = problems(
      base.replace("    kinds: [task]\n", "    kinds: [task]\n    heading: Inbox\n"),
    );
    expect(p).toMatch(/^destinations\[1\]\.heading: .*heading.* \(line 16\)$/);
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
    const [p] = problems(base.replace("kinds: [task]", "kinds: [task"));
    expect(p).toMatch(/\(line \d+\)$/);
  });

  it("refuses an empty file", () => {
    expect(problems("")).toEqual(["the file is empty"]);
  });

  it("merges an identical duplicate with a warning (Q88)", () => {
    const text = base + "  - source: scratch\n    file: backlog.md\n    kinds: [task]\n";
    const { config, warnings } = parseConfig(text);
    expect(config.destinations).toHaveLength(2);
    expect(warnings).toEqual([
      "destinations[1] (line 13) and destinations[2] (line 16) list scratch:backlog.md twice; merged into one",
    ]);
  });

  it("refuses a duplicate with different kinds (Q88)", () => {
    const text = base + "  - source: scratch\n    file: backlog.md\n    kinds: [idea]\n";
    expect(problems(text)).toEqual([
      "destinations[1] (line 13) and destinations[2] (line 16) list scratch:backlog.md with different kinds; keep one entry",
    ]);
  });
});
