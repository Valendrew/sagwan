// `npm run format:learn`: for each file in sagwan.yaml without an approved format, shows how
// Sagwan would write its entries and asks the user (R-FMT-01, Q169). With a file, for example
// `npm run format:learn -- vault:Books.md`, learns that one, again if need be. It sends the
// files' content to the LLM's provider (Q168).
import path from "node:path";
import { createInterface } from "node:readline/promises";
import { findDestination, loadConfig, parseEnv, readInside, sourceDir } from "./config/index.js";
import { anthropicModel, approveFormat, FormatStore, type Terminal } from "./formats/index.js";
import { hideBom } from "./writers/text.js";

// Next to .env, as in Compose; the container's own path doesn't exist out here.
const CONFIG = "config/sagwan.yaml";

const rl = createInterface({ input: process.stdin, output: process.stdout });
let finished = false;
rl.on("SIGINT", () => {
  rl.close();
});
rl.on("close", () => {
  if (finished) return;
  console.log("\nStopped. Formats you said yes to are kept.");
  process.exit(1);
});

const terminal: Terminal = {
  // Control characters in a file could hide part of what the user is approving.
  print: (text) => {
    console.log(text.replace(/(?![\n\t])\p{Cc}/gu, ""));
  },
  ask: (question) => rl.question(question),
};

async function main(): Promise<void> {
  if (!process.stdin.isTTY)
    throw new Error("run this yourself in a terminal: it asks for your approval");
  const env = parseEnv(process.env);
  const key = process.env.SAGWAN_LLM_API_KEY;
  if (!key) throw new Error("SAGWAN_LLM_API_KEY is not set in .env");
  const { config } = await loadConfig(process.env.SAGWAN_CONFIG ?? CONFIG);
  const store = new FormatStore(path.join(env.SAGWAN_DATA_DIR, "formats"));
  const model = anthropicModel(key);

  const wanted = process.argv[2];
  const files = wanted === undefined ? [] : [findDestination(config, wanted)];
  if (wanted === undefined)
    for (const d of config.destinations) if ((await store.get(d.id)) === undefined) files.push(d);
  if (files.length === 0) {
    terminal.print("Every file in sagwan.yaml has an approved format. To learn one again:");
    terminal.print('npm run format:learn -- "<source>:<file>"');
  }

  for (const { id, source, file } of files) {
    terminal.print(`\nLearning ${id} (its content is sent to Anthropic)…`);
    try {
      const text = await readInside(sourceDir(env, source), file);
      if (text === undefined) throw new Error("the file is not on this PC yet");
      const kept = await approveFormat(id, hideBom(text), { model, store, terminal });
      terminal.print(kept ? `Kept: ${id}` : `Not kept: ${id}`);
    } catch (err) {
      // The other files can still be learned.
      terminal.print(`Not learned: ${(err as Error).message}`);
      process.exitCode = 1;
    }
  }
}

try {
  await main();
} catch (err) {
  console.error((err as Error).message);
  process.exitCode = 1;
}
finished = true;
rl.close();
