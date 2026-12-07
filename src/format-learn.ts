// `npm run format:learn -- <file.md>`: shows how Sagwan would write entries in a file. It sends
// the file's content to the LLM's provider (Q168), and saves nothing.
import { readFile } from "node:fs/promises";
import { anthropicModel, FormatError, learnFormat, type LearnedFormat } from "./formats/index.js";
import { hideBom } from "./writers/text.js";

const KINDS = { item: "a list item", row: "a table row", section: "a heading with text" };

function show({ format, total, matched, sample, different }: LearnedFormat): string {
  const out = [
    `Each entry is ${KINDS[format.kind]}. ${format.summary}`,
    `New entries go ${format.position === "first" ? "before" : "after"} the others.`,
    "",
    "Fields:",
    ...format.fields.map((f) => `- ${f.name}${f.required ? "" : " (optional)"}: ${f.description}`),
    "",
    `Checked: ${String(matched)} of ${String(total)} entries are written exactly like this.`,
  ];
  if (sample) {
    out.push("", "One of them:", "", sample.source, "", "Its fields:");
    for (const [name, value] of Object.entries(sample.values)) out.push(`- ${name}: ${value}`);
  }
  if (different.length > 0) {
    out.push("", "Written differently:");
    for (const d of different) out.push(`- ${d.split("\n")[0] ?? ""}`);
  }
  return out.join("\n");
}

async function main(): Promise<string | undefined> {
  const [file] = process.argv.slice(2);
  if (file?.endsWith(".md") !== true) return "Use: npm run format:learn -- <file.md>";
  const key = process.env.SAGWAN_LLM_API_KEY;
  if (!key) return "SAGWAN_LLM_API_KEY is not set in .env";
  const text = hideBom(await readFile(file, "utf8"));
  console.log(show(await learnFormat(text, anthropicModel(key))));
  return undefined;
}

try {
  const problem = await main();
  if (problem !== undefined) {
    console.error(problem);
    process.exitCode = 1;
  }
} catch (err) {
  console.error(err instanceof FormatError ? err.message : `Failed: ${(err as Error).message}`);
  process.exitCode = 1;
}
