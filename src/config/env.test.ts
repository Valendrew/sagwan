import { describe, expect, it } from "vitest";
import { checkEnvForConfig, EnvError, parseEnv, secretValues } from "./env.js";
import { parseConfig } from "./load.js";

const config = parseConfig(`sources:
  vault: { type: obsidian }
  scratch: { type: github, owner: o, repo: r, branch: main }
destinations:
  - { source: vault, file: Tasks.md }
`).config;

describe("parseEnv (R-CFG-02)", () => {
  it("applies defaults and treats empty values as unset", () => {
    const env = parseEnv({ SAGWAN_GITHUB_TOKEN: "", SAGWAN_PORT: "" });
    expect(env).toEqual({
      SAGWAN_PORT: 3000,
      SAGWAN_PUBLIC_PORT: 3001,
      SAGWAN_HOST: "127.0.0.1",
      SAGWAN_DATA_DIR: "/data/sagwan",
      SAGWAN_CONFIG: "/config/sagwan.yaml",
      SAGWAN_READ_ONLY: false,
    });
  });

  it("parses the port and read-only flag", () => {
    const env = parseEnv({ SAGWAN_PORT: "8080", SAGWAN_READ_ONLY: "true" });
    expect(env.SAGWAN_PORT).toBe(8080);
    expect(env.SAGWAN_READ_ONLY).toBe(true);
  });

  it("accepts only an https origin as the public URL", () => {
    const url = (v: string) => parseEnv({ SAGWAN_PUBLIC_URL: v }).SAGWAN_PUBLIC_URL;
    expect(url("https://Sagwan.example.ts.net/")).toBe("https://sagwan.example.ts.net");
    expect(url("")).toBeUndefined();
    for (const bad of ["http://a.example", "https://a.example/mcp", "https://u:p@a.example", "a"])
      expect(() => url(bad), bad).toThrow("SAGWAN_PUBLIC_URL");
  });

  it("names the variable but never prints its value", () => {
    const err = (() => {
      try {
        parseEnv({ SAGWAN_PORT: "not-a-port-s3cr3t", SAGWAN_READ_ONLY: "yes-s3cr3t" });
      } catch (e) {
        return e as EnvError;
      }
      throw new Error("expected an EnvError");
    })();
    expect(err.problems.map((p) => p.split(":")[0])).toEqual(["SAGWAN_PORT", "SAGWAN_READ_ONLY"]);
    expect(err.message).not.toContain("s3cr3t");
  });

  it("requires the variables the configured sources need", () => {
    expect(() => {
      checkEnvForConfig(parseEnv({}), config);
    }).toThrow("environment is invalid:\n  - SAGWAN_GITHUB_TOKEN: required");
    expect(() => {
      checkEnvForConfig(parseEnv({ SAGWAN_GITHUB_TOKEN: "ghp_x" }), config);
    }).not.toThrow();
  });

  it("collects the values of the secret variables that are set", () => {
    expect(
      secretValues({
        SAGWAN_BEARER_TOKEN: "bearer-value",
        OBSIDIAN_AUTH_TOKEN: "",
        SAGWAN_PORT: "3000",
      }),
    ).toEqual(["bearer-value"]);
  });
});
