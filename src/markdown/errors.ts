// Typed errors from the Markdown layer. Tools turn them into MCP errors whose `code` the
// agent can act on: HEADING_NOT_FOUND carries the real outline so it can retry without
// fetching the map again (Q79).
export type MarkdownErrorCode =
  | "HEADING_NOT_FOUND"
  | "HEADING_TOO_DEEP"
  /** Entries go in several places, and the call doesn't say which. */
  | "HEADING_NEEDED"
  | "TABLE_NOT_FOUND"
  | "FIELDS_INVALID"
  /** The file is no longer written in its approved format (Q177). */
  | "FORMAT_OUTDATED"
  /** A simple item would land among other things than a list (Q178). */
  | "NOT_A_LIST"
  | "TEXT_INVALID"
  | "INSERT_UNSAFE"
  | "LINES_CHANGED";

export class MarkdownError extends Error {
  override readonly name = "MarkdownError";
  constructor(
    readonly code: MarkdownErrorCode,
    message: string,
    readonly details: Readonly<Record<string, unknown>> = {},
  ) {
    super(message);
  }
}
