// From an agent's fields to the text of an entry (R-FMT-03, Q167).
import { checkText, MarkdownError } from "../markdown/index.js";
import type { FileFormat, Part, Values } from "./schema.js";
import { renderEntry, requiredFields, type EntryText } from "./template.js";

// Around each value while the entry is built, to tell it from the fixed text. `checkText`
// refuses control characters, so a value never contains them.
const OPEN = "\u0001";
const CLOSE = "\u0002";
// eslint-disable-next-line no-control-regex -- the two characters above
const VALUE_MARKS = /[\u0001\u0002]/g;
/** A link or image whose address contains a value. */
const LINK =
  // eslint-disable-next-line no-control-regex -- the two characters above
  /(!?)\[([^[\]]*)\]\(([^()\u0001]*)\u0001([^\u0002]*)\u0002([^()\u0001]*)\)/g;

/** Checks the fields and builds the entry; refuses what doesn't fit, never rewrites it. */
export function buildEntry(format: FileFormat, fields: Values): EntryText {
  const values = checkFields(format, fields);
  const marked = Object.fromEntries(
    Object.entries(values).map(([name, v]) => [name, OPEN + v + CLOSE]),
  );
  const { title, body } = renderEntry(format, marked);
  const finish = (line: string): string => plainLinks(line).replace(VALUE_MARKS, "");
  return {
    title: finish(title),
    body: body.map((line) =>
      // An unescaped `|` would start another cell.
      format.kind === "row" ? finish(line).replace(/\\?\|/g, "\\|") : finish(line),
    ),
  };
}

function checkFields(format: FileFormat, fields: Values): Values {
  const names = format.fields.map((f) => f.name);
  const given = Object.entries(fields).filter(([, v]) => v.trim() !== "");
  const unknown = given.map(([name]) => name).filter((n) => !names.includes(n));
  if (unknown.length > 0)
    invalid(`no field ${unknown.join(", ")} in this file; its fields are ${names.join(", ")}`);
  const values = Object.fromEntries(given.map(([n, v]) => [n, checkText("field", v, n)]));
  const missing = [...requiredFields(format)].filter((n) => !Object.hasOwn(values, n));
  if (missing.length > 0) invalid(`missing ${missing.join(", ")}`);

  // Half a link, for example: its text without its address.
  for (const line of [format.title, ...format.body]) {
    const whole = line.every((p) => p.field === "" || Object.hasOwn(values, p.field));
    if (whole || !balanced(line)) continue;
    const used = line.filter((p) => p.field === "" || Object.hasOwn(values, p.field));
    if (balanced(used)) continue;
    const optional = line.map((p) => p.field).filter((n) => !requiredFields(format).has(n));
    invalid(`some of these fields must be given together: ${optional.filter(Boolean).join(", ")}`);
  }
  return values;
}

function balanced(parts: readonly Part[]): boolean {
  const fixed = parts.map((p) => p.before + p.after).join("");
  const count = (c: string): number => fixed.split(c).length;
  return count("[") === count("]") && count("(") === count(")");
}

/**
 * Agents never write an address behind other text (Q176): where the file's entries have one,
 * `[Shop](https://…)`, the new entry gets the address alone. Text that is itself a field stays.
 */
function plainLinks(line: string): string {
  return line.replace(
    LINK,
    (_, image: string, label: string, before: string, value: string, after: string) => {
      const address = before + value + after;
      if (image || !/^https:\/\/\S+$/i.test(address))
        throw new MarkdownError(
          "TEXT_INVALID",
          `${value} must be a web address in full, starting with \`https://\`, and not an image; leave its field out if it is optional`,
        );
      return label.includes(OPEN) ? `${label} ${address}` : address;
    },
  );
}

function invalid(message: string): never {
  throw new MarkdownError("FIELDS_INVALID", `${message}. Call \`read\` with \`fields: true\``);
}
