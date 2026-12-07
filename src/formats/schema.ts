// How the entries of one file are written (R-CFG-04, Q167). The learner's LLM answers in this
// shape; Sagwan's code checks it (check.ts) before anyone sees it.
import * as z from "zod/v4";

const part = z.strictObject({
  before: z.string().describe("Fixed text before the field, spaces included. Empty if none."),
  field: z.string().describe("The name of a field, or empty when this part is only fixed text."),
  after: z.string().describe("Fixed text after the field, spaces included. Empty if none."),
});

export const formatSchema = z.strictObject({
  kind: z.enum(["item", "row", "section"]).describe("List item, table row, or heading with text."),
  summary: z
    .string()
    .describe("One short sentence telling the file's owner how an entry is written."),
  level: z.int().describe("section: the level of an entry's heading, 1 to 6. Otherwise 0."),
  columns: z
    .array(z.string())
    .describe("row: the table's column titles, exactly as written, in order. Otherwise empty."),
  fields: z
    .array(
      z.strictObject({
        name: z.string().describe("Short English name in snake_case, for example `author`."),
        description: z
          .string()
          .describe(
            "What belongs in it, and any pattern or rule it follows. Not its style or length.",
          ),
        required: z.boolean().describe("False if some entries leave it out."),
      }),
    )
    .describe("Every piece of an entry that changes from one entry to the next."),
  title: z
    .array(part)
    .describe(
      "section: the heading's text, without `#`. item: the item's text, without its bullet or checkbox. row: empty.",
    ),
  body: z
    .array(z.array(part))
    .describe(
      "section: the lines under the heading, an empty array for a blank line. row: one per column. item: empty.",
    ),
  position: z
    .enum(["first", "last"])
    .describe("Where a new entry goes: before or after the others."),
});

export type FileFormat = z.infer<typeof formatSchema>;
export type Part = z.infer<typeof part>;
/** The content of one entry, by field name. */
export type Values = Readonly<Record<string, string>>;
