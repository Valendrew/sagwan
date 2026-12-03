// Checks that every requirement ID in docs/REQUIREMENTS.md appears in at least
// one ticket in docs/TICKETS.md, and that tickets don't cite unknown IDs.
import { readFileSync } from "node:fs";

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const reqs = new Set([...read("docs/REQUIREMENTS.md").matchAll(/\*\*(R-[A-Z0-9]+-\d+)\*\*/g)].map((m) => m[1]));
const cited = new Set([...read("docs/TICKETS.md").matchAll(/\bR-[A-Z0-9]+-\d+\b/g)].map((m) => m[0]));

const uncovered = [...reqs].filter((id) => !cited.has(id));
const unknown = [...cited].filter((id) => !reqs.has(id));

console.log(`${reqs.size} requirements, ${reqs.size - uncovered.length} covered by tickets.`);
if (uncovered.length) console.log(`Not in any ticket: ${uncovered.join(", ")}`);
if (unknown.length) console.log(`Cited in tickets but not defined: ${unknown.join(", ")}`);
process.exit(uncovered.length || unknown.length ? 1 : 0);
