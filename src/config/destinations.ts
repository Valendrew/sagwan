// Looking up the destination a tool names (R-WRT-04, R-TOOL-10, Q79, Q86). A file that is
// not configured fails with the list of allowed files so the agent can retry in one call.
import type { Config, Destination } from "./schema.js";

export type DestinationErrorCode = "NOT_A_DESTINATION";

export class DestinationError extends Error {
  override readonly name = "DestinationError";
  constructor(
    readonly code: DestinationErrorCode,
    message: string,
    readonly allowed: readonly string[],
  ) {
    super(message);
  }
}

export function findDestination(config: Config, id: string): Destination {
  const found = config.destinations.find((d) => d.id === id);
  if (!found) {
    const allowed = config.destinations.map((d) => d.id);
    throw new DestinationError(
      "NOT_A_DESTINATION",
      `${id} is not a configured destination. Allowed: ${allowed.join(", ") || "none"}`,
      allowed,
    );
  }
  return found;
}
