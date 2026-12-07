// Environment variables (R-CFG-02, R-CFG-05). Secrets live only here, never in sagwan.yaml,
// and error messages name a variable but never print its value.
import { z } from "zod";
import type { Config } from "./schema.js";

/**
 * Every variable whose value must never reach a log, including ones read by other
 * programs (`ob`) or by later tickets. The redactor removes their values wherever they appear.
 */
export const SECRET_ENV_NAMES = [
  "SAGWAN_GITHUB_TOKEN",
  "SAGWAN_BEARER_TOKEN",
  "SAGWAN_LLM_API_KEY",
  "SAGWAN_OAUTH_CLIENT_ID",
  "SAGWAN_OAUTH_CLIENT_SECRET",
  "SAGWAN_LOGIN_PASSWORD_HASH",
  "SAGWAN_SIGNING_KEY",
  "OBSIDIAN_AUTH_TOKEN",
] as const;

// `NAME=` in .env means "not set".
const optional = z.preprocess((v) => (v === "" ? undefined : v), z.string().min(1).optional());

function isHttpsOrigin(value: string): boolean {
  if (!URL.canParse(value)) return false;
  const url = new URL(value);
  return url.protocol === "https:" && url.href === `${url.origin}/`;
}

const port = (fallback: number) =>
  z.preprocess(
    (v) => (v === "" || v === undefined ? undefined : Number(v)),
    z.number().int().min(1).max(65535).default(fallback),
  );

const envSchema = z.object({
  SAGWAN_PORT: port(3000),
  // Only this PC by default; the container image sets 0.0.0.0 (ticket 2.10).
  SAGWAN_HOST: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z.string().min(1).default("127.0.0.1"),
  ),
  // The public port (Q150) opens only when SAGWAN_PUBLIC_URL is set.
  SAGWAN_PUBLIC_PORT: port(3001),
  SAGWAN_PUBLIC_URL: z.preprocess(
    (v) => (v === "" ? undefined : v),
    z
      .string()
      .refine(isHttpsOrigin, "must be only https://<name>")
      .transform((v) => new URL(v).origin)
      .optional(),
  ),
  // Sagwan's state, and every source in sources/<name> (Q98): the only host path.
  SAGWAN_DATA_DIR: z.string().min(1).default("/data/sagwan"),
  SAGWAN_CONFIG: z.string().min(1).default("/config/sagwan.yaml"),
  SAGWAN_READ_ONLY: z
    .enum(["true", "false"])
    .default("false")
    .transform((v) => v === "true"),
  SAGWAN_GITHUB_TOKEN: optional,
  // Claude's login: all four or none (app.ts). `npm run auth:setup` writes them.
  SAGWAN_OAUTH_CLIENT_ID: optional,
  SAGWAN_OAUTH_CLIENT_SECRET: optional,
  SAGWAN_LOGIN_PASSWORD_HASH: optional,
  SAGWAN_SIGNING_KEY: optional,
  // Required by the MCP server (app.ts).
  SAGWAN_BEARER_TOKEN: optional,
});

export type Env = z.infer<typeof envSchema>;

export class EnvError extends Error {
  override readonly name = "EnvError";
  constructor(readonly problems: readonly string[]) {
    super(`environment is invalid:\n${problems.map((p) => `  - ${p}`).join("\n")}`);
  }
}

export function parseEnv(source: Readonly<Record<string, string | undefined>>): Env {
  const parsed = envSchema.safeParse(source);
  if (!parsed.success) {
    // zod's messages describe the expected type, not the received value, so nothing leaks.
    throw new EnvError(parsed.error.issues.map((i) => `${i.path.join(".")}: ${i.message}`));
  }
  return parsed.data;
}

/**
 * Variables that become required because of what sagwan.yaml configures. Obsidian's login
 * token is read by the `sync` service, not by the app, so it isn't checked here.
 */
export function checkEnvForConfig(env: Env, config: Config): void {
  const problems: string[] = [];
  const types = new Set(Object.values(config.sources).map((s) => s.type));
  if (types.has("github") && !env.SAGWAN_GITHUB_TOKEN)
    problems.push("SAGWAN_GITHUB_TOKEN: required because sagwan.yaml has a github source");
  if (problems.length > 0) throw new EnvError(problems);
}

/** The values of every secret variable that is set, for the redactor. */
export function secretValues(source: Readonly<Record<string, string | undefined>>): string[] {
  return SECRET_ENV_NAMES.map((n) => source[n]).filter((v): v is string => !!v);
}
