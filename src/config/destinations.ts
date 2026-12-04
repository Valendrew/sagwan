// Looking up the destination a tool names (R-WRT-04, R-TOOL-10, Q79, Q86). A file that is
// not configured, or that doesn't accept the kind, fails with the list of allowed files so
// the agent can retry in one call.
import type { Config, Destination, LineKind } from "./schema.js";

export type DestinationErrorCode = "NOT_A_DESTINATION" | "KIND_NOT_ACCEPTED";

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

export function findDestination(config: Config, id: string, kind?: LineKind): Destination {
  const accepting = config.destinations.filter((d) => !kind || d.kinds.includes(kind));
  const allowed = accepting.map((d) => d.id);
  const found = config.destinations.find((d) => d.id === id);
  if (!found) {
    throw new DestinationError(
      "NOT_A_DESTINATION",
      `${id} is not a configured destination. Allowed: ${allowed.join(", ") || "none"}`,
      allowed,
    );
  }
  if (kind && !found.kinds.includes(kind)) {
    throw new DestinationError(
      "KIND_NOT_ACCEPTED",
      `${id} does not accept ${kind}. Files that do: ${allowed.join(", ") || "none"}`,
      allowed,
    );
  }
  return found;
}
