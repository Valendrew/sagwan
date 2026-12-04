// The shape of sagwan.yaml (R-CFG-01, Q79, Q84–Q86, Q88).
// Release 1: sources are one Obsidian vault and any number of GitHub repositories;
// destinations are single `.md` files, each with the kinds it accepts. No defaults,
// headings, aliases or templates live here: the agent picks the file and heading (Q79, Q86).
import { z } from "zod";
import { checkRelativePath } from "./paths.js";

/** Release 1 kinds (Q92). Facts, preferences and note kinds come back in release 2. */
export const LINE_KINDS = ["task", "idea"] as const;
export type LineKind = (typeof LINE_KINDS)[number];

const name = z
  .string()
  .regex(/^[a-z][a-z0-9-]*$/, "must be lowercase letters, digits and '-', starting with a letter");

const obsidianSource = z.strictObject({
  // The folder is SAGWAN_VAULT_DIR, not set here (Q84).
  type: z.literal("obsidian"),
});

const githubSource = z.strictObject({
  type: z.literal("github"),
  owner: z.string().min(1),
  repo: z.string().min(1),
  branch: z.string().min(1),
});

const source = z.discriminatedUnion("type", [obsidianSource, githubSource]);

const file = z.string().superRefine((value, ctx) => {
  const problem = checkRelativePath(value);
  if (problem) ctx.addIssue({ code: "custom", message: problem });
  else if (!value.endsWith(".md")) ctx.addIssue({ code: "custom", message: "must be a .md file" });
});

const destination = z.strictObject({
  source: name,
  file,
  kinds: z.array(z.enum(LINE_KINDS)).min(1),
});

export const configSchema = z
  .strictObject({
    sources: z.record(name, source),
    destinations: z.array(destination).min(1),
  })
  .superRefine((config, ctx) => {
    const obsidian = Object.entries(config.sources).filter(([, s]) => s.type === "obsidian");
    if (obsidian.length > 1) {
      ctx.addIssue({
        code: "custom",
        path: ["sources", obsidian[1]?.[0] ?? ""],
        message: "only one obsidian source is allowed (there is one SAGWAN_VAULT_DIR)",
      });
    }
    config.destinations.forEach((d, i) => {
      if (!(d.source in config.sources)) {
        ctx.addIssue({
          code: "custom",
          path: ["destinations", i, "source"],
          message: `unknown source "${d.source}"; defined: ${Object.keys(config.sources).join(", ") || "none"}`,
        });
      }
    });
  });

export type RawConfig = z.infer<typeof configSchema>;
export type SourceConfig = z.infer<typeof source>;

export interface Destination {
  /** How tools name the file: `<source>:<file>`, e.g. `vault:Sagwan-test/Tasks.md`. */
  readonly id: string;
  readonly source: string;
  readonly file: string;
  readonly kinds: readonly LineKind[];
  /** 1-based line in sagwan.yaml, for messages. */
  readonly line: number;
}

export interface Config {
  readonly sources: Readonly<Record<string, SourceConfig>>;
  readonly destinations: readonly Destination[];
}
