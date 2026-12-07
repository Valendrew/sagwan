// The conversation in which the user approves a file's format, corrects it or refuses it
// (R-FMT-01, Q169).
import { FormatError, learnFormat, type FormatModel, type LearnedFormat } from "./learn.js";
import type { FormatStore } from "./store.js";

export interface Terminal {
  print(text: string): void;
  ask(question: string): Promise<string>;
}

const KINDS = { item: "a list item", row: "a table row", section: "a heading with text" };

/** Learns a format and keeps it only if the user says yes. Returns whether it was kept. */
export async function approveFormat(
  id: string,
  fileText: string,
  deps: { readonly model: FormatModel; readonly store: FormatStore; readonly terminal: Terminal },
): Promise<boolean> {
  const { model, store, terminal } = deps;
  let learned = await learnFormat(fileText, model);
  for (;;) {
    terminal.print(`\n${describe(learned)}\n`);
    const answer = (await terminal.ask("Use it? yes, no, or say what to change: ")).trim();
    if (/^(y|yes)$/i.test(answer)) {
      await store.approve(id, learned.format);
      return true;
    }
    if (/^(n|no)$/i.test(answer)) return false;
    if (answer === "") continue;
    terminal.print("Changing it…");
    try {
      learned = await learnFormat(fileText, model, { format: learned.format, request: answer });
    } catch (err) {
      if (!(err instanceof FormatError)) throw err;
      terminal.print(`That change didn't work: ${err.message}. This is the format as it was:`);
    }
  }
}

function describe({ format, total, matched, sample, different }: LearnedFormat): string {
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
