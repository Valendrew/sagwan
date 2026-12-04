// Configuration: sagwan.yaml (sources, destinations), secrets from the environment,
// the path guard and the live ready/blocked state. Ticket 2.1.
export { findDestination, DestinationError } from "./destinations.js";
export { checkEnvForConfig, EnvError, parseEnv, secretValues, type Env } from "./env.js";
export { ConfigError, loadConfig, parseConfig, type Loaded } from "./load.js";
export {
  checkRelativePath,
  openNoFollow,
  PathError,
  readInside,
  resolveInside,
  type Resolved,
} from "./paths.js";
export { createRedactor, REDACTED, type Redactor } from "./redact.js";
export { type Config, type Destination } from "./schema.js";
export {
  checkFiles,
  ConfigState,
  sourceDir,
  sourceRoots,
  sourcesDir,
  type Status,
} from "./state.js";
