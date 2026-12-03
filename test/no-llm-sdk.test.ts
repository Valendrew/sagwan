// R-MEM-06: the server never calls an LLM (Q2). The calling agent does the understanding;
// Sagwan is deterministic. This test fails if an LLM client library enters the dependency tree,
// directly or transitively. Local embedding runtimes (release 2) are not LLM clients and are allowed.
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const LLM_SDKS = [
  /^openai$/,
  /^@anthropic-ai\//,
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

describe("R-MEM-06: no LLM SDK in the dependencies", () => {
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
});
