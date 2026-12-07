import { mkdtemp, readdir, rm, stat, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterEach, beforeEach, describe, expect, it } from "vitest";
import { approveFormat } from "./approve.js";
import type { FormatModel } from "./learn.js";
import type { FileFormat } from "./schema.js";
import { FormatStore } from "./store.js";

const FILE = "- 1 May: Buy milk\n- 2 May: Call\n";
const ID = "vault:Notes/Tasks.md";
const FORMAT: FileFormat = {
  kind: "item",
  summary: "A dated task.",
  level: 0,
  columns: [],
  fields: [
    { name: "date", description: "The day", required: true },
    { name: "task", description: "What to do", required: true },
  ],
  title: [
    { before: "", field: "date", after: ": " },
    { before: "", field: "task", after: "" },
  ],
  body: [],
  position: "last",
};
const CHANGED: FileFormat = { ...FORMAT, position: "first" };
const WRONG: FileFormat = { ...FORMAT, kind: "row" };

let dir: string;
let store: FormatStore;
beforeEach(async () => {
  dir = path.join(await mkdtemp(path.join(tmpdir(), "sagwan-formats-")), "formats");
  store = new FormatStore(dir);
});
afterEach(async () => {
  await rm(path.dirname(dir), { recursive: true });
});

/** Runs the conversation with the model's and the user's answers, in order. */
async function run(formats: FileFormat[], answers: string[]) {
  const prompts: string[] = [];
  const printed: string[] = [];
  const model: FormatModel = ({ prompt }) => {
    prompts.push(prompt);
    return Promise.resolve(formats[prompts.length - 1]);
  };
  const kept = await approveFormat(ID, FILE, {
    model,
    store,
    terminal: {
      print: (t) => printed.push(t),
      ask: async () => {
        // Nothing may be kept before the user has answered.
        expect(await store.get(ID)).toBeUndefined();
        const answer = answers.shift();
        if (answer === undefined) throw new Error("asked too often");
        return answer;
      },
    },
  });
  return { kept, prompts, printed: printed.join("\n") };
}

describe("approveFormat", () => {
  it("keeps the format once the user says yes, having shown it", async () => {
    const { kept, printed } = await run([FORMAT], ["Yes "]);
    expect(kept).toBe(true);
    expect(printed).toContain("A dated task.");
    expect(printed).toContain("2 of 2 entries");
    expect(printed).toContain("- task: Buy milk");
    expect(await store.get(ID)).toEqual(FORMAT);
  });

  it("keeps nothing if the user says no", async () => {
    expect((await run([FORMAT], ["no"])).kept).toBe(false);
    expect(await store.get(ID)).toBeUndefined();
  });

  it("asks again after an empty answer", async () => {
    const { kept, prompts } = await run([FORMAT], ["", "y"]);
    expect(kept).toBe(true);
    expect(prompts).toHaveLength(1);
  });

  it("passes the user's correction to the model and shows the result", async () => {
    const { prompts, printed } = await run([FORMAT, CHANGED], ["new ones at the top", "yes"]);
    expect(prompts[1]).toContain("new ones at the top");
    expect(prompts[1]).toContain(JSON.stringify(FORMAT));
    expect(printed).toContain("New entries go before the others.");
    expect(await store.get(ID)).toEqual(CHANGED);
  });

  it("repeats the correction when the model has to try again", async () => {
    const { prompts } = await run([FORMAT, WRONG, CHANGED], ["new ones at the top", "yes"]);
    expect(prompts[2]).toContain("new ones at the top");
    expect(prompts[2]).toContain("a row has no title");
  });

  it("goes back to the earlier format if a correction doesn't fit the file", async () => {
    const { printed } = await run([FORMAT, WRONG, WRONG], ["make it a table", "yes"]);
    expect(printed).toContain("That change didn't work");
    expect(await store.get(ID)).toEqual(FORMAT);
  });
});

describe("FormatStore", () => {
  it("keeps one format per file and replaces it when approved again", async () => {
    const other = `vault:${"long/".repeat(80)}Tasks.md`;
    await store.approve(ID, FORMAT);
    await store.approve(other, FORMAT);
    await store.approve(ID, CHANGED);
    expect(await new FormatStore(dir).get(ID)).toEqual(CHANGED);
    expect(await store.get(other)).toEqual(FORMAT);
    expect(await readdir(dir)).toHaveLength(2);
  });

  it("is readable only by the user", async () => {
    await store.approve(ID, FORMAT);
    const [file = ""] = await readdir(dir);
    expect((await stat(path.join(dir, file))).mode & 0o077).toBe(0);
  });

  it.each(["{", "{}", JSON.stringify({ id: "vault:Other.md", approvedAt: "", format: FORMAT })])(
    "refuses a damaged file, and a new approval repairs it: %s",
    async (content) => {
      await store.approve(ID, FORMAT);
      const [file = ""] = await readdir(dir);
      await writeFile(path.join(dir, file), content);
      await expect(store.get(ID)).rejects.toThrow("damaged");
      await store.approve(ID, FORMAT);
      expect(await store.get(ID)).toEqual(FORMAT);
    },
  );
});
