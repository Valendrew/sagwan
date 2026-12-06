// Entry point of the `sync` service: `node dist/sync-main.js`. sagwan.yaml is read once;
// after adding a vault, restart the service.
import {
  ConfigError,
  createRedactor,
  EnvError,
  loadConfig,
  parseEnv,
  secretValues,
  sourceDir,
} from "./config/index.js";
import { createLogger } from "./log.js";
import { Launcher } from "./sync/index.js";

const redact = createRedactor(secretValues(process.env));
const logger = createLogger({ redact });

try {
  const env = parseEnv(process.env);
  const { config } = await loadConfig(env.SAGWAN_CONFIG);
  const vaults = Object.fromEntries(
    Object.entries(config.sources)
      .filter(([, source]) => source.type === "obsidian")
      .map(([name]) => [name, sourceDir(env, name)]),
  );
  const launcher = new Launcher({
    vaults,
    write: (line) => process.stdout.write(`${String(redact(line))}\n`),
  });
  // With no vault there is nothing to run, but ending would make Docker restart us for ever.
  const idle = setInterval(() => undefined, 2 ** 30);
  const stop = (signal: string): void => {
    logger.info("stopping", { signal });
    clearInterval(idle);
    void launcher.close().then(() => process.exit(0));
  };
  process.once("SIGINT", stop);
  process.once("SIGTERM", stop);
  logger.info("syncing", { vaults: Object.keys(vaults) });
  launcher.start();
} catch (error) {
  const expected = error instanceof EnvError || error instanceof ConfigError;
  logger.error("cannot start", expected ? { problems: error.problems } : { error });
  process.exit(1);
}
