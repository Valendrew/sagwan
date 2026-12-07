// The list items in a file (R-TOOL-05, Q138).
import { parseLineMarker } from "../memory/ids.js";
import { resolveHeading, walk } from "./append.js";
import { headingNotFound, parseDoc } from "./outline.js";

export interface ListedItem {
  readonly text: string;
  /** `bullet`, or the state of its checkbox. */
  readonly state: "bullet" | "open" | "done";
  /** 1-based. */
  readonly line: number;
  readonly heading: readonly string[];
  /** 0 for a top-level item, 1 for an item inside it, … */
  readonly depth: number;
  /** The save that wrote it, according to the receipt log (Q128). */
  readonly receiptId?: string;
}

/** Every item under `heading`, sub-headings included; every item in the file without one. */
export function listItems(
  fileText: string,
  heading: readonly string[] = [],
): { items: ListedItem[]; warnings: string[] } {
  const doc = parseDoc(fileText);
  const warnings: string[] = [];
  const { found, parent } = resolveHeading(doc, heading, warnings);
  if (found < heading.length) throw headingNotFound(doc, heading, found);
  const from = parent ? parent.endLine + 1 : 0;
  const to = parent ? parent.sectionEnd : doc.lines.length;

  const items: ListedItem[] = [];
  let depth = -1;
  walk(
    doc.root,
    (n) => {
      if (n.type === "list") depth++;
      const p = n.type === "listItem" && n.children[0];
      if (!p || p.type !== "paragraph" || !p.position) return;
      const line = p.position.start.line;
      if (line <= from || line > to) return;
      const raw = doc.text.slice(p.position.start.offset, p.position.end.offset).trim();
      const marker = /\s(\^[A-Za-z0-9-]+)$/.exec(raw);
      const ours = parseLineMarker(marker?.[1] ?? "") !== undefined;
      items.push({
        // A block ID of the user's own is part of what they wrote; Sagwan's is not.
        text: (ours ? raw.slice(0, marker?.index) : raw).replace(/^\[[ xX]\]\s+/, ""),
        state: n.checked == null ? "bullet" : n.checked ? "done" : "open",
        line,
        heading: doc.headings.findLast((h) => h.startLine < line)?.path ?? [],
        depth,
      });
    },
    (n) => {
      if (n.type === "list") depth--;
    },
  );
  return { items, warnings };
}
