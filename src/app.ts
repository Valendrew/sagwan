// Puts Sagwan together: one of each stateful part per process, shared by every request (the
// MCP server objects are made per request and hold nothing).
import type { Server } from "node:http";
import { access } from "node:fs/promises";
import path from "node:path";
import {
  AuthStore,
  createOAuthServer,
  isPasswordHash,
  MIN_TOKEN_LENGTH,
  type OAuthSettings,
} from "./auth/index.js";
import { ConfigState, EnvError, sourceDir, sourceRoots, type Env } from "./config/index.js";
import { FormatStore } from "./formats/store.js";
import type { Logger } from "./log.js";
import { createHttpServer, createPublicServer } from "./mcp/index.js";
import { gitSource, TargetLocks, type WriteDeps } from "./memory/index.js";
import { ReceiptLog } from "./receipts/index.js";
import { SyncMonitor } from "./sync/index.js";
import { GitHubWriter, prepareTmpDir, VaultWriter } from "./writers/index.js";

export interface AppOptions {
  readonly env: Env;
  readonly logger: Logger;
  /** Tests only. */
  readonly remoteUrl?: (owner: string, repo: string) => string;
  readonly quietMs?: number;
}

export interface App {
  /** The local port. */
  readonly http: Server;
  /** The public port; only with SAGWAN_PUBLIC_URL (Q150). */
  readonly publicHttp: Server | undefined;
  readonly state: ConfigState;
  /** Stops taking requests, lets those under way finish, then stops watching files. */
  close(): Promise<void>;
}

/** Starts everything but listening: the caller does `app.http.listen(…)`, and `app.publicHttp`'s. */
export async function startApp({ env, logger, ...opts }: AppOptions): Promise<App> {
  const token = env.SAGWAN_BEARER_TOKEN;
  if (token === undefined || token.length < MIN_TOKEN_LENGTH)
    throw new EnvError([
      `SAGWAN_BEARER_TOKEN: required, at least ${String(MIN_TOKEN_LENGTH)} characters (openssl rand -base64 32)`,
    ]);

  const oauthSettings = readOAuthSettings(env);

  let store: AuthStore | undefined;
  const dir = (name: string): string => path.join(env.SAGWAN_DATA_DIR, name);
  const sync = new SyncMonitor({ dir: path.join(dir("obsidian-headless"), "sync"), logger });
  const state = new ConfigState({ configPath: env.SAGWAN_CONFIG, env, logger, sync });
  const stop = (): void => {
    state.close();
    sync.close();
    store?.close();
  };
  try {
    await sync.start();
    await state.start();
    const started = state.config;
    if (!started) throw new Error("no configuration"); // start() throws before this

    // A vault `ob` hasn't created yet can't be checked; a rename across disks fails anyway.
    const roots: string[] = [];
    for (const root of Object.values(sourceRoots(started, env)))
      if (root !== undefined && (await exists(root))) roots.push(root);
    await prepareTmpDir(dir("tmp"), roots);

    const shared = {
      sourceDir: (name: string) => sourceDir(env, name),
      vault: new VaultWriter({
        tmpDir: dir("tmp"),
        replacing: (root, rel) => sync.replacing(root, rel),
        ...(opts.quietMs === undefined ? {} : { quietMs: opts.quietMs }),
      }),
      github: new GitHubWriter(
        env.SAGWAN_GITHUB_TOKEN === undefined ? {} : { token: env.SAGWAN_GITHUB_TOKEN },
      ),
      log: new ReceiptLog(dir("receipts")),
      locks: new TargetLocks(),
      formats: new FormatStore(dir("formats")),
      sync,
      ...(opts.remoteUrl === undefined ? {} : { remoteUrl: opts.remoteUrl }),
    };
    // Always the latest valid sagwan.yaml.
    const write = (): WriteDeps => ({ ...shared, config: state.config ?? started });

    // Q123. A repository that can't be reached now is tried again when a tool needs it.
    for (const [name, source] of Object.entries(started.sources)) {
      if (source.type !== "github") continue;
      try {
        await shared.github.prepare(gitSource(write(), name, source));
      } catch (error) {
        logger.error("cannot prepare a GitHub source", { source: name, error });
      }
    }

    const tools = {
      status: () => state.status,
      write,
      sync,
      logger,
      readOnly: env.SAGWAN_READ_ONLY,
    };
    const url = env.SAGWAN_PUBLIC_URL;
    if (url !== undefined && oauthSettings !== undefined) {
      store = new AuthStore(path.join(dir("auth"), "oauth.sqlite"));
    } else if (url !== undefined) {
      logger.warn("nobody can log in on the public address: run npm run auth:setup");
    }
    const oauth =
      url !== undefined && oauthSettings !== undefined && store !== undefined
        ? createOAuthServer({ ...oauthSettings, url, store, logger })
        : undefined;
    const publicHttp =
      url === undefined
        ? undefined
        : createPublicServer({
            url,
            oauth,
            tools,
            logger,
          });
    const http = createHttpServer({
      token,
      logger,
      health: () => {
        const roots = Object.entries(sourceRoots(state.config ?? started, env));
        return {
          status: state.status,
          sync: Object.fromEntries(
            roots.flatMap(([name, root]) =>
              root === undefined ? [] : [[name, sync.health(root)]],
            ),
          ),
        };
      },
      tools,
    });
    return {
      http,
      publicHttp,
      state,
      close: async () => {
        await Promise.all([http, publicHttp].map(closeServer));
        stop();
      },
    };
  } catch (err) {
    stop();
    throw err;
  }
}

/** Undefined when Claude's login isn't set up; half set up is a mistake. */
function readOAuthSettings(env: Env): OAuthSettings | undefined {
  const {
    SAGWAN_OAUTH_CLIENT_ID: clientId,
    SAGWAN_OAUTH_CLIENT_SECRET: clientSecret,
    SAGWAN_LOGIN_PASSWORD_HASH: passwordHash,
    SAGWAN_SIGNING_KEY: signingKey,
  } = env;
  const given = { clientId, clientSecret, passwordHash, signingKey };
  if (Object.values(given).every((v) => v === undefined)) return undefined;
  const fix = "run npm run auth:setup";
  if (
    clientId === undefined ||
    clientSecret === undefined ||
    passwordHash === undefined ||
    signingKey === undefined
  )
    throw new EnvError([
      `SAGWAN_OAUTH_CLIENT_ID, SAGWAN_OAUTH_CLIENT_SECRET, SAGWAN_LOGIN_PASSWORD_HASH and SAGWAN_SIGNING_KEY: set all or none (${fix})`,
    ]);
  if (!isPasswordHash(passwordHash))
    throw new EnvError([`SAGWAN_LOGIN_PASSWORD_HASH: not a hash made by Sagwan (${fix})`]);
  return { clientId, clientSecret, passwordHash, signingKey };
}

function closeServer(server: Server | undefined): Promise<void> {
  return new Promise((resolve) => {
    if (!server?.listening) {
      resolve();
      return;
    }
    server.close(() => {
      resolve();
    });
    server.closeIdleConnections();
  });
}

async function exists(file: string): Promise<boolean> {
  return access(file).then(
    () => true,
    () => false,
  );
}
