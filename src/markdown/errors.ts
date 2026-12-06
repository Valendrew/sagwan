// Typed errors from the Markdown layer. Tools turn them into MCP errors whose `code` the
// agent can act on: HEADING_NOT_FOUND carries the real outline so it can retry without
// fetching the map again (Q79).
export type MarkdownErrorCode =
  "HEADING_NOT_FOUND" | "HEADING_TOO_DEEP" | "TEXT_INVALID" | "INSERT_UNSAFE" | "LINES_CHANGED";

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
