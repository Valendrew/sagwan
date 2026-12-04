// Structured logging: one JSON object per line on stderr, always through the redactor
// (R-CFG-02). Every log line in Sagwan goes through a Logger, so redaction can't be skipped.
import type { Redactor } from "./config/redact.js";

export type Level = "info" | "warn" | "error";
export type Fields = Readonly<Record<string, unknown>>;

export interface Logger {
  info(msg: string, fields?: Fields): void;
  warn(msg: string, fields?: Fields): void;
  error(msg: string, fields?: Fields): void;
}

export interface LoggerOptions {
  readonly redact: Redactor;
  readonly write?: (line: string) => void;
  readonly now?: () => Date;
}

export function createLogger({
  redact,
  write = (line) => process.stderr.write(line + "\n"),
  now = () => new Date(),
}: LoggerOptions): Logger {
  const log = (level: Level, msg: string, fields: Fields = {}): void => {
    const record = redact({ ...fields, time: now().toISOString(), level, msg });
    write(JSON.stringify(record));
  };
  return {
    info: (msg, fields) => {
      log("info", msg, fields);
    },
    warn: (msg, fields) => {
      log("warn", msg, fields);
    },
    error: (msg, fields) => {
      log("error", msg, fields);
    },
  };
}
