import { describe, expect, it } from "vitest";
import { createLogger } from "../log.js";
import { secretValues } from "./env.js";
import { createRedactor, REDACTED } from "./redact.js";

const env = {
  SAGWAN_BEARER_TOKEN: "Zm9vYmFyYmF6cXV4LWJlYXJlcg==",
  SAGWAN_GITHUB_TOKEN: "github_pat_11AAAAexampleexample",
};

function logged(fields: Record<string, unknown>, msg = "event"): string {
  const lines: string[] = [];
  const logger = createLogger({
    redact: createRedactor(secretValues(env)),
    write: (l) => lines.push(l),
    now: () => new Date("2026-12-04T10:00:00Z"),
  });
  logger.info(msg, fields);
  return lines.join("\n");
}

describe("log redaction (R-CFG-02)", () => {
  it("removes secret values from messages and nested fields", () => {
    const out = logged(
      {
        request: {
          url: `https://x/?t=${env.SAGWAN_GITHUB_TOKEN}`,
          note: ["a", env.SAGWAN_BEARER_TOKEN],
        },
      },
      `git push https://x-access-token:${env.SAGWAN_GITHUB_TOKEN}@github.com/o/r`,
    );
    expect(out).not.toContain(env.SAGWAN_GITHUB_TOKEN);
    expect(out).not.toContain(env.SAGWAN_BEARER_TOKEN);
    expect(out).toContain(`x-access-token:${REDACTED}@github.com`);
  });

  it("removes fields whose name looks secret, whatever their value", () => {
    const record = JSON.parse(
      logged({
        headers: { Authorization: "Bearer other-unknown-value", host: "pc" },
        password: "hunter2-long",
      }),
    ) as Record<string, unknown>;
    expect(record).toEqual({
      headers: { Authorization: REDACTED, host: "pc" },
      password: REDACTED,
      time: "2026-12-04T10:00:00.000Z",
      level: "info",
      msg: "event",
    });
  });

  it("redacts errors, including their stack", () => {
    const out = logged({ error: new Error(`push failed for ${env.SAGWAN_GITHUB_TOKEN}`) });
    expect(out).not.toContain(env.SAGWAN_GITHUB_TOKEN);
    expect(out).toContain("push failed for [redacted]");
  });

  it("leaves ordinary text alone and survives cycles", () => {
    const cyclic: Record<string, unknown> = { name: "vault" };
    cyclic.self = cyclic;
    const record = JSON.parse(logged({ cyclic })) as { cyclic: unknown };
    expect(record.cyclic).toEqual({ name: "vault", self: "[circular]" });
  });
});
