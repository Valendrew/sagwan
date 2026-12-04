// Secret redaction for logs (R-CFG-02). Two rules, both applied to everything logged:
// 1. any known secret value is replaced wherever it appears, even inside a longer string;
// 2. any field whose name looks secret (token, password, authorization…) is replaced whole.

export const REDACTED = "[redacted]";

const SECRET_KEY =
  /(token|secret|password|passwd|authorization|cookie|api[-_]?key|signing[-_]?key)/i;

// Shorter values would redact ordinary words; real secrets are far longer.
const MIN_SECRET_LENGTH = 6;

export type Redactor = (value: unknown) => unknown;

export function createRedactor(secrets: readonly string[]): Redactor {
  // Longest first, so a secret that contains another is removed whole.
  const values = [...new Set(secrets)]
    .filter((s) => s.length >= MIN_SECRET_LENGTH)
    .sort((a, b) => b.length - a.length);

  const text = (s: string): string => values.reduce((out, v) => out.replaceAll(v, REDACTED), s);

  const walk = (value: unknown, seen: WeakSet<object>): unknown => {
    if (typeof value === "string") return text(value);
    if (typeof value !== "object" || value === null) return value;
    if (seen.has(value)) return "[circular]";
    seen.add(value);
    if (value instanceof Error) {
      return { name: value.name, message: text(value.message), stack: text(value.stack ?? "") };
    }
    if (Array.isArray(value)) return value.map((v) => walk(v, seen));
    return Object.fromEntries(
      Object.entries(value).map(([k, v]) => [k, SECRET_KEY.test(k) ? REDACTED : walk(v, seen)]),
    );
  };

  return (value) => walk(value, new WeakSet());
}
