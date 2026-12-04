// Loads sagwan.yaml: `yaml` parses it and keeps source positions, `zod` validates it,
// and each problem names the field and its line (R-CFG-01, Q78).
import { readFile } from "node:fs/promises";
import { isNode, LineCounter, parseDocument, type Document } from "yaml";
import { configSchema, type Config, type Destination } from "./schema.js";

export class ConfigError extends Error {
  override readonly name = "ConfigError";
  constructor(
    readonly file: string,
    readonly problems: readonly string[],
  ) {
    super(`${file} is invalid:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
  }
}

export interface Loaded {
  readonly config: Config;
  /** Things that don't stop startup but should be logged, e.g. merged duplicates (Q88). */
  readonly warnings: readonly string[];
}

export async function loadConfig(file: string): Promise<Loaded> {
  let text: string;
  try {
    text = await readFile(file, "utf8");
  } catch (err) {
    throw new ConfigError(file, [`cannot read the file: ${(err as Error).message}`]);
  }
  return parseConfig(text, file);
}

export function parseConfig(text: string, file = "sagwan.yaml"): Loaded {
  const lineCounter = new LineCounter();
  const doc = parseDocument(text, { lineCounter, prettyErrors: false });
  if (doc.errors.length > 0) {
    throw new ConfigError(
      file,
      doc.errors.map((e) => `${e.message} (line ${String(lineCounter.linePos(e.pos[0]).line)})`),
    );
  }

  const data: unknown = doc.toJS();
  if (data === null || data === undefined) throw new ConfigError(file, ["the file is empty"]);

  const parsed = configSchema.safeParse(data);
  if (!parsed.success) {
    throw new ConfigError(
      file,
      parsed.error.issues.map((issue) => {
        let at = issue.path.filter((k) => typeof k !== "symbol");
        // For an unknown key, point at the key itself rather than at its object.
        if (issue.code === "unrecognized_keys" && issue.keys[0]) at = [...at, issue.keys[0]];
        const field = formatPath(at) || "(top level)";
        return `${field}: ${issue.message} (line ${String(lineOf(doc, at, lineCounter))})`;
      }),
    );
  }

  const problems: string[] = [];
  const warnings: string[] = [];
  const byId = new Map<string, { destination: Destination; index: number }>();
  parsed.data.destinations.forEach((d, index) => {
    const id = `${d.source}:${d.file}`;
    const line = lineOf(doc, ["destinations", index], lineCounter);
    const earlier = byId.get(id);
    if (!earlier) {
      byId.set(id, {
        destination: { id, source: d.source, file: d.file, kinds: d.kinds, line },
        index,
      });
      return;
    }
    const at = (i: number, l: number): string => `destinations[${String(i)}] (line ${String(l)})`;
    const both = `${at(earlier.index, earlier.destination.line)} and ${at(index, line)}`;
    const kinds = earlier.destination.kinds;
    if (sameSet(kinds, d.kinds)) warnings.push(`${both} list ${id} twice; merged into one`);
    else problems.push(`${both} list ${id} with different kinds; keep one entry`);
  });
  if (problems.length > 0) throw new ConfigError(file, problems);

  return {
    config: {
      sources: parsed.data.sources,
      destinations: [...byId.values()].map((entry) => entry.destination),
    },
    warnings,
  };
}

type Key = string | number;

function formatPath(at: readonly Key[]): string {
  return at
    .map((k, i) => (typeof k === "number" ? `[${String(k)}]` : i === 0 ? k : `.${k}`))
    .join("");
}

/** The line of the deepest node along `at` that exists (a missing key points at its parent). */
function lineOf(doc: Document, at: readonly Key[], lineCounter: LineCounter): number {
  for (let depth = at.length; depth >= 0; depth--) {
    const node: unknown = depth === 0 ? doc.contents : doc.getIn(at.slice(0, depth), true);
    if (isNode(node) && node.range) return lineCounter.linePos(node.range[0]).line;
  }
  return 1;
}

function sameSet(a: readonly string[], b: readonly string[]): boolean {
  const sa = new Set(a);
  const sb = new Set(b);
  return sa.size === sb.size && [...sa].every((x) => sb.has(x));
}
