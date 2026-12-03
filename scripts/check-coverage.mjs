// Checks the tracking files agree with each other:
// - every requirement is cited by a ticket of its own release
//   (R1 by a release 1 step ticket, R2 by a release 2 ticket);
// - tickets cite only defined requirements, existing tickets and known questions.
import { loadModel } from "./docs-model.mjs";

const { requirements, decisions, tickets } = loadModel();
const r1Tickets = tickets.steps.flatMap((s) => s.tickets);
const allTickets = [...r1Tickets, ...tickets.release2];
const reqIds = new Map(requirements.map((r) => [r.id, r]));
const ticketIds = new Set(allTickets.map((t) => t.id));
const knownQ = new Set([...Object.keys(decisions.all), ...decisions.open.map((q) => q.id)]);

const problems = [];
const citedIn = (list) => new Set(list.flatMap((t) => t.requirements));
const r1Cited = citedIn(r1Tickets);
const r2Cited = citedIn(tickets.release2);

for (const r of requirements) {
  if (r.release === "R1" && !r1Cited.has(r.id))
    problems.push(`${r.id} (R1) is not in any release 1 ticket`);
  if (r.release === "R2" && !r2Cited.has(r.id))
    problems.push(`${r.id} (R2) is not in any release 2 ticket`);
  if (r.release === "R2" && r1Cited.has(r.id))
    problems.push(`${r.id} is R2 but cited by a release 1 ticket`);
}
for (const t of allTickets) {
  for (const id of t.requirements)
    if (!reqIds.has(id)) problems.push(`ticket ${t.id} cites unknown requirement ${id}`);
  for (const id of t.needs)
    if (!ticketIds.has(id)) problems.push(`ticket ${t.id} needs unknown ticket ${id}`);
  for (const q of t.questions)
    if (!knownQ.has(q)) problems.push(`ticket ${t.id} cites unknown question ${q}`);
}

const r1 = requirements.filter((r) => r.release === "R1").length;
console.log(
  `${requirements.length} requirements (${r1} in release 1), ${allTickets.length} tickets (${r1Tickets.length} in release 1).`,
);
if (problems.length) {
  console.log(problems.map((p) => `- ${p}`).join("\n"));
  process.exit(1);
}
console.log("Coverage OK.");
