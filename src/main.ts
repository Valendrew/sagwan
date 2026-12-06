// Sagwan's entry point: `npm run dev`, or `node dist/main.js`.
import { startApp } from "./app.js";
import { ConfigError, createRedactor, EnvError, parseEnv, secretValues } from "./config/index.js";
import { createLogger } from "./log.js";

const CLOSE_TIMEOUT_MS = 10_000;
const logger = createLogger({ redact: createRedactor(secretValues(process.env)) });

try {
  const env = parseEnv(process.env);
  const app = await startApp({ env, logger });
  const stop = (signal: string): void => {
    logger.info("stopping", { signal });
    // A write under way gets to log its receipt; a client that never hangs up doesn't hold us.
    setTimeout(() => process.exit(1), CLOSE_TIMEOUT_MS).unref();
    void app.close().then(() => process.exit(0));
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  app.http.on("error", (error) => {
    logger.error("cannot listen", { error });
    process.exit(1);
  });
  app.http.listen(env.SAGWAN_PORT, env.SAGWAN_HOST, () => {
    logger.info("listening", {
      url: `http://${env.SAGWAN_HOST}:${String(env.SAGWAN_PORT)}/mcp`,
      state: app.state.status.state,
      readOnly: env.SAGWAN_READ_ONLY,
    });
  });
} catch (error) {
  const expected = error instanceof EnvError || error instanceof ConfigError;
  logger.error("cannot start", expected ? { problems: error.problems } : { error });
  process.exit(1);
}
