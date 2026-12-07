// R-MEM-06: only the format learner calls an LLM (Q2, Q168); everything else in Sagwan is
// deterministic. These tests fail if another LLM client library enters the dependency tree,
// directly or transitively, or if other code imports this one. Local embedding runtimes
// (release 2) are not LLM clients and are allowed.
import { readdirSync, readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const LLM_SDKS = [
  /^openai$/,
  /^@anthropic-ai\/(?!sdk$)/,
  /^@google\/(generative-ai|genai)$/,
  /^@google-cloud\/vertexai$/,
  /^(langchain|@langchain\/.+)$/,
  /^(llamaindex|@llamaindex\/.+)$/,
  /^ai$/,
  /^@ai-sdk\//,
  /^cohere-ai$/,
  /^@mistralai\//,
  /^ollama$/,
  /^groq-sdk$/,
  /^replicate$/,
  /^together-ai$/,
  /^@huggingface\/inference$/,
];

interface PackageJson {
  dependencies?: Record<string, string>;
  devDependencies?: Record<string, string>;
}
interface PackageLock {
  packages: Record<string, unknown>;
}

const readJson = (path: string): unknown => JSON.parse(readFileSync(path, "utf8"));
const isLlmSdk = (name: string) => LLM_SDKS.some((pattern) => pattern.test(name));

describe("R-MEM-06: an LLM only for the format learner", () => {
  it("package.json declares none", () => {
    const pkg = readJson("package.json") as PackageJson;
    const names = [
      ...Object.keys(pkg.dependencies ?? {}),
      ...Object.keys(pkg.devDependencies ?? {}),
    ];
    expect(names.filter(isLlmSdk)).toEqual([]);
  });

  it("package-lock.json installs none, even transitively", () => {
    const lock = readJson("package-lock.json") as PackageLock;
    const names = Object.keys(lock.packages)
      .filter((path) => path.includes("node_modules/"))
      .map((path) => path.slice(path.lastIndexOf("node_modules/") + "node_modules/".length));
    expect(names.filter(isLlmSdk)).toEqual([]);
  });

  it("only src/formats/anthropic.ts imports the Anthropic SDK", () => {
    const importers = readdirSync("src", { recursive: true, encoding: "utf8" })
      .filter((f) => f.endsWith(".ts") && !f.endsWith(".test.ts"))
      .filter((f) => readFileSync(`src/${f}`, "utf8").includes("@anthropic-ai/"));
    expect(importers).toEqual(["formats/anthropic.ts"]);
  });
});
